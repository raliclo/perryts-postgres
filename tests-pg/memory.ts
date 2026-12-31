// Query 10,000 rows and turn them into JSON (not with `rows` as the second
// argument), again and again. The peak
// memory is read from outside, see factorial.mjs.
import { databaseUrl } from './env';

const QUERY = "select g as id, (g*7)::bigint as big, 'customer name '||g as name, (g*1.25)::numeric(12,2) as amount, "
    + "g%2=0 as active, now() as at, current_date as day, 'note '||g as note from generate_series(1,10000) g";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function memory(D: any): Promise<void> {
    const p = new D.Pool({ connectionString: databaseUrl(), max: 1 });
    const count = Number(process.argv[2]);
    const json = process.argv[3] !== 'rows';
    const before = process.cpuUsage();
    let size = 0;
    for (let i = 0; i < count; i++) {
        const rows = (await p.query(QUERY)).rows;
        size = json ? JSON.stringify(rows).length : rows.length;
    }
    const cpu = process.cpuUsage(before);
    if (size < (json ? 1000000 : 10000)) throw new Error('wrong size ' + size);
    console.log('cpu\t' + ((cpu.user + cpu.system) / 1000 / count).toFixed(2));
    await p.end();
}
