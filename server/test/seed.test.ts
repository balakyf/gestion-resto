import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { pool } from '../src/db.js';
import { resetDb, appForTest, login, state } from './helpers.js';
import { seedDemo } from '../src/cli/seed-demo.js';

describe('demo seed', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await pool.end(); });
  it('loads the prototype menu, tables and team', async () => {
    await seedDemo();
    const app = await appForTest();
    const cookie = await login(app, 'kossi.a', 'demo1234');
    const s = await state(app, cookie);
    expect(s.data.carte.items.find((i: any) => i.id === 'poulet').groups[0].choices).toEqual([['Demi', 4000], ['Entier', 7500]]);
    expect(s.data.floor.tables).toHaveLength(30);
    expect(s.data.staff.find((m: any) => m.id === 'selom').access).toContain('admin');
    const st = (await app.inject({ method: 'GET', url: '/api/stock', headers: { cookie: await login(app, 'selom.a', 'demo1234') } })).json();
    expect(st.arts.find((a: any) => a.id === 'pils65')).toMatchObject({ buy: { unit: 'casier', n: 12 }, qty: { bar: 34 } });
    expect(s.data.carte.items.find((i: any) => i.id === 'mojito').recipe.base[0]).toEqual(['rhum', 5]);
  });
});
