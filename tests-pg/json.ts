// rowMode 'json' gives the bytes of JSON.stringify(rows).
import pg from '../src/pg/index';
import { databaseUrl } from './env';

const QUERIES: string[] = [
    "select g as id, (g*7)::bigint as big, 'customer name '||g as name, (g*1.25)::numeric(12,2) as amount, g%2=0 as active, now() as at, current_date as day, 'note '||g as note from generate_series(1,10000) g",
    "select timestamptz '2024-02-28 23:59:59.123456+00' + g * interval '7919.0137 s' as a, timestamp '1999-12-31' + g * interval '1 day 1.5 s' as b, date '1890-01-01' + g * 37 as c from generate_series(1,3000) g",
    "select chr(g) as c, 'x'||chr(g)||'y' as d from generate_series(1,2200) g where g < 55296",
    "select 'q\"\\\\/ \u4e2d\u6587 \ud83d\ude00 \u2028' as t, '' as e, null as n, null::int as i, null::date as d",
    "select -2147483648 as a, 0::int2 as b, 1.5::float8 as c, 'NaN'::float8 as d, 'Infinity'::float8 as e, '-0'::float8 as f, 1e300::float8 as g, 0.1::float4 as h",
    "select '{\"a\":[1,null,\"x\"]}'::jsonb as j, '[1, 2]'::json as k, array[1,2,null] as l, array['a','b\"c'] as m, interval '1 day 2:03:04.5' as i, point(1,2) as p, '\\x00ff'::bytea as y, gen_random_uuid() is null as u",
    "select 'infinity'::timestamptz as a, '-infinity'::date as b, '0044-03-15 BC'::date as c, '12345-01-02'::date as d",
    "select 1 as a, 2 as a, 3 as b", "select 1 as \"2\", 2 as \"1\", 3 as x", "select 1 as \"__proto__\", 2 as \"q\"\"\u4e2d\"",
    "select 1 as x where false", "select from generate_series(1,3)", "select repeat('ab\"', 700000) as big, 1 as one",
];

async function main(): Promise<void> {
    const c = new pg.Client({ connectionString: databaseUrl() });
    await c.connect();
    let bad = 0;
    for (let i = 0; i < QUERIES.length; i++) {
        const want = JSON.stringify((await c.query('begin; ' + QUERIES[i] + '; commit') as unknown as { rows: unknown[] }[])[1].rows);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const got = ((await c.query({ text: QUERIES[i], rowMode: 'json' } as any)) as any).json.toString('utf8') as string;
        const again = i === 0 ? got.replace(/"at":"[^"]*"/g, '') === want.replace(/"at":"[^"]*"/g, '') : got === want;
        if (!again) {
            bad += 1;
            let k = 0;
            while (got.charCodeAt(k) === want.charCodeAt(k)) k += 1;
            console.log('DIFFERENT ' + i + '\n want ' + want.slice(k - 30, k + 80) + '\n got  ' + got.slice(k - 30, k + 80));
        }
    }
    console.log((QUERIES.length - bad) + ' of ' + QUERIES.length + ' the same as JSON.stringify');
    await c.end();
    process.exit(bad === 0 ? 0 : 1);
}
main().catch((e) => { console.log('crashed\t' + e.stack); process.exit(1); });
