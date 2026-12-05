// Expenses: a new expense with a photo of its receipt, its detail and its cancellation, and its place in the
// profit and loss statement. SHOTS=<folder> saves screenshots.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep } from './lib.mjs';

let browser = null;
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' }); };
// an 8×8 red PNG, as a phone camera would hand it over
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64');

async function addExpense(page, { amount, label, cat, bank, photo }) {
  await page.getByRole('button', { name: 'Nouvelle dépense' }).first().click();
  await page.getByPlaceholder('0', { exact: true }).fill(String(amount));
  await page.getByPlaceholder('ex. Marché · tomates et piment').fill(label);
  await page.locator('.sheet').getByRole('button', { name: cat, exact: true }).click();
  if (bank) await page.locator('.sheet').getByRole('tab', { name: 'Banque' }).click();
  if (photo) { await page.locator('.sheet input[type=file]').setInputFiles({ name: 'recu.png', mimeType: 'image/png', buffer: PNG }); await page.waitForSelector('.sheet .exp-photo img'); }
  await page.getByRole('button', { name: /^Enregistrer la dépense/ }).click();
  await page.waitForSelector('.sheet', { state: 'detached', timeout: 8000 });
  await sleep(300);
}

try {
  resetDb();
  cli('seed-demo.ts');
  await startServer();
  browser = await chromium.launch();

  console.log('Dépenses');
  const page = await screen(browser, '/manager?page=expenses', { width: 1440, height: 900 });
  await signIn(page, 'selom.a', 'demo1234');
  await page.waitForSelector('text=Aucune dépense', { timeout: 15000 });
  page.errors.length = 0; // the 401s before signing in are expected
  await page.getByRole('button', { name: 'Nouvelle dépense' }).first().click();
  await page.getByRole('button', { name: /^Enregistrer la dépense/ }).click();
  check(await page.getByText('Indiquez le montant.').isVisible(), 'an expense needs its amount');
  await page.keyboard.press('Escape');

  await addExpense(page, { amount: 38500, label: 'Marché · légumes, piment', cat: 'Achats cuisine', bank: true, photo: true });
  await addExpense(page, { amount: 186000, label: 'CEET électricité', cat: 'Électricité & eau', bank: true });
  await addExpense(page, { amount: 18000, label: 'Gaz butane · 2 bouteilles', cat: 'Gaz & charbon', bank: true });
  check(await page.locator('.exp-row:not(.head)').count() === 3, 'three expenses in the month');
  check((await page.locator('.exp-chip').first().innerText()).replace(/\s/g, '').includes('242500F'), 'the « Tout » chip adds them up');
  check(await page.locator('.exp-row:not(.head) .ic', { hasText: 'photo_camera' }).count() === 1, 'the receipt photo is marked');
  await shot(page, 'expenses');

  await page.locator('.exp-row', { hasText: 'Marché' }).click();
  await page.waitForSelector('.sheet img');
  const loaded = await page.locator('.sheet img').evaluate(img => img.complete && img.naturalWidth > 0);
  check(loaded, 'the receipt photo is shown from the server');
  await shot(page, 'expense-detail');
  await page.keyboard.press('Escape');

  await page.locator('.exp-row', { hasText: 'Gaz butane' }).click();
  await page.getByRole('button', { name: 'Annuler cette dépense' }).click();
  await page.getByPlaceholder('ex. saisie en double').fill('Saisie en double');
  await page.getByRole('button', { name: 'Annuler la dépense' }).click();
  await page.waitForSelector('.sheet', { state: 'detached', timeout: 8000 });
  await sleep(400);
  check(await page.locator('.exp-row.off', { hasText: 'Gaz butane' }).count() === 1, 'a cancelled expense stays listed, struck through');

  console.log('Compte de résultat');
  await page.goto(page.url().replace('page=expenses', 'page=reports'));
  await page.waitForSelector('text=Compte de résultat', { timeout: 15000 });
  await page.getByRole('tab', { name: 'Ce mois' }).click();
  await sleep(800);
  const pnl = (await page.locator('.rep-pnl').innerText()).replace(/\s/g, '');
  check(pnl.includes('Achatscuisine(dépenses)−38500F'), 'kitchen purchases come off the gross margin');
  check(pnl.includes('Électricité&eau−186000F') && !pnl.includes('Gaz&charbon'), 'charges by category, the cancelled one left out');
  check(pnl.includes('Résultat−224500F'), 'the result is negative with no sales: −224 500 F');
  await shot(page, 'reports-with-expenses');
  check(!page.errors.length, 'no console errors' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
  check(!page.external.length, 'nothing loaded from outside the server');
} catch (e) {
  console.error(e);
  check(false, 'unexpected error: ' + e.message);
} finally {
  await browser?.close();
  await stopServer();
}
finish();
