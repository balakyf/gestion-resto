// Team, suppliers and customers: planning, clock-in at the till with a PIN, payroll, a purchase order received
// with crates on deposit, a customer and a message. SHOTS=<folder> saves screenshots.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, apiAs, waitFor, BASE } from './lib.mjs';

let browser = null;
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' }); };
const visible = (page, sel, ms = 6000) => page.waitForSelector(sel, { timeout: ms }).then(() => true, () => false);

try {
  resetDb();
  cli('seed-demo.ts');
  await startServer();
  browser = await chromium.launch();
  const mgrApi = await apiAs(browser, 'selom.a');
  const get = async url => (await mgrApi.ctx.request.get(BASE + url)).json();

  console.log('Planning');
  const mgr = await screen(browser, '/manager?page=staff&tab=plan');
  await signIn(mgr, 'selom.a', 'demo1234');
  check(await visible(mgr, '.pl-row >> text=Kossi Amegah', 15000), 'the planning lists the team');
  mgr.errors.length = 0; // the page asks for its data once before signing in
  const cell = mgr.locator('.pl-row:has-text("Kossi Amegah") .pl-cell.today');
  // waits for what the server keeps, not for a fixed time
  const planned = async code => { for (let i = 0; i < 50; i++) { const w = await get('/api/team/plan'); if (w.plan.kossi && w.plan.kossi.some(c => c === code)) return true; await sleep(100); } return false; };
  await cell.click();
  check(await planned('M'), 'a tap plans a shift and the server keeps it');
  await cell.click(); await cell.click();
  check(await planned('S'), 'tapping again moves through the shifts, rapid taps saved in order');
  await sleep(300);
  check((await get('/api/team/plan')).plan.kossi.some(c => c === 'S') && (await cell.textContent()).includes('Soir'), 'the cell and the server agree after rapid taps');
  await shot(mgr, 'planning');

  console.log('Clock-in at the till');
  const cash = await screen(browser, '/caisse');
  await signIn(cash, 'akossiwa.m', 'demo1234');
  await cash.waitForSelector('text=Pointage', { timeout: 15000 });
  cash.errors.length = 0;
  await cash.click('button:has-text("Pointage")');
  await cash.click('.ck-person:has(b:text-is("Kossi A."))');
  for (const k of '0000') await cash.click(`.ck-pad button[aria-label="${k}"]`);
  check(await visible(cash, 'text=Code PIN incorrect'), 'a wrong PIN is refused');
  cash.errors = cash.errors.filter(e => !/status of 400/.test(e)); // that refusal
  for (const k of '1234') await cash.click(`.ck-pad button[aria-label="${k}"]`);
  check(await visible(cash, '#av-toast >> text=Bonjour Kossi'), 'the right PIN clocks in');
  check(await visible(cash, '.ck-person.in:has(b:text-is("Kossi A."))'), 'the board shows Kossi in service');
  await shot(cash, 'clock-in');
  await mgr.goto(BASE + '/manager?page=staff&tab=clock');
  check(await visible(mgr, '.stk-row.ck:has-text("Kossi Amegah") >> text=en service'), 'the back-office sees the arrival');
  await shot(mgr, 'clock');

  console.log('Payroll and performance');
  await mgr.goto(BASE + '/manager?page=staff&tab=pay');
  check(await visible(mgr, '.stk-row.pay:has-text("Kossi Amegah")'), 'the payroll lists salaried staff');
  await shot(mgr, 'pay');
  await mgr.goto(BASE + '/manager?page=staff&tab=perf');
  check(await visible(mgr, 'text=Prêt → servi'), 'the performance page opens');

  console.log('Suppliers');
  await mgr.goto(BASE + '/manager?page=stock');
  await mgr.waitForSelector('text=Valeur du stock', { timeout: 15000 });
  await mgr.click('.stk-tabs button:has-text("Fournisseurs")');
  await mgr.click('text=Ajouter un fournisseur');
  await mgr.fill('input[placeholder="ex. Brasserie BB Lomé"]', 'Brasserie BB Lomé');
  await mgr.click('.chip:has-text("15 jours")');
  await mgr.click('.sheet-foot >> text=Enregistrer');
  check(await visible(mgr, '.sup-card:has-text("Brasserie BB Lomé")'), 'a supplier is created');
  const sup = (await get('/api/suppliers')).suppliers[0];
  const stock = await get('/api/stock');
  const pils = stock.arts.find(a => a.id === 'pils65');
  // a deposit of 3 000 F per crate on the Pils
  const r = await mgrApi.ctx.request.post(BASE + '/api/stock/articles', { data: { ...pils, dep: { n: 3000 } } });
  check(r.ok(), 'the Pils gets a deposit per crate');
  await mgr.click('.stk-tabs button:has-text("Achats")');
  await mgr.click('text=Nouveau bon de commande');
  await mgr.selectOption('.sheet select', 'pils65');
  await mgr.locator('.stk-row.pol input').first().fill('5');
  await mgr.click('.sheet-foot >> text=Enregistrer le bon');
  check(await visible(mgr, '.stk-row.po >> text=BC-0001'), 'the purchase order is listed');
  await shot(mgr, 'purchases');
  await mgr.click('.stk-row.po >> text=Réceptionner');
  await mgr.locator('.stk-row.rcv input').nth(2).fill('2');
  await mgr.click('.sheet-foot >> text=Enregistrer la réception');
  check(await visible(mgr, '.stk-row.po:has-text("BC-0001") >> text=Reçu · à payer'), 'the reception is recorded');
  const after = (await get('/api/stock')).arts.find(a => a.id === 'pils65');
  check(Math.abs(after.qty.mag - pils.qty.mag - 5 * (pils.buy?.n || 1)) < 1e-6, 'the crates entered the store');
  const s2 = (await get('/api/suppliers')).suppliers.find(x => x.id === sup.id);
  check(s2.crates === 3 && s2.balance > 0, 'three crates kept on deposit and the balance is owed');
  await mgr.click('.stk-tabs button:has-text("Fournisseurs")');
  await mgr.click('.sup-card:has-text("Brasserie BB Lomé")');
  check(await visible(mgr, '.stk-row.led >> text=Réception · BC-0001'), 'the supplier account shows the reception');
  await shot(mgr, 'supplier');
  await mgr.keyboard.press('Escape');
  await mgr.click('.stk-tabs button:has-text("Consignes")');
  check(await visible(mgr, '.stk-row.dep:has-text("Brasserie BB Lomé")'), 'the deposits page lists the crates to return');
  await shot(mgr, 'deposits');

  console.log('Customers');
  await mgr.goto(BASE + '/manager?page=clients');
  await mgr.click('text=Ajouter un client');
  await mgr.fill('input[placeholder^="M. Lawson"]', 'M. Lawson');
  await mgr.fill('input[placeholder="90 12 34 56"]', '91 45 78 02');
  await mgr.click('text=Accepte de recevoir nos messages');
  await mgr.click('.sheet-foot >> text=Enregistrer');
  check(await visible(mgr, '.stk-row.cl:has-text("M. Lawson")'), 'a customer is added');
  check(await visible(mgr, '.cl-preview >> text=Bonjour Lawson'), 'the preview names the customer');
  await mgr.click('text=Envoyer à 1 client');
  check(await visible(mgr, 'a[href^="https://wa.me/22891457802"]'), 'a WhatsApp link opens the message for the customer');
  await shot(mgr, 'clients');

  for (const p of [mgr, cash]) check(!p.errors.length, 'no console errors' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  for (const p of [mgr, cash]) check(!p.external.length, 'nothing loaded from outside' + (p.external.length ? ': ' + p.external.join(' ') : ''));
} catch (e) {
  console.error(e);
  check(false, 'run without error');
} finally {
  await browser?.close();
  await stopServer();
}
finish();
