// node small.mjs <rounds> <name=module>...
import { spawnSync } from 'node:child_process';
import os from 'node:os';
const rounds = Number(process.argv[2]);
const cells = process.argv.slice(3).map((a) => ({ name: a.split('=')[0], module: a.split('=')[1], got: {} }));
for (let r = 0; r < rounds; r++) for (const c of cells.map((c) => [Math.random(), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1])) {
    const done = spawnSync('node', ['--import', 'tsx', 'tests-pg/small.ts', c.module], { encoding: 'utf8' });
    if (done.status !== 0) { console.log(done.stderr); process.exit(1); }
    for (const l of done.stdout.trim().split('\n')) { const [k, v] = l.split('\t'); (c.got[k] ??= []).push(Number(v)); }
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
console.log(os.cpus()[0].model + ', node ' + process.version + ', ' + rounds + ' rounds, CPU microseconds per call: median (min - max), and median / pg');
for (const k of Object.keys(cells[0].got)) { console.log(k); for (const c of cells) console.log('  ' + c.name.padEnd(12) + med(c.got[k]).toFixed(1).padStart(8) + ('  (' + Math.min(...c.got[k]).toFixed(1) + ' - ' + Math.max(...c.got[k]).toFixed(1) + ')').padEnd(20) + (med(c.got[k]) / med(cells[0].got[k])).toFixed(3)); }
