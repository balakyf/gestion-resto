// Tasks 7-10: one service across real screens, each in its own browser.
import { chromium, resetDb, cli, startServer, stopServer, screen, check, finish, sleep, apiAs, waitFor, tabletLogin, BASE } from './lib.mjs';

const only = process.argv[2]; // run a single part: tablet | kitchen | cashier | manager
const want = part => !only || only === part;

resetDb();
cli('seed-demo.ts');
await startServer();
const browser = await chromium.launch();
const kitchenApi = await apiAs(browser, 'ama.k');
const e1 = async () => (await kitchenApi.state()).data.orders.E1;

/** taps « Vu » on the waiter's alert banners (ready dish, call…), which cover the header */
async function seen(page) {
  for (let i = 0; i < 10 && await page.locator('.tab-alarm').isVisible().catch(() => false); i++) { await page.locator('.tab-alarm').first().click(); await sleep(150); }
}

async function addItem(page, cat, item, choices = [], plus = 0) {
  await page.click(`text=${cat} >> nth=0`);
  await page.click(`text=${item} >> nth=0`);
  await sleep(300);
  for (const c of choices) await page.locator('.sheet').getByRole('button', { name: c }).first().click();
  for (let i = 0; i < plus; i++) await page.getByRole('button', { name: 'add' }).last().click();
  const add = page.getByRole('button', { name: /^Ajouter/ });
  if (await add.isVisible().catch(() => false)) await add.click();
  await sleep(200);
}

try {
  // ---------------- Task 7: waiter tablet ----------------
  if (want('tablet') || want('kitchen') || want('cashier') || want('manager')) {
    console.log('Tablet');
    const tab = await tabletLogin(browser, 'kossi.a');
    const other = await tabletLogin(browser, 'afi.d');
    globalThis.tab = tab; globalThis.other = other;
    await tab.getByText('E1', { exact: true }).first().click();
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
  if (want('kitchen') || want('cashier') || want('manager')) {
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
    const back = kds.getByRole('button', { name: 'Remettre en vente : Attiéké' });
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
  if (want('cashier') || want('manager')) {
    console.log('Cashier');
    const tab = globalThis.tab, other = globalThis.other;
    const srv = async () => (await kitchenApi.state()).data;
    const billOf = o => { const ls = o.lines.filter(l => l.status !== 'draft' && l.status !== 'cancelled'); return Math.max(0, ls.reduce((a, l) => a + l.qty * l.unit, 0) - ((o.discount && o.discount.amount) || 0)); };
    const askBill = async (page, tid) => {
      await page.getByText(tid, { exact: true }).first().click();
      await page.waitForSelector('text=Table ' + tid, { timeout: 5000 });
      await seen(page);
      await page.getByRole('button', { name: /Addition/ }).first().click();
      await page.getByRole('button', { name: /Imprimer à la caisse/ }).click();
      await waitFor(async () => !!((await srv()).orders[tid] || {}).bill, 5000, tid + ' bill asked');
    };
    await askBill(tab, 'E1');
    const total1 = billOf((await srv()).orders.E1);
    globalThis.total1 = total1;

    const caisse = await screen(browser, '/caisse');
    globalThis.caisse = caisse;
    await caisse.fill('#av-login-user', 'akossiwa.m'); await caisse.fill('#av-login-pass', 'demo1234'); await caisse.click('#av-login-go');
    // the till opens on the bar: switch to « Encaisser »
    await caisse.getByRole('tab', { name: /^(point_of_sale)?Encaisser/ }).click({ timeout: 15000 });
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
    await caisse.waitForSelector('text=fond de caisse 20\u202f000 F', { timeout: 3000 });

    await caisse.getByRole('button', { name: /Table E1/ }).first().click();
    await caisse.getByRole('button', { name: '+10 000' }).click();
    await caisse.getByRole('button', { name: '+10 000' }).click();
    await caisse.getByRole('button', { name: /^Encaisser/ }).click();
    const p1 = await waitFor(async () => { const d = await srv(); return !d.orders.E1 && d.paid.length === 1 && d.paid[0]; }, 5000, 'E1 paid');
    check(p1.ticket >= 100000 && p1.ticket <= 999999 && p1.total === total1 && p1.change === 20000 - total1, `a random 6-digit ticket number, total ${total1} F, change ${20000 - total1} F`);
    await caisse.waitForSelector('text=N° ' + p1.ticket, { timeout: 3000 });
    const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    if (process.env.SHOTS) await caisse.screenshot({ path: process.env.SHOTS + '/caisse-receipt.png' });
    check(await caisse.isVisible(`text=Remettez le ticket et ${fmt(20000 - total1)} F de monnaie`), 'the receipt sheet tells the change to give back');
    await waitFor(() => caisse.evaluate(() => window.__printed === 1), 3000, 'printed');
    const pr = await caisse.textContent('#av-print');
    check(pr.includes('TICKET DE CAISSE') && pr.includes('N° ' + p1.ticket) && pr.includes('DEMO-NIF'), 'the ticket is printed once, with number and the restaurant’s NIF');
    await waitFor(() => tab.evaluate(() => !window.AVBus.read().orders.E1), 3000, 'tablet E1 gone');
    check(true, 'table E1 is free again on the tablet');
    await caisse.getByRole('button', { name: 'Terminé' }).click();

    // a second bill, paid with the exact amount (the till prints no VAT and no invoice)
    await other.getByText('E2', { exact: true }).first().click();
    await addItem(other, 'Sucreries & eaux', 'Coca-Cola', ['Petit 33 cl']);
    await other.getByRole('button', { name: /Envoyer/ }).click();
    await waitFor(async () => ((await srv()).orders.E2 || { lines: [] }).lines.some(l => l.status === 'sent'), 5000, 'E2 sent');
    await askBill(other, 'E2');
    const total2 = billOf((await srv()).orders.E2);
    await caisse.getByRole('button', { name: /Table E2/ }).first().click();
    await caisse.getByRole('button', { name: 'Montant exact' }).click();
    await caisse.getByRole('button', { name: /^Encaisser/ }).click();
    const p2 = await waitFor(async () => { const d = await srv(); return d.paid.length === 2 && d.paid.find(x => x.src === 'E2' && x.ticket); }, 5000, 'E2 paid');
    check(p2.doc === 'ticket' && p2.change === 0 && p2.total === total2, 'the exact amount is recorded with no change');
    // the till also prints the addition when the waiter asks for it: wait for the ticket itself
    await waitFor(async () => (await caisse.textContent('#av-print')).includes('N° ' + p2.ticket), 3000, 'ticket 2 printed');
    const t2 = await caisse.textContent('#av-print');
    check(t2.includes('TICKET DE CAISSE') && !t2.includes('TVA'), 'the ticket shows no VAT');
    await caisse.getByRole('button', { name: 'Terminé' }).click();

    // the manager cancels the second ticket with their password at the cashier
    await caisse.getByRole('tab', { name: /Encaissées/ }).click();
    await caisse.getByRole('button', { name: new RegExp('Ticket n° ' + p2.ticket) }).click();
    await caisse.getByRole('button', { name: /Annuler le ticket/ }).click();
    await caisse.fill('input[placeholder="Identifiant du manager"]', 'selom.a');
    await caisse.fill('input[placeholder="Mot de passe du manager"]', 'demo1234');
    await caisse.fill('input[placeholder="Motif de l’annulation"]', 'Erreur de table');
    await caisse.getByRole('button', { name: /Confirmer l’annulation/ }).click();
    const c2 = await waitFor(async () => { const x = (await srv()).paid.find(y => y.ticket === p2.ticket); return x.status === 'cancelled' && x; }, 5000, 'second ticket cancelled');
    check(c2.cancelledBy === 'Sélom A.' && c2.cancelReason === 'Erreur de table', 'the manager cancels the second ticket with a reason');
    await caisse.waitForSelector('text=Ticket annulé', { timeout: 3000 });
    check(true, 'the cancelled ticket shows as cancelled');
    const back2 = await waitFor(async () => (await srv()).orders['E2-R' + p2.ticket], 5000, 'bill back to pending');
    check(back2.bill && !back2.w && back2.lines.every(l => l.status === 'served') && billOf(back2) === p2.total, 'the cancelled ticket’s bill is back to pay, as E2-R' + p2.ticket + ', for the same ' + fmt(p2.total) + ' F');
    await caisse.getByRole('tab', { name: /À encaisser/ }).first().click();
    await caisse.waitForSelector('text=Table E2-R' + p2.ticket, { timeout: 3000 });
    check(true, 'the cashier sees it waiting to be paid again');

    // a withdrawal for the market (a slip is printed to sign) and change brought from the bank
    const printedBefore = await caisse.evaluate(() => window.__printed);
    await caisse.getByRole('button', { name: /Retrait \/ apport/ }).click();
    await caisse.locator('.sheet .chip', { hasText: 'Achat au marché' }).click();
    await caisse.fill('input[placeholder="0 F"]', '5000');
    await caisse.fill('input[placeholder^="ex. Tomates"]', 'Tomates, piment');
    await caisse.getByRole('button', { name: /Enregistrer le retrait/ }).click();
    const m1 = await waitFor(async () => (await srv()).moves.find(m => m.kind === 'out'), 5000, 'withdrawal saved');
    check(m1.amount === 5000 && m1.reason === 'marche' && m1.label === 'Tomates, piment' && m1.who === 'Akossiwa M.', 'a 5 000 F market withdrawal is recorded, signed by Akossiwa M.');
    await waitFor(() => caisse.evaluate(n => window.__printed === n + 1, printedBefore), 3000, 'slip printed');
    check((await caisse.textContent('#av-print')).includes('BON DE SORTIE DE CAISSE'), 'a withdrawal slip is printed');
    await caisse.getByRole('tab', { name: 'Apport' }).click();
    await caisse.locator('.sheet .chip', { hasText: 'Appoint de monnaie' }).click();
    await caisse.fill('input[placeholder="0 F"]', '1000');
    await caisse.getByRole('button', { name: /Enregistrer l’apport/ }).click();
    await waitFor(async () => (await srv()).moves.some(m => m.kind === 'in' && m.amount === 1000), 5000, 'deposit saved');
    await caisse.waitForSelector('.cash-move.in', { timeout: 3000 });
    if (process.env.SHOTS) await caisse.screenshot({ path: process.env.SHOTS + '/caisse-moves.png' });
    check(await caisse.locator('.cash-move', { hasText: 'Tomates, piment' }).isVisible(), 'the moves of the till are listed');
    await caisse.keyboard.press('Escape');

    // close with an exact count
    const expected = 20000 + total1 - 5000 + 1000;
    check((await caisse.textContent('.cash-kpis')).includes(fmt(expected) + ' F'), `the till expects ${fmt(expected)} F in the drawer`);
    await caisse.getByRole('button', { name: /Clôturer la caisse/ }).click();
    const denoms = [10000, 5000, 2000, 1000, 500, 500, 250, 200, 100, 50, 25];
    let left = expected; const inputs = caisse.locator('input[inputmode="numeric"]');
    for (let i = 0; i < denoms.length; i++) { const n = Math.floor(left / denoms[i]); left -= n * denoms[i]; await inputs.nth(i).fill(String(n)); }
    await caisse.waitForSelector('text=La caisse est juste.', { timeout: 3000 });
    if (process.env.SHOTS) await caisse.screenshot({ path: process.env.SHOTS + '/caisse-close.png' });
    await caisse.getByRole('button', { name: /Clôturer et imprimer le rapport/ }).click();
    const z = await waitFor(async () => { const x = (await srv()).shift; return x && x.closed && x; }, 5000, 'till closed');
    check(z.expected === expected && z.counted === expected && z.gap === 0, 'the till closes with gap 0');
    check(z.movesOut === 5000 && z.movesIn === 1000 && z.cashSales === total1, 'the closing keeps cash sales, deposits and withdrawals apart');
    const zp = await waitFor(async () => { const t = await caisse.textContent('#av-print'); return t.includes('CLÔTURE') && t; }, 3000, 'Z printed');
    check(zp.includes('Retraits') && zp.includes('Apports') && zp.includes('Tomates, piment'), 'the Z report lists the withdrawals and deposits');
    await caisse.waitForSelector('text=Caisse clôturée', { timeout: 3000 });
    check(await caisse.isVisible('text=Caisse fermée'), 'the header says the till is closed');
    check(caisse.errors.length === 0, 'no console errors on the cashier (' + caisse.errors.slice(0, 3).join(' | ') + ')');
    check(caisse.external.length === 0, 'the cashier loads nothing from outside the server');
  }

  // ---------------- Task 10: manager back-office ----------------
  if (want('manager')) {
    console.log('Manager');
    const tab = globalThis.tab, other = globalThis.other, total1 = globalThis.total1;
    const srv = async () => (await kitchenApi.state()).data;
    const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const mgr = await screen(browser, '/manager', { width: 1440, height: 900 });
    globalThis.mgr = mgr;
    await mgr.fill('#av-login-user', 'selom.a'); await mgr.fill('#av-login-pass', 'demo1234'); await mgr.click('#av-login-go');
    await mgr.waitForSelector('text=Chiffre d’affaires', { timeout: 15000 });
    await mgr.waitForSelector('text=Sélom Adjo', { timeout: 5000 }).catch(() => {}); // rendered by the screen, not in the raw template
    mgr.errors.length = 0;
    if (process.env.SHOTS) await mgr.screenshot({ path: process.env.SHOTS + '/manager-dash.png' });
    check(await mgr.isVisible('text=Sélom Adjo'), 'the back-office shows the signed-in manager');
    check((await mgr.textContent('main')).includes(fmt(total1) + ' F'), `the dashboard shows the till’s real sales (${fmt(total1)} F, the cancelled ticket left out)`);

    // menu: a new category and an item with a size that sets the price
    await mgr.getByRole('button', { name: /Carte & prix/ }).click();
    await mgr.getByRole('button', { name: /Nouvelle catégorie/ }).click();
    await mgr.fill('input[placeholder="ex. Brochettes"]', 'Desserts maison');
    await mgr.getByRole('button', { name: 'Créer la catégorie' }).click();
    await mgr.getByRole('button', { name: /Nouveau plat ou boisson/ }).click();
    await mgr.fill('input[placeholder="ex. Poulet DG"]', 'Gâteau coco');
    await mgr.getByRole('button', { name: /Ajouter un groupe d’options/ }).click();
    await mgr.fill('input[placeholder="Nom du groupe, ex. Taille"]', 'Taille');
    await mgr.getByRole('button', { name: 'Fixe le prix' }).click();
    await mgr.locator('input[placeholder="Choix"]').nth(0).fill('Part');
    await mgr.locator('input[placeholder="Choix"]').nth(1).fill('Entier');
    await mgr.locator('input[placeholder="Prix"]').nth(0).fill('1500');
    await mgr.locator('input[placeholder="Prix"]').nth(1).fill('9000');
    await mgr.getByRole('button', { name: 'Ajouter à la carte' }).click();
    const it = await waitFor(async () => (await srv()).carte.items.find(i => i.name === 'Gâteau coco'), 5000, 'item saved');
    const cat = (await srv()).carte.cats.find(c => c.name === 'Desserts maison');
    check(cat && cat.dest === 'cuisine' && it.cat === cat.id, 'the category and the item are saved on the server');
    check(it.price === 1500 && JSON.stringify(it.groups[0].choices) === JSON.stringify([['Part', 1500], ['Entier', 9000]]) && it.groups[0].variant, 'the size sets the price: Part 1 500 F, Entier 9 000 F');
    await waitFor(() => tab.evaluate(() => window.AV.items.some(i => i.name === 'Gâteau coco') && window.AV.cats.some(c => c.name === 'Desserts maison')), 3000, 'tablet menu');
    check(true, 'the tablet has the new category and item without reloading');

    // staff: a new waiter signs in on a tablet, then is suspended [RF 4]
    await mgr.getByRole('button', { name: 'Équipe', exact: true }).click();
    await mgr.getByRole('tab', { name: /Équipe & comptes/ }).click();
    await mgr.getByRole('button', { name: /Nouveau membre/ }).click();
    await mgr.fill('input[placeholder="ex. Ablavi Mensah"]', 'Ablavi Kodjo');
    await mgr.getByRole('button', { name: 'Créer le compte' }).click();
    await mgr.waitForSelector('text=Mot de passe provisoire', { timeout: 5000 });
    const pw = (await mgr.locator('text=Mot de passe provisoire').locator('xpath=following-sibling::span').textContent()).trim();
    const ab = await waitFor(async () => (await srv()).staff.find(m => m.user === 'ablavi.k'), 5000, 'account created');
    check(ab && ab.access.includes('tablette') && !('pw' in ab), 'the account is created with tablet access, password not exposed');
    await mgr.getByRole('button', { name: 'Terminé' }).click();
    const abTab = await tabletLogin(browser, 'ablavi.k', pw);
    globalThis.abTab = abTab;
    check(await abTab.isVisible('text=Verrouiller'), 'the new waiter signs in on a tablet with the temporary password');
    await mgr.getByRole('button', { name: /Ablavi Kodjo/ }).click();
    await mgr.getByRole('button', { name: 'Suspendre le compte' }).click();
    await waitFor(async () => (await srv()).staff.find(m => m.user === 'ablavi.k').status === 'suspended', 5000, 'suspended');
    const after = await abTab.request.get(BASE + '/api/state');
    check(after.status() === 401, '[RF 4] the suspended waiter’s next action is refused');
    const relog = await abTab.request.post(BASE + '/api/auth/login', { data: { user: 'ablavi.k', password: pw } });
    check(relog.status() !== 200, '[RF 4] the suspended waiter cannot sign in again');

    // floor: a new table appears on the tablets
    await mgr.getByRole('button', { name: 'Salle', exact: true }).click();
    await mgr.getByRole('button', { name: /Nouvelle table/ }).click();
    await mgr.fill('input[placeholder="ex. T11"]', 'T11');
    await mgr.getByRole('button', { name: 'Terrasse', exact: true }).click();
    await mgr.fill('input[placeholder="Places"]', '6');
    await mgr.getByRole('button', { name: 'Ajouter la table' }).click();
    const t11 = await waitFor(async () => (await srv()).floor.tables.find(t => t.id === 'T11'), 5000, 'T11 saved');
    check(t11.zone === 'terrasse' && t11.seats === 6, 'table T11 is saved in Terrasse with 6 seats');
    await waitFor(() => tab.evaluate(() => window.AV.tables.some(t => t.id === 'T11')), 3000, 'tablet floor');
    await tab.getByText('Terrasse', { exact: true }).first().click();
    await tab.waitForSelector('text=T11', { timeout: 3000 });
    const box = await tab.getByText('T11', { exact: true }).first().boundingBox();
    if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/tablet-t11.png' });
    check(!!box, 'T11 shows on the tablet’s floor plan');
    await tab.getByText('Esplanade', { exact: true }).first().click();

    // live order: the manager moves it and hands it to another waiter; both tablets are told
    await tab.getByText('E4', { exact: true }).first().click();
    await addItem(tab, 'Sucreries & eaux', 'Coca-Cola', ['Petit 33 cl']);
    await tab.getByRole('button', { name: /Envoyer/ }).click();
    await waitFor(async () => ((await srv()).orders.E4 || { lines: [] }).lines.some(l => l.status === 'sent'), 5000, 'E4 sent');
    await mgr.getByRole('button', { name: /Commandes en cours/ }).click();
    await mgr.getByRole('button', { name: /^E4/ }).first().click();
    await mgr.getByRole('button', { name: /Changer de table/ }).click();
    await mgr.getByRole('button', { name: /^E5 ·/ }).click();
    const e5 = await waitFor(async () => { const d = await srv(); return !d.orders.E4 && d.orders.E5; }, 5000, 'moved');
    check(e5.w === 'kossi' && e5.lines.some(l => l.id === 'coca'), 'the order moves from E4 to E5');
    await tab.waitForSelector('text=déplacée en E5', { timeout: 4000 });
    check(true, 'Kossi’s tablet is told the table moved');
    await mgr.getByRole('button', { name: /Changer de serveur/ }).click();
    await mgr.getByRole('button', { name: /^Afi D\./ }).click();
    await waitFor(async () => (await srv()).orders.E5.w === 'afi', 5000, 'reassigned');
    await other.waitForSelector('text=vous est confiée', { timeout: 4000 });
    check(true, 'the order is handed to Afi and her tablet is told');

    // a discount shows on the back-office and on the waiter's bill, not only at the cashier
    const e5o = (await srv()).orders.E5, e5sub = e5o.lines.filter(l => l.status !== 'draft' && l.status !== 'cancelled').reduce((a, l) => a + l.qty * l.unit, 0);
    const e5disc = Math.round(e5sub / 10), e5tot = e5sub - e5disc;
    await mgr.evaluate(d => window.AVBus.update(sh => { sh.orders.E5.discount = { label: '10 %', amount: d, reason: 'Fidélité', by: 'x' }; }), e5disc);
    await waitFor(async () => !!(await srv()).orders.E5.discount, 5000, 'discount saved');
    await mgr.getByRole('button', { name: /^E5/ }).first().click();
    check((await mgr.textContent('main')).includes(fmt(e5tot) + ' F'), `the back-office shows E5 at ${fmt(e5tot)} F after the discount`);
    await waitFor(() => other.evaluate(() => !!(window.AVBus.read().orders.E5 || {}).discount), 3000, 'tablet has discount');
    await other.getByText('E5', { exact: true }).first().click();
    await other.waitForSelector('text=Table E5', { timeout: 5000 });
    await other.getByRole('button', { name: /Addition/ }).first().click();
    await other.waitForSelector('text=Addition · Table E5', { timeout: 3000 });
    check((await other.textContent('body')).includes(fmt(e5tot) + ' F'), `the waiter’s bill shows ${fmt(e5tot)} F after the discount`);
    await other.keyboard.press('Escape');

    // establishment details used on receipts
    await mgr.getByRole('button', { name: /Établissement/ }).click();
    await mgr.fill('input[placeholder="Message en bas du ticket"]', 'Merci et à bientôt !');
    await mgr.fill('input[placeholder="NIF"]', '1000123456');
    await mgr.getByRole('button', { name: 'Enregistrer' }).click();
    await waitFor(async () => (await srv()).settings.footer === 'Merci et à bientôt !', 5000, 'settings saved');
    check((await srv()).settings.nif === '1000123456' && (await srv()).settings.name === 'Au Village', 'the receipt details are saved');
    check(mgr.errors.length === 0, 'no console errors on the back-office (' + mgr.errors.slice(0, 3).join(' | ') + ')');
    check(mgr.external.length === 0, 'the back-office loads nothing from outside the server');
  }
} catch (e) {
  check(false, 'FAILED: ' + e.message);
  for (const [n, pg] of Object.entries({ tab: globalThis.tab, other: globalThis.other, kds: globalThis.kds, bar: globalThis.bar, caisse: globalThis.caisse, mgr: globalThis.mgr, abTab: globalThis.abTab })) if (pg) { await pg.screenshot({ path: '/tmp/claude-0/-home-user/37c0440c-d7b3-5236-a90e-c014b635a8f8/scratchpad/fail-' + n + '.png' }); console.log(n, 'errors', pg.errors.slice(0, 5)); }
  console.log('E1 on server:', String(JSON.stringify(await e1())).slice(0, 800));
  process.exitCode = 1;
} finally {
  await browser.close();
  await stopServer();
}
finish();
