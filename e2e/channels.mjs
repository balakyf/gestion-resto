// Delivery, the reservation book, and the waiter's profile (history and hours).
import { chromium, resetDb, cli, startServer, stopServer, check, finish, sleep, apiAs, waitFor, tabletLogin } from './lib.mjs';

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
  await tab.getByRole('button', { name: /Livraison/ }).first().click();
  await tab.getByRole('button', { name: /Créer et prendre la commande/ }).click();
  await tab.waitForSelector('text=Indiquez le nom du client.');
  await tab.fill('input[placeholder="ex. M. Adjovi"]', 'M. Adjovi');
  await tab.fill('input[placeholder="90 00 00 00"]', '90 11 22 33');
  await tab.fill('input[placeholder^="ex. Bè Kpota"]', 'Bè Kpota');
  await tab.getByRole('button', { name: '1 500 F', exact: true }).click();
  if (shots) await tab.screenshot({ path: shots + '/delivery.png' });
  await tab.getByRole('button', { name: /Créer et prendre la commande/ }).click();
  const d = await waitFor(async () => (await data()).orders['L-001'], 5000, 'L-001');
  check(d.kind === 'deliv' && d.fee === 1500 && d.cust.addr === 'Bè Kpota' && d.cust.tel === '90 11 22 33', 'the delivery keeps address, phone and fee');
  await tab.waitForSelector('text=Livraison L-001');
  await tab.getByRole('button', { name: 'Plan' }).click();

  console.log('Reservations');
  await tab.getByRole('button', { name: /Réservations/ }).first().click();
  await tab.getByRole('button', { name: 'Nouvelle réservation' }).first().click();
  await tab.fill('input[placeholder="ex. M. Lawson"]', 'M. Lawson');
  await tab.fill('.sheet input[placeholder="90 00 00 00"]', '90 00 00 01');
  await tab.locator('.sheet').getByRole('button', { name: /^E3/ }).click();
  await tab.locator('.sheet').getByRole('button', { name: '20:30' }).click();
  if (shots) await tab.screenshot({ path: shots + '/resa-new.png' });
  await tab.getByRole('button', { name: 'Enregistrer la réservation' }).click();
  const r = await waitFor(async () => Object.values((await data()).resa || {})[0], 5000, 'resa saved');
  check(r.table === 'E3' && r.at === '20:30' && r.by === 'Kossi A.' && r.status === 'upcoming', 'the reservation is saved, signed by the waiter');
  await tab.waitForSelector('.resa-row >> text=M. Lawson');
  if (shots) await tab.screenshot({ path: shots + '/resa-book.png' });
  // every tablet sees the table booked
  await other.waitForSelector('text=Réservée 20:30', { timeout: 5000 }).then(() => check(true, 'the other tablet shows E3 booked'), () => check(false, 'the other tablet shows E3 booked'));
  await tab.getByRole('button', { name: 'Arrivés' }).click();
  await tab.waitForSelector('text=Réservation M. Lawson');
  await tab.getByRole('button', { name: '2', exact: true }).click();
  const seated = await waitFor(async () => { const x = await data(); return x.orders.E3 && Object.values(x.resa)[0].status === 'seated' && x; }, 5000, 'seated');
  check(seated.orders.E3.w === 'kossi' && seated.orders.E3.g === 2, 'seating the booking opens the table for the waiter');

  console.log('Profile');
  await tab.getByRole('button', { name: 'Plan' }).click();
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
