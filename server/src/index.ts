import { buildApp } from './app.js';
import { migrate } from './db.js';
import { syncStockOut } from './stockout.js';

await migrate();
const app = await buildApp();
await syncStockOut().catch(e => console.error('stockout', e));
const port = Number(process.env.PORT || 3000);
await app.listen({ port, host: process.env.HOST || '0.0.0.0' });
console.log(`Au Village server on :${port}`);
