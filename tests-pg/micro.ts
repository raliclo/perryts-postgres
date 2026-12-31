// Ways to write a text cell or a key into an output buffer; ns per cell.
const ROWS = 200000;
const LENGTHS = [4, 18, 60, 400];

function plain(b: Buffer): Uint8Array {
    return new Uint8Array(b.buffer as ArrayBuffer, b.byteOffset, b.length);
}

let sink = 0;
function time(name: string, length: number, rows: number, f: (rows: number) => number): void {
    f(rows / 10);
    let best = 1e9;
    for (let k = 0; k < 5; k++) {
        const start = performance.now();
        sink += f(rows);
        best = Math.min(best, performance.now() - start);
    }
    console.log(name.padEnd(30) + String(length).padStart(4) + ' bytes ' + (best * 1e6 / rows).toFixed(0).padStart(7) + ' ns');
}

class Writer {
    out: Uint8Array = new Uint8Array(1 << 20);
    used: number = 0;
    byLoop(bytes: Uint8Array, a: number, b: number): void {
        const out: Uint8Array = this.out;
        let to = this.used;
        for (let k = a; k < b; k++) out[to++] = bytes[k];
        this.used = to;
    }
}

function loop(out: Uint8Array, at: number, bytes: Uint8Array, a: number, b: number): number {
    let to = at;
    for (let k = a; k < b; k++) {
        out[to] = bytes[k];
        to = to + 1;
    }
    return to;
}

function escapes(bytes: Uint8Array, a: number, b: number): boolean {
    for (let k = a; k < b; k++) {
        const c = bytes[k];
        if (c < 32 || c === 34 || c === 92) return true;
    }
    return false;
}

for (let n = 0; n < LENGTHS.length; n++) {
    const length = LENGTHS[n];
    const rows = length > 100 ? ROWS / 8 : ROWS;
    const source = Buffer.from('customer name 1234567890 '.repeat(40)).subarray(0, 900);
    const bytes = plain(source);
    const wide = 1 << 20;
    const target = Buffer.alloc(wide);
    const out = plain(target);
    const mask = 511;
    time('loop in a method', length, rows, (r) => { const w = new Writer(); for (let i = 0; i < r; i++) { if (w.used > wide - 1000) w.used = 0; w.byLoop(bytes, i & mask, (i & mask) + (length < 389 ? length : 388)); } return w.used; });
    time('loop in a function', length, rows, (r) => { let at = 0; for (let i = 0; i < r; i++) { if (at > wide - 1000) at = 0; at = loop(out, at, bytes, i & mask, (i & mask) + (length < 389 ? length : 388)); } return at; });
    time('scan only', length, rows, (r) => { let t = 0; for (let i = 0; i < r; i++) { if (escapes(bytes, i & mask, (i & mask) + (length < 389 ? length : 388))) t += 1; } return t; });
    time('Buffer.copy', length, rows, (r) => { let at = 0; for (let i = 0; i < r; i++) { if (at > wide - 1000) at = 0; at += source.copy(target, at, i & mask, (i & mask) + (length < 389 ? length : 388)); } return at; });
    time('set(subarray)', length, rows, (r) => { let at = 0; for (let i = 0; i < r; i++) { if (at > wide - 1000) at = 0; const p = bytes.subarray(i & mask, (i & mask) + (length < 389 ? length : 388)); out.set(p, at); at += p.length; } return at; });
    const text = source.toString('utf8', 0, length);
    const part = plain(Buffer.from(text));
    time('set, ready part', length, rows, (r) => { let at = 0; for (let i = 0; i < r; i++) { if (at > wide - 1000) at = 0; out.set(part, at); at += part.length; } return at; });
    time('Buffer.write', length, rows, (r) => { let at = 0; for (let i = 0; i < r; i++) { if (at > wide - 1000) at = 0; at += target.write(text, at); } return at; });
    time('Buffer.latin1Write', length, rows, (r) => { let at = 0; for (let i = 0; i < r; i++) { if (at > wide - 1000) at = 0; at += target.write(text, at, 'latin1'); } return at; });
    time('toString', length, rows, (r) => { let t = 0; for (let i = 0; i < r; i++) t += source.toString('utf8', i & mask, (i & mask) + (length < 389 ? length : 388)).length; return t; });
    time('toString + JSON.stringify', length, rows, (r) => { let t = 0; for (let i = 0; i < r; i++) t += JSON.stringify(source.toString('utf8', i & mask, (i & mask) + (length < 389 ? length : 388))).length; return t; });
    time('JSON.stringify', length, rows, (r) => { let t = 0; for (let i = 0; i < r; i++) t += JSON.stringify(text).length; return t; });
    time('string +=, then Buffer', length, rows, (r) => { let s = ''; let t = 0; for (let i = 0; i < r; i++) { s += text; if (s.length > 60000) { t += Buffer.from(s).length; s = ''; } } return t; });
    time('parts.join, then Buffer', length, rows, (r) => { let s: string[] = []; let t = 0; for (let i = 0; i < r; i++) { s.push(text); if (s.length > 2000) { t += Buffer.from(s.join('')).length; s = []; } } return t; });
}

// A row of eight cells as an object, as values, and as a string.
const names = ['id', 'big', 'name', 'amount', 'active', 'at', 'day', 'note'];
const cells = ['7', '49', 'customer name 7', '8.75', 'true', '2026-01-31T00:00:00.000Z', '2026-01-31T00:00:00.000Z', 'note 7'];
const heads = names.map((x, i) => (i === 0 ? '{' : ',') + JSON.stringify(x) + ':');
time('row: object, stringify all', 170, 20000, (r) => { const rows: Record<string, unknown>[] = []; for (let i = 0; i < r; i++) { const o: Record<string, unknown> = {}; for (let k = 0; k < 8; k++) o[names[k]] = cells[k]; rows.push(o); } return JSON.stringify(rows).length; });
time('row: arrays, stringify all', 170, 20000, (r) => { const rows: unknown[][] = []; for (let i = 0; i < r; i++) { const o: unknown[] = []; for (let k = 0; k < 8; k++) o.push(cells[k]); rows.push(o); } return JSON.stringify(rows).length; });
time('row: string of its parts', 170, 20000, (r) => { const rows: string[] = []; for (let i = 0; i < r; i++) { let s = ''; for (let k = 0; k < 8; k++) s += heads[k] + '"' + cells[k] + '"'; rows.push(s + '}'); } return Buffer.from(rows.join(',')).length; });
console.log('done ' + (sink > 0));
