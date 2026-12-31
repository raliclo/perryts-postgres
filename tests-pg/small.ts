// CPU of small queries: small.ts <module> ; prints microseconds per call.
async function main(): Promise<void> {
    const m = await import(process.argv[2]);
    const Pool = m.Pool !== undefined ? m.Pool : m.default.Pool;
    const p = new Pool({ connectionString: process.env.TEST_DATABASE_URL || 'postgres://postgres@127.0.0.1:55871/postgres', max: 5 });
    const work: [string, number, () => Promise<unknown>][] = [
        ['select 1', 12000, () => p.query('select 1 as x')],
        ['parameter', 12000, () => p.query('select $1::int as id, $2::text as name', [7, 'seven'])],
        ['20 rows', 6000, () => p.query("select g as id, 'name '||g as name, now() as at, g*1.5 as amount from generate_series(1,20) g")],
        ['5 at once', 3000, () => Promise.all([1, 2, 3, 4, 5].map((i) => p.query('select $1::int as id', [i])))],
        // As a quiet server: every call after a pause, on cold caches.
        ['after a pause', 1500, async () => { await new Promise((r) => setTimeout(r, 1)); return p.query('select $1::int as id', [1]); }],
    ];
    for (const [name, count, f] of work) {
        for (let i = 0; i < count / 6; i++) await f();
        const a = process.cpuUsage();
        for (let i = 0; i < count; i++) await f();
        const c = process.cpuUsage(a);
        console.log(name + '\t' + ((c.user + c.system) / count).toFixed(2));
    }
    await p.end();
}
void main();
