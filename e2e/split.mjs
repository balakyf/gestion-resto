// Split, transfer and merge bills on the tablet, and hand tables over to a colleague.
import { chromium, resetDb, cli, startServer, stopServer, check, finish, sleep, apiAs, waitFor, tabletLogin } from './lib.mjs';

resetDb();
cli('seed-demo.ts');
await startServer();
const browser = await chromium.launch();
const api = await apiAs(browser, 'ama.k');
const orders = async () => (await api.state()).data.orders;
const shots = process.env.E2E_SHOTS;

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
  const tab = await tabletLogin(browser, 'kossi.a');
  const afi = await tabletLogin(browser, 'afi.d');
  await tab.getByText('E1', { exact: true }).first().click();
  await tab.getByRole('button', { name: '4', exact: true }).click();
  await addItem(tab, 'Grillades', 'Poulet braisé', ['Entier', 'Attiéké']);
  await addItem(tab, 'Bières', 'Pils', ['Grand 65 cl'], 2);
  await tab.getByRole('button', { name: /Envoyer/ }).click();
  await waitFor(async () => (await orders()).E1?.lines.every(l => l.status === 'sent'), 5000, 'E1 sent');

  console.log('Split by items');
  await tab.getByText('E1', { exact: true }).first().click();
  await tab.getByRole('button', { name: 'Séparer' }).click();
  await tab.locator('.split-tap', { hasText: 'Pils' }).click(); // all 3
  await tab.locator('.split-line', { hasText: 'Pils' }).getByRole('button', { name: 'remove' }).click(); // back to 2
  if (shots) await tab.screenshot({ path: shots + '/split-items.png' });
  await tab.getByRole('button', { name: /Créer l’addition E1-B/ }).click();
  const o = await waitFor(async () => { const x = await orders(); return x['E1-B'] && x; }, 5000, 'E1-B');
  check(o['E1-B'].lines.length === 1 && o['E1-B'].lines[0].qty === 2 && o['E1-B'].lines[0].uid.includes('~'), 'E1-B holds 2 Pils, a part of the Pils line');
  check(o.E1.lines.find(l => l.id === 'pils').qty === 1, 'E1 keeps 1 Pils');
  check(o['E1-B'].w === o.E1.w, 'the new bill stays with the waiter');

  console.log('Equal parts');
  await tab.getByRole('button', { name: 'Séparer' }).click();
  await tab.getByRole('tab', { name: 'Parts égales' }).click();
  if (shots) await tab.screenshot({ path: shots + '/split-equal.png' });
  await tab.getByRole('button', { name: 'Afficher sur la tablette' }).click();
  await tab.waitForSelector('text=Partagé en 2 parts égales');
  check(true, 'the bill shown to the customer lists each part');
  if (shots) await tab.screenshot({ path: shots + '/bill-parts.png' });
  await tab.getByRole('button', { name: 'Commande' }).click();

  console.log('Transfer and merge');
  await tab.getByRole('button', { name: 'Séparer' }).click();
  await tab.getByRole('tab', { name: 'Toute la table' }).click();
  await tab.locator('.sheet').getByRole('button', { name: /^E2/ }).first().click();
  if (shots) await tab.screenshot({ path: shots + '/split-table.png' });
  await tab.getByRole('button', { name: 'Transférer', exact: true }).click();
  let x = await waitFor(async () => { const y = await orders(); return y.E2 && !y.E1 && y; }, 5000, 'E1 moved to E2');
  check(x.E2.g === 4 && x.E2.movedFrom === 'E1', 'E1 moved to E2 with its guests');
  await tab.getByRole('button', { name: 'Séparer' }).click();
  await tab.getByRole('tab', { name: 'Toute la table' }).click();
  // E1-B is a split bill, not a table: moving everything onto it goes through items
  await tab.getByRole('tab', { name: 'Par articles' }).click();
  await tab.getByRole('button', { name: 'Tout prendre' }).click();
  await tab.locator('.sheet').getByRole('button', { name: /^E1-B/ }).first().click();
  await tab.getByRole('button', { name: /Déplacer vers E1-B/ }).click();
  x = await waitFor(async () => { const y = await orders(); return !y.E2 && y; }, 5000, 'E2 merged into E1-B');
  check(x['E1-B'].lines.reduce((a, l) => a + l.qty, 0) === 4, 'everything is now on E1-B');
  await tab.waitForSelector('text=Table E1-B');

  console.log('Hand over');
  await tab.getByRole('button', { name: 'Plan' }).click();
  await tab.getByRole('button', { name: 'Passer mes tables' }).click();
  await tab.getByRole('button', { name: /Afi/ }).first().click();
  if (shots) await tab.screenshot({ path: shots + '/handover.png' });
  await tab.getByRole('button', { name: /Confier à/ }).click();
  x = await waitFor(async () => { const y = await orders(); return y['E1-B']?.w === 'afi' && y; }, 5000, 'handed over');
  check(true, 'E1-B now belongs to Afi');
  await afi.waitForSelector('text=vous est confiée par Kossi', { timeout: 5000 }).then(() => check(true, 'Afi is told who handed the table over'), () => check(false, 'Afi is told who handed the table over'));
  check(!tab.errors.length && !afi.errors.length, 'no console errors ' + tab.errors.concat(afi.errors).join(' | '));
} catch (e) {
  console.error(e); check(false, 'run: ' + e.message);
} finally {
  await browser.close();
  await stopServer();
}
finish();
