// A full factorial experiment on the peak memory of memory.ts, compiled by
// Perry: node tests-pg/factorial.mjs [--rounds 4] [--count 200] [--perry perry]
//
// Every factors/*.patch is one factor with two levels, not applied and
// applied. All combinations are compiled and run in random order within each
// round; pg is run along as a reference. Factors must not touch the same lines.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const rounds = Number(option('--rounds', '4'));
const count = option('--count', '200');
const perry = option('--perry', 'perry');

const factors = readdirSync(join(here, 'factors')).filter((f) => f.endsWith('.patch')).sort().map((f) => f.slice(0, -6));
const letters = factors.map((_, i) => String.fromCharCode(65 + i));
const work = join(here, 'out', 'cells');
rmSync(work, { recursive: true, force: true });

/** @type {{ name: string, mask: number, program: string, mode: string, mb: number[], cpu: number[] }[]} */
const cells = [];
function build(name, mask, entry) {
    const dir = join(work, name);
    mkdirSync(join(dir, 'tests-pg'), { recursive: true });
    cpSync(join(root, 'src'), join(dir, 'src'), { recursive: true });
    for (const f of ['env.ts', 'memory.ts', 'memory-ours.ts', 'memory-pg.ts']) cpSync(join(here, f), join(dir, 'tests-pg', f));
    for (const f of ['package.json', 'tsconfig.json']) cpSync(join(root, f), join(dir, f));
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
    factors.forEach((f, i) => {
        // `patch`, because `git apply` skips a folder that git ignores.
        if (mask & (1 << i)) execFileSync('patch', ['-p1', '-s', '-i', join(here, 'factors', f + '.patch')], { cwd: dir, stdio: 'inherit' });
    });
    const program = join(dir, 'program');
    const done = spawnSync(perry, ['compile', join('tests-pg', entry), '-o', program], { cwd: dir, encoding: 'utf8' });
    if (done.status !== 0) {
        console.log(name + ' does not compile:\n' + (done.stdout + done.stderr).slice(-2000));
        process.exit(1);
    }
    cells.push({ name, mask, program, mode: 'json', mb: [], cpu: [] });
}
build('pg', -1, 'memory-pg.ts');
for (let mask = 0; mask < 1 << factors.length; mask++) {
    build(letters.map((l, i) => (mask & (1 << i) ? l : '-')).join('') || 'as-is', mask, 'memory-ours.ts');
}

// The same rows without JSON.stringify, as a second reference.
for (const c of [cells[0], cells[1]]) {
    cells.push({ name: (c.mask < 0 ? 'pg' : 'ours') + ', no JSON', mask: -1, program: c.program, mode: 'rows', mb: [], cpu: [] });
}

// The peak resident size as the kernel counted it, not a sample.
const PEAK = 'import os,sys\npid=os.fork()\nif pid==0: os.execv(sys.argv[1],sys.argv[1:])\n'
    + '_,status,u=os.wait4(pid,0)\nprint("peak\\t%d"%u.ru_maxrss)\nsys.exit(0 if status==0 else 1)';
const unit = process.platform === 'darwin' ? 1048576 : 1024;
for (let r = 0; r < rounds; r++) {
    const order = cells.map((c) => ({ c, k: Math.random() })).sort((a, b) => a.k - b.k).map((x) => x.c);
    for (const c of order) {
        const done = spawnSync('python3', ['-c', PEAK, c.program, count, c.mode], { encoding: 'utf8', timeout: 120000 });
        const read = (key) => Number((done.stdout.match(new RegExp('^' + key + '\\t(.*)$', 'm')) ?? [])[1]);
        if (done.status !== 0) {
            console.log(c.name + ' failed: ' + done.stdout.slice(-500) + done.stderr.slice(-500));
            process.exit(1);
        }
        c.mb.push(read('peak') / unit);
        c.cpu.push(read('cpu'));
    }
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const n0 = (x) => x.toFixed(0).padStart(6);
console.log(os.cpus()[0].model + ', ' + os.cpus().length + ' cores, ' + os.type() + ' ' + os.release() + ', '
    + execFileSync(perry, ['--version'], { encoding: 'utf8' }).trim());
console.log(count + ' queries of 10000 rows per run, ' + rounds + ' rounds in random order\n');
factors.forEach((f, i) => console.log(letters[i] + ' = ' + f));
console.log('\ncell     peak MB: mean   min    max   CPU ms per query');
for (const c of cells) {
    console.log(c.name.padEnd(16) + n0(mean(c.mb)) + n0(Math.min(...c.mb)) + ' ' + n0(Math.max(...c.mb)) + mean(c.cpu).toFixed(1).padStart(12));
}

// Effects: the mean of the runs with the factor minus the mean of those without.
const ours = cells.filter((c) => c.mask >= 0);
const df = ours.length * (rounds - 1);
const variance = (key) => ours.reduce((s, c) => s + c[key].reduce((t, y) => t + (y - mean(c[key])) ** 2, 0), 0) / df;
const error = { mb: Math.sqrt(4 * variance('mb') / (ours.length * rounds)), cpu: Math.sqrt(4 * variance('cpu') / (ours.length * rounds)) };
const sign = (c, bits) => bits.reduce((s, b) => s * (c.mask & (1 << b) ? 1 : -1), 1);
const effect = (key, bits) => ours.reduce((s, c) => s + sign(c, bits) * mean(c[key]), 0) / (ours.length / 2);
console.log('\neffect of applying    peak MB    CPU ms   (standard error ' + error.mb.toFixed(0) + ' MB, ' + error.cpu.toFixed(2) + ' ms, ' + df + ' degrees of freedom)');
const sets = factors.map((_, i) => [i]);
for (let i = 0; i < factors.length; i++) for (let j = i + 1; j < factors.length; j++) sets.push([i, j]);
for (const bits of sets) {
    const e = effect('mb', bits);
    console.log(bits.map((b) => letters[b]).join(' x ').padEnd(18) + e.toFixed(0).padStart(9) + effect('cpu', bits).toFixed(2).padStart(10)
        + (Math.abs(e) > 3 * error.mb ? '   memory: clear' : ''));
}
