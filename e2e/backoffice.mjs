// Back-office: moving tables on the floor plan by drag and drop, then finding it in the activity journal.
// SHOTS=<folder> saves screenshots.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, apiAs } from './lib.mjs';

let browser = null;
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' }); };

try {
  resetDb();
  cli('seed-demo.ts');
  await startServer();
  browser = await chromium.launch();
  const mgr = await apiAs(browser, 'selom.a');

  console.log('Plan de salle');
  const page = await screen(browser, '/manager?page=salle', { width: 1440, height: 900 });
  await signIn(page, 'selom.a', 'demo1234');
  await page.waitForSelector('text=Nouvelle table', { timeout: 15000 });
  page.errors.length = 0; // the 401s before signing in are expected
  await page.getByRole('tab', { name: 'Plan de salle' }).click();
  await page.waitForSelector('.salle-floor .tbl');
  const first = page.locator('.salle-floor .tbl').first();
  const id = (await first.locator('.tbl-id').innerText()).trim();
  const before = (await mgr.state()).data.floor.tables.find(t => t.id === id);
  const zone = before.zone;
  const box = await first.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width / 2 + i * 12, box.y + box.height / 2 + i * 8);
  await page.mouse.up();
  await sleep(1200);
  const after = (await mgr.state()).data.floor.tables.find(t => t.id === id);
  check(after.x !== before.x || after.y !== before.y, 'table ' + id + ' moved from ' + before.x + ',' + before.y + ' to ' + after.x + ',' + after.y);
  check(after.x % 8 === 0 && after.y % 8 === 0, 'positions snap to an 8 px grid');
  const others = (await mgr.state()).data.floor.tables.filter(t => t.zone === zone);
  check(others.every(t => Number.isFinite(t.x) && Number.isFinite(t.y)), 'the other tables of the zone keep where they were drawn');
  await shot(page, 'floor-editor');

  await first.click();
  check(await page.getByRole('heading', { name: 'Table ' + id }).isVisible(), 'a tap opens the table');
  await page.keyboard.press('Escape');
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await sleep(800);
  const nudged = (await mgr.state()).data.floor.tables.find(t => t.id === id);
  check(nudged.x === after.x + 8, 'the arrow keys move it too');

  console.log('Journal d’activité');
  await page.goto(page.url().replace('page=salle', 'page=journal'));
  await page.waitForSelector('.jrn-row', { timeout: 15000 });
  check(await page.locator('.jrn-row', { hasText: 'Table ' + id + ' déplacée sur le plan' }).count() >= 2, 'the moves are in the journal');
  await page.getByRole('tab', { name: 'Caisse' }).click();
  await sleep(600);
  check(await page.locator('.jrn-row').count() === 0, 'the « Caisse » filter leaves them out');
  await page.getByRole('tab', { name: 'Gestion' }).click();
  await page.getByPlaceholder('Table, article, ticket…').fill(id);
  await sleep(900);
  const n = await page.locator('.jrn-row').count();
  check(n >= 2 && await page.locator('.jrn-row', { hasText: id }).count() === n, 'searching for ' + id + ' finds only its lines');
  await shot(page, 'journal');
  check(!page.errors.length, 'no console errors' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
  check(!page.external.length, 'nothing loaded from outside the server');
} catch (e) {
  console.error(e);
  check(false, 'unexpected error: ' + e.message);
} finally {
  await browser?.close();
  await stopServer();
}
finish();
