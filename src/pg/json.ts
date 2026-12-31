// Experiment: DataRow messages written as JSON directly, without rows, strings
// or numbers in between. The bytes are those of JSON.stringify(result.rows).

import { READ_BOOL, READ_DATE, READ_INTEGER, READ_TEXT, RowReader } from './result';
import type { CustomTypesConfig } from './types';

const HEX = '0123456789abcdef';

export class JsonReader extends RowReader {
    private out: Uint8Array = new Uint8Array(65536);
    private used: number = 1;
    /** `{"id":`, `,"name":`, ... encoded once per result. */
    private readonly keys: Uint8Array[] = [];
    /** JSON.stringify leaves one of two columns with the same name, and puts
     *  names that are whole numbers first. */
    private readonly simple: boolean;
    private readonly lastDate: Uint8Array[] = [];
    private readonly lastJson: Uint8Array[] = [];

    constructor(payload: Buffer, types: CustomTypesConfig | undefined) {
        super(payload, types, false);
        this.out[0] = 91; // [
        const seen = new Set<string>();
        let simple = true;
        const none: Uint8Array = new Uint8Array(0);
        for (let i = 0; i < this.names.length; i++) {
            const name = this.names[i];
            const first = name.length > 0 ? name.charCodeAt(0) : 0;
            if (seen.has(name) || (first >= 48 && first <= 57)) {
                simple = false;
            }
            seen.add(name);
            this.keys.push(plain(Buffer.from((i === 0 ? '{' : ',') + JSON.stringify(name) + ':')));
            this.lastDate.push(none);
            this.lastJson.push(none);
        }
        this.simple = simple && this.names.length > 0;
    }

    add(buf: Buffer, bytes: Uint8Array, start: number, end: number): void {
        // At worst every byte becomes \u00xx.
        this.reserve((end - start) * 6 + 2);
        if (this.used > 1) {
            this.out[this.used++] = 44;
        }
        if (!this.simple) {
            this.append(plain(Buffer.from(JSON.stringify(this.read(buf, bytes, start)))));
            return;
        }
        const count = this.kinds.length;
        let at = start + 2;
        for (let i = 0; i < count; i++) {
            const length = (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
            at += 4;
            this.append(this.keys[i]);
            if (length < 0) {
                this.word(110, 117, 108, 108);
                continue;
            }
            const stop = at + length;
            this.reserve(length * 6 + 16);
            switch (this.kinds[i]) {
                case READ_TEXT:
                    this.quoted(bytes, at, stop);
                    break;
                case READ_INTEGER: {
                    const out = this.out;
                    let to = this.used;
                    for (let k = at; k < stop; k++) out[to++] = bytes[k];
                    this.used = to;
                    break;
                }
                case READ_BOOL:
                    if (bytes[at] === 116) {
                        this.word(116, 114, 117, 101);
                    } else {
                        this.word(102, 97, 108, 115);
                        this.out[this.used++] = 101;
                    }
                    break;
                case READ_DATE:
                    this.when(i, buf, bytes, at, stop);
                    break;
                default:
                    this.value(this.cell(i, buf, bytes, at, stop));
            }
            at = stop;
        }
        this.reserve(2);
        this.out[this.used++] = 125;
    }

    finish(): Buffer {
        this.reserve(1);
        this.out[this.used++] = 93;
        return Buffer.from(this.out.buffer as ArrayBuffer, 0, this.used);
    }

    private word(a: number, b: number, c: number, d: number): void {
        this.reserve(5);
        const out = this.out;
        const to = this.used;
        out[to] = a;
        out[to + 1] = b;
        out[to + 2] = c;
        out[to + 3] = d;
        this.used = to + 4;
    }

    private quoted(bytes: Uint8Array, a: number, b: number): void {
        const out = this.out;
        let to = this.used;
        out[to++] = 34;
        for (let k = a; k < b; k++) {
            const c = bytes[k];
            if (c >= 32 && c !== 34 && c !== 92) {
                out[to++] = c;
                continue;
            }
            out[to++] = 92;
            if (c === 34 || c === 92) out[to++] = c;
            else if (c === 10) out[to++] = 110;
            else if (c === 13) out[to++] = 114;
            else if (c === 9) out[to++] = 116;
            else if (c === 8) out[to++] = 98;
            else if (c === 12) out[to++] = 102;
            else {
                out[to++] = 117;
                out[to++] = 48;
                out[to++] = 48;
                out[to++] = HEX.charCodeAt(c >> 4);
                out[to++] = HEX.charCodeAt(c & 15);
            }
        }
        out[to++] = 34;
        this.used = to;
    }

    /** Many rows repeat the date of the row before. */
    private when(i: number, buf: Buffer, bytes: Uint8Array, a: number, b: number): void {
        const last = this.lastDate[i];
        const length = b - a;
        if (last.length === length) {
            let k = length - 1;
            while (k >= 0 && last[k] === bytes[a + k]) k -= 1;
            if (k < 0) {
                this.append(this.lastJson[i]);
                return;
            }
        }
        const json = plain(Buffer.from(JSON.stringify(this.date(buf, bytes, a, b))));
        this.lastDate[i] = bytes.slice(a, b);
        this.lastJson[i] = json;
        this.append(json);
    }

    /** What a parser of the application or a rarer type returned. */
    private value(v: unknown): void {
        const json = JSON.stringify(v);
        if (json === undefined) {
            throw new Error('A type parser returned a value that JSON cannot hold');
        }
        this.append(plain(Buffer.from(json)));
    }

    private append(part: Uint8Array): void {
        this.reserve(part.length + 8);
        const out = this.out;
        let to = this.used;
        for (let k = 0; k < part.length; k++) out[to++] = part[k];
        this.used = to;
    }

    private reserve(more: number): void {
        const need = this.used + more;
        if (need <= this.out.length) {
            return;
        }
        let size = this.out.length * 2;
        while (size < need) size *= 2;
        const wider: Uint8Array = new Uint8Array(size);
        wider.set(this.out.subarray(0, this.used));
        this.out = wider;
    }
}

function plain(b: Buffer): Uint8Array {
    return new Uint8Array(b.buffer as ArrayBuffer, b.byteOffset, b.length);
}
