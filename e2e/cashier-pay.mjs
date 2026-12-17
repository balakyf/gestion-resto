// Cashier: mobile money and card with a reference, a bill on a client's tab (client created at the till),
// the tab settled in part, and a closing that keeps the drawer apart from what is not cash. SHOTS=<folder> saves screenshots.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, apiAs, waitFor, BASE } from './lib.mjs';

let browser = null;
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' }); };
let n = 0;

try {
  resetDb();
  cli('seed-demo.ts');
  await startServer();
  browser = await chromium.launch();
  const mgr = await apiAs(browser, 'selom.a');
  const post = async body => { const r = await mgr.ctx.request.post(BASE + '/api/changes', { data: { id: 'e2e-' + (++n) + '-' + Date.now(), events: [], del: [], ...body } }); return { status: r.status(), data: await r.json() }; };
  const s0 = await mgr.state();
  const item = s0.data.carte.items.find(i => !(i.groups || []).some(g => g.req));
  const cat = s0.data.carte.cats.find(c => c.id === item.cat);
  const order = tid => ({ w: 'kossi', g: 2, at: Date.now(), ready: false, bill: { mode: 'print', at: Date.now() },
    lines: [{ uid: tid + '-1', id: item.id, name: item.name, qty: 2, unit: item.price, status: 'sent', detail: '', note: '', dest: cat && cat.dest === 'bar' ? 'bar' : 'cuisine', round: 'r1', sentAt: Date.now() }] });
  for (const t of ['E1', 'E2', 'E3']) check((await post({ base: { ['order:' + t]: null }, set: { ['order:' + t]: order(t) } })).status === 200, 'bill ' + t + ' waiting at the till');
  const total = 2 * item.price;
  const fmt = x => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const text = async (page, sel) => (await page.textContent(sel)).replace(/\s/g, ' ');

  const caisse = await screen(browser, '/caisse');
  await signIn(caisse, 'akossiwa.m', 'demo1234');
  // the till opens on the bar: switch to « Encaisser »
  await caisse.getByRole('tab', { name: /^(point_of_sale)?Encaisser/ }).click({ timeout: 15000 });
  await caisse.waitForSelector('text=À encaisser', { timeout: 15000 });
  caisse.errors.length = 0; // the sign-in page's own 401
  await caisse.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed += 1; }; });
  await caisse.getByRole('button', { name: /Ouvrir la caisse/ }).first().click();
  await caisse.fill('input[placeholder="Fond de caisse"]', '10000');
  await caisse.getByRole('button', { name: /Ouvrir avec ce fond/ }).click();
  await waitFor(async () => { const x = (await mgr.state()).data.shift; return x && !x.closed; }, 5000, 'till open');

  console.log('Mobile money');
  await caisse.getByRole('button', { name: /Table E1/ }).first().click();
  await caisse.getByRole('tab', { name: /Mobile money/ }).click();
  check(await caisse.isVisible('text=Saisissez la référence'), 'mobile money waits for the transaction reference');
  await caisse.locator('.cash-pay .chip', { hasText: 'Moov Money' }).click();
  await caisse.fill('input[placeholder="Référence de la transaction"]', 'MP241204.1830.A1');
  await caisse.click('.cash-client');
  await caisse.getByRole('button', { name: /Nouveau client/ }).click();
  await caisse.fill('.sheet input >> nth=0', 'Société Agbo');
  await caisse.getByRole('button', { name: /Enregistrer|Ajouter/ }).last().click();
  await caisse.waitForSelector('.cash-client.on:has-text("Société Agbo")', { timeout: 3000 });
  await shot(caisse, 'pay-momo');
  await caisse.getByRole('button', { name: /^Encaisser .* mobile money/ }).click();
  const p1 = await waitFor(async () => (await mgr.state()).data.paid.find(p => p.src === 'E1'), 5000, 'E1 paid');
  check(p1.method === 'momo' && p1.ref === 'MP241204.1830.A1' && p1.op === 'Moov Money' && p1.change === 0, 'E1 is paid by mobile money with its operator and reference');
  const agbo = (await mgr.state()).data.clients.find(c => c.name === 'Société Agbo');
  check(agbo && p1.client === agbo.id, 'the ticket is for the client chosen at the till (created there), for the client’s visits and spending');
  await waitFor(() => caisse.evaluate(() => window.__printed === 1), 3000, 'printed');
  const t1 = await caisse.textContent('#av-print');
  check(t1.includes('Payé par mobile money · Moov Money') && t1.includes('MP241204.1830.A1') && !t1.includes('Espèces reçues'), 'the ticket says mobile money and its reference, not cash');
  await caisse.getByRole('button', { name: 'Terminé' }).click();

  console.log('Card');
  await caisse.getByRole('button', { name: /Table E2/ }).first().click();
  await caisse.getByRole('tab', { name: /Carte/ }).click();
  await caisse.getByRole('button', { name: /^Encaisser .* carte/ }).click();
  const p2 = await waitFor(async () => (await mgr.state()).data.paid.find(p => p.src === 'E2'), 5000, 'E2 paid');
  check(p2.method === 'card', 'E2 is paid by card without a reference');
  await caisse.getByRole('button', { name: 'Terminé' }).click();

  console.log('Ardoise');
  await caisse.getByRole('button', { name: /Table E3/ }).first().click();
  await caisse.getByRole('button', { name: /Mettre sur l’ardoise/ }).click();
  await caisse.getByRole('button', { name: /Nouveau client/ }).click();
  await caisse.fill('.sheet input >> nth=0', 'M. Lawson');
  await shot(caisse, 'tab-new-client');
  await caisse.getByRole('button', { name: /Enregistrer|Ajouter/ }).last().click();
  const p3 = await waitFor(async () => (await mgr.state()).data.paid.find(p => p.src === 'E3'), 5000, 'E3 on tab');
  check(p3.method === 'tab' && p3.onTab && p3.onTab.name === 'M. Lawson' && p3.onTab.kind === 'client' && p3.recv === 0, 'E3 goes on the new client’s tab, nothing received');
  await waitFor(() => caisse.evaluate(() => window.__printed === 3), 3000, 'tab ticket printed');
  check((await caisse.textContent('#av-print')).includes('Sur l’ardoise de'), 'the ticket says it went on the tab');
  await caisse.getByRole('button', { name: 'Terminé' }).click();

  await caisse.getByRole('button', { name: /Ardoises/ }).first().click();
  await caisse.waitForSelector('.cash-tab-row:has-text("M. Lawson")', { timeout: 5000 });
  await waitFor(async () => !(await text(caisse, '.cash-tab-row:has-text("M. Lawson")')).includes('…'), 5000, 'balances loaded');
  check((await text(caisse, '.cash-tab-row:has-text("M. Lawson")')).includes(fmt(total)), 'the tabs list shows M. Lawson owing ' + fmt(total) + ' F');
  await shot(caisse, 'tabs-list');
  await caisse.click('.cash-tab-row:has-text("M. Lawson")');
  await caisse.waitForSelector('.cash-tab-entry', { timeout: 5000 });
  const part = Math.floor(total / 2);
  await caisse.fill('.cash-tab-pay input[placeholder="0 F"]', String(part));
  await caisse.getByRole('button', { name: /^Encaisser / }).last().click();
  const tp = await waitFor(async () => (await mgr.state()).data.tabpays[0], 5000, 'tab settled');
  check(tp.amount === part && tp.method === 'cash' && tp.name === 'M. Lawson', 'M. Lawson settles ' + fmt(part) + ' F in cash at the till');
  await waitFor(() => caisse.evaluate(() => window.__printed === 4), 3000, 'settlement printed');
  check((await caisse.textContent('#av-print')).includes('RÈGLEMENT D’ARDOISE'), 'a settlement receipt is printed with what is left to pay');
  await caisse.waitForSelector(`.cash-tab-bal:has-text("${fmt(total - part)}")`, { timeout: 5000 });
  await shot(caisse, 'tab-detail');
  check(true, 'the tab shows ' + fmt(total - part) + ' F left');
  await caisse.keyboard.press('Escape');

  console.log('Closing');
  const expected = 10000 + part;
  check((await text(caisse, '.cash-kpis')).includes(fmt(expected) + ' F'), 'the drawer expects the float plus the cash settlement only (' + fmt(expected) + ' F)');
  await caisse.getByRole('button', { name: /Clôturer la caisse/ }).click();
  check(await caisse.isVisible('text=Hors tiroir'), 'the closing shows mobile money, card and tab sales apart');
  await shot(caisse, 'close');
  const denoms = [10000, 5000, 2000, 1000, 500, 500, 250, 200, 100, 50, 25];
  let left = expected; const inputs = caisse.locator('.cash-denom input');
  for (let i = 0; i < denoms.length; i++) { const k = Math.floor(left / denoms[i]); left -= k * denoms[i]; await inputs.nth(i).fill(String(k)); }
  await caisse.getByRole('button', { name: /Clôturer et imprimer le rapport/ }).click();
  const z = await waitFor(async () => { const x = (await mgr.state()).data.shift; return x && x.closed && x; }, 5000, 'till closed');
  check(z.expected === expected && z.gap === 0 && z.tabCash === part, 'the till closes with gap 0');
  const zp = await waitFor(async () => { const t = await caisse.textContent('#av-print'); return t.includes('CLÔTURE') && t; }, 3000, 'Z printed');
  check(zp.includes('Ventes mobile money') && zp.includes('Ventes carte') && zp.includes('Ventes sur ardoise') && zp.includes('Ardoises réglées'), 'the Z report lists sales by payment method and tabs settled');
  check(caisse.errors.length === 0, 'no console errors on the cashier (' + caisse.errors.slice(0, 3).join(' | ') + ')');
} catch (e) {
  check(false, 'FAILED: ' + (e && e.message ? e.message.split('\n').slice(0, 3).join(' ') : e));
} finally {
  if (browser) await browser.close();
  await stopServer();
  finish();
}
