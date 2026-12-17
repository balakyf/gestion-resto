// Delivery taken by phone in the kitchen (« Commande tél. »), and the waiter's profile (history and hours).
// The waiter screen has no delivery or reservation buttons any more.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, apiAs, waitFor, tabletLogin } from './lib.mjs';

resetDb();
cli('seed-demo.ts');
await startServer();
const browser = await chromium.launch();
const api = await apiAs(browser, 'ama.k');
const data = async () => (await api.state()).data;
const shots = process.env.E2E_SHOTS;

try {
  const tab = await tabletLogin(browser, 'kossi.a');
  const other = await tabletLogin(browser, 'afi.d');

  console.log('Delivery');
  check(!(await tab.getByRole('button', { name: /Réservations/ }).count()), 'the waiter screen has no reservation button');
  const kds = await screen(browser, '/cuisine');
  await signIn(kds, 'ama.k', 'demo1234');
  await kds.getByRole('button', { name: /Commande tél/ }).first().click();
  await kds.locator('.sheet').getByRole('button', { name: /Livraison/ }).click();
  await kds.getByRole('button', { name: /Créer et prendre la commande/ }).click();
  await kds.waitForSelector('text=Indiquez le nom du client.');
  await kds.fill('input[placeholder="ex. M. Adjovi"]', 'M. Adjovi');
  await kds.fill('input[placeholder="90 00 00 00"]', '90 11 22 33');
  await kds.fill('input[placeholder^="ex. Bè Kpota"]', 'Bè Kpota');
  await kds.getByRole('button', { name: '1 500 F', exact: true }).click();
  if (shots) await kds.screenshot({ path: shots + '/delivery.png' });
  await kds.getByRole('button', { name: /Créer et prendre la commande/ }).click();
  const d = await waitFor(async () => (await data()).orders['L-001'], 5000, 'L-001');
  check(d.kind === 'deliv' && d.fee === 1500 && d.cust.addr === 'Bè Kpota' && d.cust.tel === '90 11 22 33', 'the delivery keeps address, phone and fee');
  await kds.waitForSelector('text=Livraison L-001');
  await kds.close();

  console.log('Profile');
  await tab.getByRole('button', { name: /Mon profil/ }).click();
  await tab.getByRole('button', { name: 'Historique' }).click();
  await tab.waitForSelector('text=30 derniers jours');
  await tab.waitForSelector('text=Aucune addition encaissée sur 30 jours').then(() => check(true, 'history loads (empty on a fresh database)'), () => check(false, 'history loads'));
  await tab.getByRole('button', { name: 'Horaires' }).click();
  await tab.waitForSelector('.pf-main >> text=/Planning pas encore disponible|Heures pointées/');
  check(true, 'hours tab answers whether or not the planning exists');
  if (shots) await tab.screenshot({ path: shots + '/profile-hours.png' });
  check(!tab.errors.filter(e => !/404/.test(e)).length && !other.errors.length, 'no console errors ' + tab.errors.concat(other.errors).join(' | '));
} catch (e) {
  console.error(e); check(false, 'run: ' + e.message);
} finally {
  await browser.close();
  await stopServer();
}
finish();
