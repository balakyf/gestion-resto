import { buildApp } from './app.js';
import { migrate } from './db.js';

await migrate();
const app = await buildApp();
const port = Number(process.env.PORT || 3000);
await app.listen({ port, host: process.env.HOST || '0.0.0.0' });
console.log(`Au Village server on :${port}`);
