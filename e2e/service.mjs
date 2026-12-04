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
} catch (e) {
  console.log('FAILED:', e.message);
  for (const [n, pg] of Object.entries({ tab: globalThis.tab, other: globalThis.other, kds: globalThis.kds, bar: globalThis.bar })) if (pg) { await pg.screenshot({ path: '/tmp/claude-0/-home-user/37c0440c-d7b3-5236-a90e-c014b635a8f8/scratchpad/fail-' + n + '.png' }); console.log(n, 'errors', pg.errors.slice(0, 5)); }
  console.log('E1 on server:', String(JSON.stringify(await e1())).slice(0, 800));
  process.exitCode = 1;
} finally {
  await browser.close();
  await stopServer();
}
finish();
