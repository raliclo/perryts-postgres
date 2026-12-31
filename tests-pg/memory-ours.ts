import pg from '../src/pg/index';
import { memory } from './memory';

memory(pg).then(() => process.exit(0), (e) => { console.log('crashed\t' + e.message); process.exit(1); });
