// The till as manager of live orders: cancellation requests, changes, a whole order cancelled, and what the
// kitchen and the waiter's tablet are told. E2E_SHOTS=<folder> also saves pictures of the screens.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, apiAs, waitFor, tabletLogin, BASE } from './lib.mjs';

resetDb();
cli('seed-demo.ts');
await startServer();
const browser = await chromium.launch();
const shot = async (page, name) => { if (process.env.E2E_SHOTS) await page.screenshot({ path: process.env.E2E_SHOTS + '/' + name + '.png' }); };

try {
  const w = await apiAs(browser, 'kossi.a'), cook = await apiAs(browser, 'ama.k');
  let n = 0;
  const orders = async () => (await w.state()).data.orders;
  const put = async (api, tid, fn) => {
    const s = await api.state(), k = 'order:' + tid, o = fn(s.data.orders[tid]);
    const r = await api.ctx.request.post(BASE + '/api/changes', { data: { id: 'e2e-' + (++n), base: { [k]: s.revs[k] ?? null }, set: { [k]: o }, del: [], events: [] } });
    if (!r.ok()) throw new Error(tid + ' ' + r.status() + ' ' + await r.text());
  };
  const now = Date.now();
  const poulet = (uid, o = {}) => ({ uid, id: 'poulet', name: 'Poulet braisé', qty: 1, status: 'sent', detail: 'Entier · Attiéké', variant: 'Entier', unit: 7500, note: '', dest: 'cuisine', round: 'r1', sentAt: now, ...o });
  const pils = (uid, o = {}) => ({ uid, id: 'pils', name: 'Pils', qty: 2, status: 'sent', detail: 'Grand 65 cl', variant: 'Grand 65 cl', unit: 1000, note: '', dest: 'bar', round: 'r1', sentAt: now, ...o });
  const order = lines => ({ w: 'kossi', g: 2, at: now, ready: false, bill: null, lines });
  await put(w, 'E1', () => order([poulet('a'), pils('b')]));
  await put(w, 'E2', () => order([poulet('c')]));
  await put(cook, 'E2', o => ({ ...o, lines: o.lines.map(l => ({ ...l, status: 'prep', acceptedAt: Date.now() })) }));

  const [tab, kds, till] = await Promise.all([tabletLogin(browser, 'kossi.a'), screen(browser, '/cuisine'), screen(browser, '/caisse', { width: 1366, height: 768 })]);
  for (const p of [tab, kds, till]) p.setDefaultTimeout(8000);
  await signIn(kds, 'ama.k', 'demo1234');
  await signIn(till, 'akossiwa.m', 'demo1234');
  await Promise.all([kds.waitForSelector('text=Nouveaux'), till.getByRole('tab', { name: /Commandes/ }).waitFor()]);
  await sleep(800);
  for (const p of [kds, till]) p.errors.length = 0;

  console.log('A request');
  await put(w, 'E1', o => ({ ...o, lines: o.lines.map(l => (l.uid === 'a' ? { ...l, prev: l.status, status: 'cancelReq', reason: 'Erreur de saisie', reqAt: Date.now() } : l)) }));
  await till.getByText(/Annulation demandée · 1 × Poulet braisé/).waitFor({ timeout: 3000 });
  check(true, 'the till is told while it shows the bar');
  check(await till.getByRole('tab', { name: /Commandes/ }).locator('.n.hot').innerText() === '1', 'the badge counts one request');
  await shot(till, '1-till-bar');
  await till.getByRole('tab', { name: /Commandes/ }).click();
  await till.getByText('Annulation à valider').click();
  await shot(till, '2-till-request');
  const box = sel => till.locator(sel).first().boundingBox();
  const list = await box('.ord-list'), detail = await box('.ord-detail');
  check(list.width >= 300 && detail.x + detail.width > 1366 - 40, 'the list and the detail share the whole width');
  await till.getByRole('button', { name: 'Accepter l’annulation' }).click();
  await waitFor(async () => (await orders()).E1.lines[0].status === 'cancelled', 5000, 'accepted');
  await tab.getByText(/Annulation acceptée par la caisse · 1 × Poulet braisé/).waitFor({ timeout: 3000 });
  check(true, 'the waiter reads that the till accepted');

  console.log('Changes');
  await till.getByRole('button', { name: 'Ajouter un Pils' }).click();
  await waitFor(async () => (await orders()).E1.lines.find(l => l.uid === 'b').qty === 3, 5000, 'plus');
  await till.getByRole('button', { name: 'Retirer un Pils' }).click();
  await till.getByRole('button', { name: 'Erreur de saisie' }).click();
  await till.getByRole('button', { name: 'Retirer', exact: true }).click();
  await waitFor(async () => { const l = (await orders()).E1.lines; return l.find(x => x.uid === 'b').qty === 2 && l.some(x => x.id === 'pils' && x.status === 'cancelled'); }, 5000, 'minus');
  await till.getByRole('button', { name: 'Ajouter un article' }).click();
  await till.getByPlaceholder('Chercher un plat ou une boisson').fill('Frites');
  await till.locator('.ord-res').first().click();
  await waitFor(async () => (await orders()).E1.lines.some(l => l.id === 'frites' && l.status === 'sent'), 5000, 'add');
  check(true, 'the till raises and lowers a quantity, and adds a dish');
  await till.getByRole('button', { name: 'Changer de table' }).click();
  await till.locator('.ord-panel .chip', { hasText: /^E4 / }).click();
  await waitFor(async () => { const o = await orders(); return !o.E1 && o.E4?.lines.length === 4; }, 5000, 'move');
  check(true, 'the till moves the table');

  console.log('A whole order cancelled');
  await till.locator('.ord-row', { hasText: 'E2' }).click();
  await till.getByRole('button', { name: 'Annuler toute la commande' }).click();
  await till.getByRole('dialog').getByRole('button', { name: 'Le client a changé d’avis' }).click();
  await shot(till, '3-till-void');
  await till.getByRole('button', { name: 'Confirmer l’annulation' }).click();
  await waitFor(async () => !(await orders()).E2, 5000, 'void');
  check(true, 'the table is free');
  await kds.getByText('Table E2 annulée par la caisse · ne pas préparer').waitFor({ timeout: 3000 });
  await shot(kds, '4-kitchen-void');
  await kds.getByRole('button', { name: /Vu/ }).click();
  check(await kds.locator('.kds-void').count() === 0, 'the kitchen is told to stop, and closes the message');
  await tab.locator('.tab-alarm', { hasText: 'Table E2 annulée par la caisse' }).waitFor({ timeout: 3000 });
  await shot(tab, '5-tablet-void');
  check(true, 'the waiter’s tablet says who cancelled the table');
  check((await w.state()).data.log.some(e => /^Commande annulée · Table E2 · .*Le client a changé d’avis/.test(e.text) && e.who), 'the journal keeps the name and the reason');

  console.log('The phone order screen, which shares the till’s page');
  await till.getByRole('tab', { name: /Bar/ }).click();
  await till.getByRole('button', { name: 'Commande tél.' }).click();
  await till.getByText('À emporter', { exact: false }).last().click();
  await till.getByRole('dialog').locator('input').first().fill('Afi');
  await till.getByRole('dialog').locator('.sheet-foot button').last().click();
  await till.locator('.ord-ticket').waitFor();
  const cats = await box('.ord-cats'), ticket = await box('.ord-ticket');
  check(cats.width >= 200 && ticket.width >= 340 && ticket.x + ticket.width > 1366 - 40, 'its three columns keep their size');
  await shot(till, '7-till-phone-order');
  await till.reload();
  await till.getByRole('tab', { name: /Commandes/ }).click();

  for (const [width, height] of [[1920, 1080], [1024, 768], [390, 844]]) {
    await till.setViewportSize({ width, height });
    await sleep(250);
    const over = await till.evaluate(() => {
      const kids = [...document.querySelector('.cash-head').children].map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
      return document.documentElement.scrollWidth > innerWidth + 1 || kids.some((a, i) => kids.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)) || kids.some(r => r.right > innerWidth + 1);
    });
    check(!over, 'the header fits at ' + width + ' px');
    await shot(till, '6-till-' + width);
  }
  check([till, kds, tab].every(p => !p.errors.length), 'no console errors (' + [till, kds, tab].flatMap(p => p.errors).slice(0, 3).join(' | ') + ')');
} finally {
  await browser.close();
  await stopServer();
}
finish();
