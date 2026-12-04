// Loads the prototype's menu (with its fiches techniques), floor plan, team and stock into the database, for testing only (password demo1234).
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, migrate, tx } from '../db.js';
import { createStaff } from '../auth.js';
import { LOCS } from '../stock.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function loadPrototype(): Promise<any> {
  const file = path.resolve(here, '../../../Restaurant Management System Design/au-village-data.js');
  const ctx: any = { window: {} };
  vm.runInNewContext(await readFile(file, 'utf8'), ctx);
  return ctx.window.AV;
}

export async function seedDemo(): Promise<void> {
  const AV = await loadPrototype();
  const carte = JSON.parse(JSON.stringify(AV.carteSeed()));
  const floor = { zones: AV.zones, tables: AV.tables.map((t: any) => ({ id: t.id, zone: t.zone, seats: t.seats, shape: t.shape, x: t.x, y: t.y })) };
  const settings = { name: 'Au Village', address: 'Lomé, Togo', phone: '', nif: 'DEMO-NIF', rccm: 'DEMO-RCCM', footer: 'Merci de votre visite !' };
  await tx(async c => {
    for (const [key, value] of [['carte', carte], ['floor', floor], ['settings', settings]] as const) {
      await c.query(`INSERT INTO entities(key, value, rev, updated_by) VALUES ($1,$2,1,'seed') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, rev = entities.rev + 1`, [key, JSON.stringify(value)]);
    }
    // the prototype's stock, each starting quantity written as a « Stock de départ » movement
    const has = await c.query('SELECT 1 FROM stock_articles LIMIT 1');
    if (!has.rows[0]) {
      const sup = (id: string) => (AV.suppliers.find((x: any) => x.id === id) || {}).name || '';
      for (const a of AV.stockSeed()) {
        const rec = { name: a.name, cat: a.cat, sup: sup(a.sup), unit: a.unit, buy: a.buy, use: a.use, cost: a.cost, min: a.min, track: a.track };
        await c.query('INSERT INTO stock_articles(id, record, qty_mag, qty_bar, qty_cui) VALUES ($1,$2,$3,$4,$5)', [a.id, rec, a.qty.mag, a.qty.bar, a.qty.cui]);
        for (const l of LOCS) if (a.qty[l]) await c.query(`INSERT INTO stock_moves(type, art, loc, qty, cost, who, ref) VALUES ('ouverture',$1,$2,$3,$4,'Démo','Stock de départ')`, [a.id, l, a.qty[l], a.cost]);
      }
    }
    for (const m of AV.team) {
      const exists = await c.query('SELECT 1 FROM staff WHERE id = $1 OR username = $2', [m.id, m.user]);
      if (!exists.rows[0]) await createStaff({ ...m }, 'demo1234', '1234', c);
    }
  });
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!);
if (isMain) {
  await migrate();
  await seedDemo();
  console.log('Données de démonstration chargées (mot de passe des comptes : demo1234).');
  await pool.end();
}
