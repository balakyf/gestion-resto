// Menu QR and the kitchen tools: a customer orders from the table, a waiter confirms, the kitchen gets the
// ticket; calls and bill requests; an item marked sold out in advance; the station's low stock.
// SHOTS=<folder> saves screenshots.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, apiAs, waitFor, tabletLogin, BASE } from './lib.mjs';

let browser = null;
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' }); };
const phone = { width: 390, height: 844 };

/** taps an item on the customer's menu, picking the first choice of each required option */
async function order(page, cat, item) {
  await page.locator('.qr-cat', { hasText: cat }).first().click();
  await page.locator('.qr-item', { hasText: item }).first().click();
  await sleep(250);
  if (await page.locator('.qr-sheet').isVisible().catch(() => false)) {
    for (const g of await page.locator('.qr-group').all()) if (await g.locator('.req').count()) await g.locator('.qr-chip').first().click();
    await page.getByRole('button', { name: /^Ajouter ·/ }).click();
  }
  await sleep(200);
}

try {
  resetDb();
  cli('seed-demo.ts');
  await startServer();
  browser = await chromium.launch();
  const mgr = await apiAs(browser, 'selom.a');
  const links = (await (await mgr.ctx.request.get(BASE + '/api/qr/links')).json()).links;
  check(links.length > 5, 'the back-office reads one QR link per table');
  const link = links.find(l => l.table === 'T4') || links[0];
  const T = link.table;

  console.log('Customer orders from table ' + T);
  const cust = await screen(browser, link.path, phone);
  await cust.waitForSelector('text=Bienvenue', { timeout: 10000 });
  check(await cust.locator('text=Table ' + T).first().isVisible(), 'the page knows its table');
  await shot(cust, 'qr-1-home');
  await cust.click('text=Voir la carte et commander');
  await order(cust, 'Grillades', 'Brochettes');
  await order(cust, 'Grillades', 'Brochettes');
  await order(cust, 'Bières', 'Pils');
  await shot(cust, 'qr-2-menu');
  check(await cust.locator('.qr-cartbar').isVisible(), 'the cart bar shows what was added');
  await cust.click('.qr-cartbar');
  await cust.fill('input[placeholder="Prénom"]', 'Afi');
  await shot(cust, 'qr-3-cart');
  await cust.click('text=Envoyer la commande');
  await cust.waitForSelector('text=Merci Afi', { timeout: 8000 });
  await shot(cust, 'qr-4-sent');
  check(await cust.locator('.qr-steps li.cur', { hasText: 'Commande envoyée' }).isVisible(), 'the order waits for a waiter');
  check((await (await fetch(BASE + '/api/qr/menu?t=' + T + '&k=wrong')).status) === 404, 'a wrong key reads nothing');

  console.log('Waiter confirms');
  const tab = await tabletLogin(browser, 'kossi.a');
  await tab.waitForSelector('text=Commande QR · Table ' + T, { timeout: 8000 });
  check(true, 'the QR order is in every waiter’s inbox while the table is free');
  await tab.locator('.inbox-row', { hasText: 'Commande QR · Table ' + T }).getByRole('button', { name: 'Voir' }).click();
  await sleep(300);
  await shot(tab, 'qr-5-tablet-sheet');
  await tab.getByRole('button', { name: 'Prendre la table et envoyer' }).click();
  await waitFor(() => tab.evaluate(() => window.AVBus.pending() === 0), 8000, 'confirmation sent');
  const s = await mgr.state();
  const o = s.data.orders[T];
  check(o && o.w === 'kossi' && o.lines.length === 2 && o.lines.every(l => l.status === 'sent' && l.qr), 'the table is Kossi’s, the lines went to kitchen and bar');
  await cust.waitForSelector('text=Confirmée par Kossi A.', { timeout: 15000 });
  check(true, 'the customer sees who confirmed');

  console.log('Kitchen');
  // a loss takes one kitchen article under its minimum
  const arts = (await (await mgr.ctx.request.get(BASE + '/api/stock')).json()).arts;
  const a = arts.find(x => x.active && x.min.cui > 0 && x.qty.cui >= x.min.cui);
  if (a) await mgr.ctx.request.post(BASE + '/api/stock/moves', { data: { dir: 'out', why: 'casse', loc: 'cui', art: a.id, qty: a.qty.cui - a.min.cui + 1 } });
  const kds = await screen(browser, '/cuisine');
  await signIn(kds, 'ama.k', 'demo1234');
  await kds.waitForSelector('.kds-card', { timeout: 10000 });
  kds.errors.length = 0; // the sign-in screen's first call is refused (401) by design
  check(await kds.locator('.kds-card', { hasText: 'Commande QR' }).isVisible(), 'the kitchen ticket says it came from the QR menu');
  check(await kds.locator('.kds-print').first().isVisible(), 'each ticket can be printed');
  await shot(kds, 'qr-6-kitchen');
  await kds.locator('.kds-card', { hasText: 'Commande QR' }).getByRole('button', { name: /^Accepter/ }).click();
  await cust.waitForSelector('.qr-steps li.cur >> text=En préparation', { timeout: 15000 });
  check(true, 'the customer sees « En préparation »');

  console.log('Sold out ahead of time');
  await kds.click('text=Épuisés');
  await kds.locator('.kds-so-item', { hasText: 'Poulet braisé' }).first().click();
  // the kitchen chooses between « épuisé » and « pas encore prêt »
  await kds.getByRole('button', { name: 'Marquer épuisé' }).click();
  await shot(kds, 'qr-7-soldout');
  await kds.getByRole('button', { name: 'Terminé' }).click();
  await waitFor(async () => (await mgr.state()).data.menu.poulet?.out, 5000, 'sold out saved');
  check(await kds.locator('.kds-out', { hasText: 'Poulet braisé' }).isVisible(), 'the item shows in « Retirés de la carte »');
  await cust.reload();
  await cust.click('text=Voir la carte et commander');
  await cust.locator('.qr-cat', { hasText: 'Grillades' }).first().click();
  check(await cust.locator('.qr-item.out', { hasText: 'Poulet braisé' }).isVisible(), 'the QR menu shows it sold out');

  console.log('Low stock and transfer');
  const low = await kds.locator('.kds-low').isVisible();
  if (low) {
    await kds.getByRole('button', { name: 'Demander un transfert du magasin' }).click();
    await kds.waitForSelector('text=/Demande TR-\\d+ en attente/', { timeout: 8000 });
    const st = await (await mgr.ctx.request.get(BASE + '/api/stock')).json();
    check(st.transfers.some(t => t.status === 'requested' && t.to === 'cui'), 'the kitchen’s request reaches the store');
    await shot(kds, 'qr-8-lowstock');
  } else check(false, 'the demo kitchen stock has articles under their minimum');

  console.log('Call and bill');
  await cust.click('.qr-back');
  await cust.click('text=Appeler un serveur');
  await tab.waitForSelector('text=Appel · Table ' + T, { timeout: 8000 });
  await tab.locator('.inbox-row', { hasText: 'Appel · Table ' + T }).getByRole('button', { name: 'J’y vais' }).click();
  await waitFor(async () => (await mgr.state()).data.inbox.some(x => x.kind === 'call' && x.status === 'done'), 5000, 'call handled');
  check(true, 'the waiter answers the call');
  await cust.click('text=L’addition');
  await tab.waitForSelector('text=L’addition · Table ' + T, { timeout: 8000 });
  check(true, 'the bill request reaches the table’s waiter');
  await shot(tab, 'qr-9-tablet-inbox');

  console.log('Back-office QR codes');
  const bo = await screen(browser, '/manager');
  await signIn(bo, 'selom.a', 'demo1234');
  await bo.waitForSelector('text=Salle', { timeout: 10000 });
  bo.errors.length = 0;
  await bo.locator('text=Salle').first().click();
  await bo.getByRole('button', { name: 'QR codes' }).click();
  await bo.waitForSelector('.qr-code-card svg', { timeout: 8000 });
  check(await bo.locator('.qr-code-card').count() === links.length, 'one printable code per table');
  check(await bo.getByRole('button', { name: 'Tout imprimer' }).isEnabled(), 'all codes can be printed at once');
  await shot(bo, 'qr-10-codes');

  for (const p of [cust, tab, kds, bo]) {
    check(!p.errors.length, 'no console error on ' + p.url().replace(BASE, '') + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
    check(!p.external.length, 'nothing loaded from outside on ' + p.url().replace(BASE, ''));
  }
} catch (e) {
  console.error(e);
  check(false, 'run without error');
} finally {
  await browser?.close();
  await stopServer();
}
finish();
