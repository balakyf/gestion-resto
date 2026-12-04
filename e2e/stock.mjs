// Stock: a sale leaves the bar's stock at « Prêt », then the back-office and the storekeeper's screen at work.
// SHOTS=<folder> saves screenshots.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, apiAs, waitFor, tabletLogin, BASE } from './lib.mjs';

let browser = null;
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' }); };

async function addItem(page, cat, item, choices = [], plus = 0) {
  await page.click(`text=${cat} >> nth=0`);
  await page.click(`text=${item} >> nth=0`);
  await sleep(300);
  for (const c of choices) await page.getByRole('button', { name: c }).first().click();
  for (let i = 0; i < plus; i++) await page.getByRole('button', { name: 'add' }).last().click();
  const add = page.getByRole('button', { name: /^Ajouter/ });
  if (await add.isVisible().catch(() => false)) await add.click();
  await sleep(200);
}

try {
  resetDb();
  cli('seed-demo.ts');
  await startServer();
  browser = await chromium.launch();
  const mgrApi = await apiAs(browser, 'selom.a');
  const barApi = await apiAs(browser, 'edem.a');
  const stock = async () => (await mgrApi.ctx.request.get(BASE + '/api/stock')).json();
  const art = async id => (await stock()).arts.find(a => a.id === id);
  const before = { pils: (await art('pils65')).qty.bar, rhum: (await art('rhum')).qty.bar };

  console.log('Sale');
  const tab = await tabletLogin(browser, 'kossi.a');
  await tab.getByText('E1', { exact: true }).first().click();
  await tab.getByRole('button', { name: '2', exact: true }).click();
  await addItem(tab, 'Bières', 'Pils', ['Grand 65 cl'], 1);
  await addItem(tab, 'Cocktails', 'Mojito');
  await tab.getByRole('button', { name: /Envoyer/ }).click();
  await waitFor(() => tab.evaluate(() => window.AVBus.pending() === 0), 8000, 'order sent');
  check((await art('pils65')).qty.bar === before.pils, 'sending the order takes nothing yet');
  // the bar marks everything ready
  const s = await barApi.state();
  const o = JSON.parse(JSON.stringify(s.data.orders.E1));
  for (const l of o.lines) if (l.dest === 'bar') { l.status = 'ready'; l.readyAt = Date.now(); }
  const r = await barApi.ctx.request.post(BASE + '/api/changes', { data: { id: 'e2e-ready-' + Date.now(), base: { 'order:E1': s.revs['order:E1'] }, set: { 'order:E1': o }, del: [], events: [] } });
  check(r.ok(), 'the bar marks E1 ready');
  const pils = (await art('pils65')).qty.bar, rhum = (await art('rhum')).qty.bar;
  check(pils === before.pils - 2, `2 Pils 65 cl left the bar (${before.pils} → ${pils})`);
  check(Math.abs(rhum - (before.rhum - 5 / 70)) < 0.002, 'the mojito took 5 cl of rum from the bar');

  console.log('Back-office');
  const mgr = await screen(browser, '/manager?page=stock', { width: 1440, height: 900 });
  await signIn(mgr, 'selom.a', 'demo1234');
  await mgr.waitForSelector('text=Valeur du stock', { timeout: 15000 });
  await sleep(400);
  mgr.errors.length = 0; // the 401 of the page loaded before signing in
  check(await mgr.isVisible('text=Pils 65 cl'), 'the stock page lists the articles');
  check(await mgr.getByRole('button', { name: /Stock/ }).first().isVisible(), 'Stock is in the back-office menu');
  await shot(mgr, 'stock-articles');
  await mgr.getByRole('button', { name: /Sous le seuil · / }).click();
  await sleep(200);
  await shot(mgr, 'stock-low');

  await mgr.getByRole('tab', { name: /Mouvements/ }).click();
  check(await mgr.waitForSelector('.stk-row.mv >> text=Table E1', { timeout: 5000 }).then(() => true, () => false), 'the sale shows in the movements with its table');
  await shot(mgr, 'stock-moves');

  // a transfer from the store to the bar, then received with one bottle missing
  await mgr.getByRole('tab', { name: /Transferts/ }).click();
  await mgr.getByRole('button', { name: /Nouveau transfert/ }).click();
  await mgr.locator('.sheet select').selectOption('flag65');
  await mgr.locator('.sheet .qty-entry input').first().fill('2');
  await mgr.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await mgr.getByRole('button', { name: 'Créer le transfert' }).click();
  await mgr.waitForSelector('text=À envoyer', { timeout: 5000 });
  const flag0 = (await art('flag65')).qty;
  await shot(mgr, 'stock-transfer');
  await mgr.getByRole('button', { name: /Envoyer au bar/ }).click();
  await mgr.waitForSelector('text=Envoyé · en route', { timeout: 5000 });
  await mgr.getByRole('button', { name: 'Moins' }).last().click();
  await mgr.getByRole('button', { name: /Confirmer la réception/ }).click();
  await mgr.waitForSelector('text=Reçu', { timeout: 5000 });
  const flag1 = (await art('flag65')).qty;
  check(flag1.mag === flag0.mag - 24 && flag1.bar === flag0.bar + 23, `2 crates left the store, 23 bottles reached the bar (store ${flag0.mag} → ${flag1.mag}, bar ${flag0.bar} → ${flag1.bar})`);

  // the kitchen count
  await mgr.getByRole('tab', { name: /Inventaire/ }).click();
  await mgr.getByRole('tab', { name: 'Cuisine', exact: true }).click();
  await sleep(200);
  const rows = mgr.locator('.stk-row.cnt:not(.th)');
  const n = await rows.count();
  for (let i = 0; i < n; i++) await rows.nth(i).locator('input').first().fill(String(i % 4 + 1));
  await shot(mgr, 'stock-count');
  await mgr.getByRole('button', { name: 'Valider l’inventaire' }).click();
  await waitFor(async () => (await stock()).counts.length === 1, 5000, 'count saved');
  const c = (await stock()).counts[0];
  check(c.loc === 'cui' && c.n === n, `the kitchen count is saved (${c.id}, ${c.n} articles, ${c.gaps} gaps, ${c.value} F)`);

  // a menu item's fiche technique
  await mgr.getByRole('button', { name: /Carte & prix/ }).click();
  await mgr.getByRole('button', { name: /^Grillades/ }).first().click();
  await mgr.getByRole('button', { name: /Poulet braisé/ }).first().click();
  await mgr.waitForSelector('text=Fiche technique · stock', { timeout: 5000 });
  await mgr.locator('.recipe').scrollIntoViewIfNeeded();
  check(await mgr.isVisible('text=Coût matière'), 'the dish sheet shows its fiche technique and material cost');
  await shot(mgr, 'carte-fiche');
  await mgr.keyboard.press('Escape');
  check(mgr.errors.length === 0, 'no console errors in the back-office (' + mgr.errors.slice(0, 3).join(' | ') + ')');
  check(mgr.external.length === 0, 'the back-office loads nothing from outside the server');

  console.log('Storekeeper');
  const kod = await screen(browser, '/stock', { width: 1440, height: 900 });
  await signIn(kod, 'kodjo.a', 'demo1234');
  await kod.waitForSelector('text=Valeur du stock', { timeout: 15000 });
  kod.errors.length = 0;
  check(await kod.isVisible('text=Kodjo Agbeko'), 'the storekeeper has a stock screen of their own');
  await kod.getByRole('button', { name: /Mouvements/ }).click();
  await kod.getByRole('button', { name: /Enregistrer une entrée/ }).click();
  await kod.locator('.sheet select').selectOption('coca33');
  await kod.locator('.sheet .qty-entry input').first().fill('1');
  const coca0 = (await art('coca33')).qty.mag;
  await kod.getByRole('button', { name: 'Enregistrer l’entrée' }).click();
  await waitFor(async () => (await art('coca33')).qty.mag === coca0 + 24, 5000, 'reception');
  check(true, 'a reception of 1 crate of Coca-Cola 33 cl adds 24 bottles to the store');
  await shot(kod, 'stock-keeper');
  check(kod.errors.length === 0, 'no console errors on the stock screen (' + kod.errors.slice(0, 3).join(' | ') + ')');
} catch (e) {
  console.error(e);
  check(false, 'run completed: ' + e.message);
} finally {
  try { if (browser) await browser.close(); } finally { await stopServer(); }
}
finish();
