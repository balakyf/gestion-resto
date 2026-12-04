// Tasks 7-10: one service across real screens, each in its own browser.
import { chromium, resetDb, cli, startServer, stopServer, screen, check, finish, sleep, apiAs, waitFor, tabletLogin } from './lib.mjs';

const only = process.argv[2]; // run a single part: tablet | kitchen | cashier | manager
const want = part => !only || only === part;

resetDb();
cli('seed-demo.ts');
await startServer();
const browser = await chromium.launch();
const kitchenApi = await apiAs(browser, 'ama.k');
const e1 = async () => (await kitchenApi.state()).data.orders.E1;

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
  // ---------------- Task 7: waiter tablet ----------------
  if (want('tablet') || want('kitchen') || want('cashier')) {
    console.log('Tablet');
    const tab = await tabletLogin(browser, 'kossi.a');
    const other = await tabletLogin(browser, 'afi.d');
    globalThis.tab = tab; globalThis.other = other;
    await tab.getByText('E1', { exact: true }).first().click();
    await tab.getByRole('button', { name: '2', exact: true }).click();
    await addItem(tab, 'Grillades', 'Poulet braisé', ['Entier', 'Attiéké']);
    await addItem(tab, 'Bières', 'Pils', ['Grand 65 cl'], 1);
    await tab.getByRole('button', { name: /Envoyer/ }).click();
    const o = await waitFor(async () => { const x = await e1(); return x && x.lines.length === 2 && x.lines.every(l => l.status === 'sent') && x; }, 5000, 'E1 sent');
    check(o.w === 'kossi', 'the order is stored under the waiter who sent it');
    check(o.lines.find(l => l.id === 'poulet').detail.startsWith('Entier · Attiéké') && o.lines.find(l => l.id === 'poulet').unit === 7500, 'Poulet braisé Entier · Attiéké at 7 500 F');
    check(o.lines.find(l => l.id === 'pils').qty === 2 && o.lines.find(l => l.id === 'pils').unit === 1000, '2 Pils 65 cl at 1 000 F');
    await waitFor(() => other.evaluate(() => { const x = window.AVBus.read().orders.E1; return !!(x && x.lines.length === 2); }), 2000, 'second tablet sees E1');
    check(true, 'a second tablet sees table E1 within 2 s');

    // [RF 2] the server applies a send but the answer is lost: the retry must not create a second ticket
    await tab.getByText('E1', { exact: true }).first().click();
    await tab.waitForSelector('text=Table E1', { timeout: 5000 });
    await addItem(tab, 'Sucreries & eaux', 'Coca-Cola', ['Petit 33 cl']);
    let dropped = false;
    await tab.route('**/api/changes', async route => {
      if (!dropped && route.request().postData().includes('"sent"') && route.request().postData().includes('coca')) { dropped = true; await route.fetch(); return route.abort('connectionreset'); }
      return route.continue();
    });
    await tab.getByRole('button', { name: /Envoyer/ }).click();
    await waitFor(() => tab.evaluate(() => window.AVBus.pending() === 0), 15000, 'outbox drained');
    await tab.unroute('**/api/changes');
    const after = await e1();
    check(dropped, '[RF 2] the first answer was lost on the way back');
    check(after.lines.filter(l => l.id === 'coca').length === 1 && after.lines.length === 3, '[RF 2] exactly one Coca-Cola reached the kitchen after the retry');
    tab.errors = tab.errors.filter(e => !e.includes('ERR_CONNECTION_RESET')); // the reset we caused above
    check(tab.errors.length === 0 && other.errors.length === 0, 'no console errors on the tablets (' + tab.errors.concat(other.errors).slice(0, 3).join(' | ') + ')');
    check(tab.external.length === 0, 'the tablet loads nothing from outside the server');
    globalThis.tab = tab; globalThis.other = other;
  }

  // ---------------- Task 8: kitchen and bar ----------------
  if (want('kitchen') || want('cashier')) {
    console.log('Kitchen and bar');
    const tab = globalThis.tab;
    await tab.getByText('E1', { exact: true }).first().click();
    await tab.waitForSelector('text=Table E1', { timeout: 5000 });
    await addItem(tab, 'Accompagnements', 'Attiéké');
    await tab.getByRole('button', { name: /Envoyer/ }).click();
    await waitFor(async () => (await e1()).lines.some(l => l.id === 'attieke' && l.status === 'sent'), 5000, 'attiéké sent');
    const kds = await screen(browser, '/cuisine');
    globalThis.kds = kds;
    await kds.fill('#av-login-user', 'ama.k'); await kds.fill('#av-login-pass', 'demo1234'); await kds.click('#av-login-go');
    await kds.waitForSelector('text=Nouveaux', { timeout: 15000 });
    kds.errors.length = 0;
    await sleep(1500);
    // tickets in "Nouveaux": Poulet braisé first, Attiéké second
    await kds.getByText('Disponible').nth(1).click();
    await kds.getByRole('button', { name: 'Tout indisponible' }).click();
    await waitFor(async () => (await e1()).lines.find(l => l.id === 'attieke').status === 'cancelled', 5000, 'attiéké refused');
    const st1 = await kitchenApi.state();
    check(st1.data.menu.attieke && st1.data.menu.attieke.out, 'Attiéké is marked sold out for everyone');
    check(st1.data.inbox.some(x => x.kind === 'unavail' && x.table === 'E1'), 'the waiter gets an "indisponible" alert');
    await waitFor(() => tab.evaluate(() => !!(window.AVBus.read().menu.attieke || {}).out), 3000, 'tablet sees sold out');
    check(true, 'the tablet knows Attiéké is sold out');

    // [RF 1] the waiter sends a new round while the kitchen accepts the first one: both survive
    await tab.getByText('E1', { exact: true }).first().click();
    await tab.waitForSelector('text=Table E1', { timeout: 5000 });
    await addItem(tab, 'Accompagnements', 'Frites');
    await Promise.all([
      tab.getByRole('button', { name: /Envoyer/ }).click(),
      kds.getByRole('button', { name: 'Accepter' }).first().click()
    ]);
    await waitFor(async () => { const o = await e1(); return o.lines.find(l => l.id === 'frites')?.status === 'sent' && o.lines.find(l => l.id === 'poulet').status === 'prep'; }, 8000, 'both changes kept');
    check(true, '[RF 1] the new round and the kitchen’s acceptance are both kept');

    await kds.getByRole('button', { name: /Prêt/ }).first().click();
    await waitFor(async () => (await e1()).lines.find(l => l.id === 'poulet').status === 'ready', 5000, 'poulet ready');
    await waitFor(() => tab.evaluate(() => window.AVBus.read().orders.E1.lines.some(l => l.id === 'poulet' && l.status === 'ready')), 3000, 'tablet sees ready');
    check(true, 'Ready reaches the waiter’s tablet');
    await kds.getByText('Attiéké', { exact: true }).last().click().catch(() => {});
    const back = kds.getByRole('button', { name: /Remettre en vente|Attiéké/ }).last();
    await back.click();
    await waitFor(async () => !(await kitchenApi.state()).data.menu.attieke, 5000, 'back on sale');
    check(true, '"Remettre en vente" clears the sold-out mark');

    const bar = await screen(browser, '/bar');
    await bar.fill('#av-login-user', 'edem.a'); await bar.fill('#av-login-pass', 'demo1234'); await bar.click('#av-login-go');
    await bar.waitForSelector('text=Nouveaux', { timeout: 15000 });
    bar.errors.length = 0;
    await bar.getByRole('button', { name: 'Accepter' }).first().click();
    await waitFor(async () => (await e1()).lines.find(l => l.id === 'pils').status === 'prep', 5000, 'bar accepted');
    check(true, 'the bar screen shows only drinks and can accept them');
    check(!(await bar.isVisible('text=Poulet braisé')), 'food does not show on the bar screen');
    check(kds.errors.length === 0 && bar.errors.length === 0, 'no console errors on kitchen and bar (' + kds.errors.concat(bar.errors).slice(0, 3).join(' | ') + ')');
    globalThis.bar = bar;
  }

  // ---------------- Task 9: cashier ----------------
  if (want('cashier')) {
    console.log('Cashier');
    const tab = globalThis.tab, other = globalThis.other;
    const srv = async () => (await kitchenApi.state()).data;
    const billOf = o => { const ls = o.lines.filter(l => l.status !== 'draft' && l.status !== 'cancelled'); return Math.max(0, ls.reduce((a, l) => a + l.qty * l.unit, 0) - ((o.discount && o.discount.amount) || 0)); };
    const askBill = async (page, tid) => {
      await page.getByText(tid, { exact: true }).first().click();
      await page.waitForSelector('text=Table ' + tid, { timeout: 5000 });
      await page.getByRole('button', { name: /Addition/ }).first().click();
      await page.getByRole('button', { name: /Imprimer à la caisse/ }).click();
      await waitFor(async () => !!((await srv()).orders[tid] || {}).bill, 5000, tid + ' bill asked');
    };
    await askBill(tab, 'E1');
    const total1 = billOf((await srv()).orders.E1);

    const caisse = await screen(browser, '/caisse');
    globalThis.caisse = caisse;
    await caisse.fill('#av-login-user', 'akossiwa.m'); await caisse.fill('#av-login-pass', 'demo1234'); await caisse.click('#av-login-go');
    await caisse.waitForSelector('text=À encaisser', { timeout: 15000 });
    await caisse.waitForSelector('text=Caisse fermée', { timeout: 5000 }).catch(() => {});
    caisse.errors.length = 0;
    await caisse.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed += 1; }; });
    check(await caisse.isVisible('text=Caisse fermée'), 'with no till open the header says "Caisse fermée"');
    check(await caisse.isVisible('text=Akossiwa Mensah'), 'the header shows the signed-in cashier');

    await caisse.getByRole('button', { name: /Table E1/ }).first().click();
    await caisse.getByRole('button', { name: 'Montant exact' }).click();
    await caisse.getByRole('button', { name: /^Encaisser/ }).click();
    await caisse.waitForSelector('#av-toast.on', { timeout: 3000 });
    check((await caisse.textContent('#av-toast')).includes('Ouvrez la caisse avant d’encaisser'), '[RF 3] paying with no open till is refused with "Ouvrez la caisse avant d’encaisser"');
    check(!!(await srv()).orders.E1, '[RF 3] the bill stays waiting');

    await caisse.getByRole('button', { name: /Ouvrir la caisse/ }).first().click();
    await caisse.fill('input[placeholder="Fond de caisse"]', '20000');
    await caisse.getByRole('button', { name: /Ouvrir avec ce fond/ }).click();
    const sh = await waitFor(async () => { const x = (await srv()).shift; return x && !x.closed && x; }, 5000, 'till open');
    check(sh.float === 20000 && sh.openedBy === 'Akossiwa M.', 'the till opens with a 20 000 F float, by Akossiwa M.');
    await caisse.waitForSelector('text=fond de caisse 20 000 F', { timeout: 3000 });

    await caisse.getByRole('button', { name: /Table E1/ }).first().click();
    await caisse.getByRole('button', { name: '+10 000' }).click();
    await caisse.getByRole('button', { name: '+10 000' }).click();
    await caisse.getByRole('button', { name: /^Encaisser/ }).click();
    const p1 = await waitFor(async () => { const d = await srv(); return !d.orders.E1 && d.paid.length === 1 && d.paid[0]; }, 5000, 'E1 paid');
    check(p1.ticket === 1 && p1.total === total1 && p1.change === 20000 - total1, `ticket n° 1, total ${total1} F, change ${20000 - total1} F`);
    await caisse.waitForSelector('text=N° 000001', { timeout: 3000 });
    const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    if (process.env.SHOTS) await caisse.screenshot({ path: process.env.SHOTS + '/caisse-receipt.png' });
    check(await caisse.isVisible(`text=Remettez le ticket et ${fmt(20000 - total1)} F de monnaie`), 'the receipt sheet tells the change to give back');
    await waitFor(() => caisse.evaluate(() => window.__printed === 1), 3000, 'printed');
    const pr = await caisse.textContent('#av-print');
    check(pr.includes('TICKET DE CAISSE') && pr.includes('N° 000001') && pr.includes('DEMO-NIF'), 'the ticket is printed once, with number and the restaurant’s NIF');
    await waitFor(() => tab.evaluate(() => !window.AVBus.read().orders.E1), 3000, 'tablet E1 gone');
    check(true, 'table E1 is free again on the tablet');
    await caisse.getByRole('button', { name: 'Terminé' }).click();

    // VAT invoice on a second bill
    await other.getByText('E2', { exact: true }).first().click();
    await other.getByRole('button', { name: '1', exact: true }).click();
    await addItem(other, 'Sucreries & eaux', 'Coca-Cola', ['Petit 33 cl']);
    await other.getByRole('button', { name: /Envoyer/ }).click();
    await waitFor(async () => ((await srv()).orders.E2 || { lines: [] }).lines.some(l => l.status === 'sent'), 5000, 'E2 sent');
    await askBill(other, 'E2');
    const total2 = billOf((await srv()).orders.E2);
    await caisse.getByRole('button', { name: /Table E2/ }).first().click();
    await caisse.getByRole('button', { name: /Facture TVA/ }).click();
    await caisse.fill('input[placeholder="Nom ou raison sociale"]', 'Société Lawson');
    await caisse.fill('input[placeholder="NIF (facultatif)"]', 'NIF-778');
    await caisse.getByRole('button', { name: 'Montant exact' }).click();
    await caisse.getByRole('button', { name: /^Encaisser/ }).click();
    const p2 = await waitFor(async () => { const d = await srv(); return d.paid.length === 2 && d.paid.find(x => x.ticket === 2); }, 5000, 'E2 paid');
    check(p2.doc === 'invoice' && p2.invName === 'Société Lawson' && p2.change === 0, 'the invoice is recorded with the client’s name and no change');
    await waitFor(() => caisse.evaluate(() => window.__printed === 2), 3000, 'invoice printed');
    const inv = await caisse.textContent('#av-print');
    check(inv.includes('FACTURE') && inv.includes('Société Lawson') && inv.includes('NIF-778') && inv.includes('DEMO-NIF') && inv.includes('TVA 18 %'), 'the VAT invoice shows the client, both NIFs and TVA 18 %');
    await caisse.getByRole('button', { name: 'Terminé' }).click();

    // the manager cancels the invoice with their password at the cashier
    await caisse.getByRole('button', { name: /Encaissées/ }).click();
    await caisse.getByRole('button', { name: /Ticket n° 2/ }).click();
    await caisse.getByRole('button', { name: /Annuler le ticket/ }).click();
    await caisse.fill('input[placeholder="Identifiant du manager"]', 'selom.a');
    await caisse.fill('input[placeholder="Mot de passe du manager"]', 'demo1234');
    await caisse.fill('input[placeholder="Motif de l’annulation"]', 'Erreur de table');
    await caisse.getByRole('button', { name: /Confirmer l’annulation/ }).click();
    const c2 = await waitFor(async () => { const x = (await srv()).paid.find(y => y.ticket === 2); return x.status === 'cancelled' && x; }, 5000, 'ticket 2 cancelled');
    check(c2.cancelledBy === 'Sélom A.' && c2.cancelReason === 'Erreur de table', 'the manager cancels ticket n° 2 with a reason');
    await caisse.waitForSelector('text=Ticket annulé', { timeout: 3000 });
    check(true, 'the cancelled ticket shows as cancelled');

    // close with an exact count
    const expected = 20000 + total1;
    check((await caisse.textContent('header')).includes(fmt(expected) + ' F'), `the header expects ${fmt(expected)} F in the drawer`);
    await caisse.getByRole('button', { name: /Clôturer la caisse/ }).click();
    const denoms = [10000, 5000, 2000, 1000, 500, 500, 250, 200, 100, 50, 25];
    let left = expected; const inputs = caisse.locator('input[inputmode="numeric"]');
    for (let i = 0; i < denoms.length; i++) { const n = Math.floor(left / denoms[i]); left -= n * denoms[i]; await inputs.nth(i).fill(String(n)); }
    await caisse.waitForSelector('text=La caisse est juste.', { timeout: 3000 });
    if (process.env.SHOTS) await caisse.screenshot({ path: process.env.SHOTS + '/caisse-close.png' });
    await caisse.getByRole('button', { name: /Clôturer et imprimer le rapport/ }).click();
    const z = await waitFor(async () => { const x = (await srv()).shift; return x && x.closed && x; }, 5000, 'till closed');
    check(z.expected === expected && z.counted === expected && z.gap === 0, 'the till closes with gap 0');
    await caisse.waitForSelector('text=Caisse clôturée', { timeout: 3000 });
    check(await caisse.isVisible('text=Caisse fermée'), 'the header says the till is closed');
    check(caisse.errors.length === 0, 'no console errors on the cashier (' + caisse.errors.slice(0, 3).join(' | ') + ')');
    check(caisse.external.length === 0, 'the cashier loads nothing from outside the server');
  }
} catch (e) {
  check(false, 'FAILED: ' + e.message);
  for (const [n, pg] of Object.entries({ tab: globalThis.tab, other: globalThis.other, kds: globalThis.kds, bar: globalThis.bar, caisse: globalThis.caisse })) if (pg) { await pg.screenshot({ path: '/tmp/claude-0/-home-user/37c0440c-d7b3-5236-a90e-c014b635a8f8/scratchpad/fail-' + n + '.png' }); console.log(n, 'errors', pg.errors.slice(0, 5)); }
  console.log('E1 on server:', String(JSON.stringify(await e1())).slice(0, 800));
  process.exitCode = 1;
} finally {
  await browser.close();
  await stopServer();
}
finish();
