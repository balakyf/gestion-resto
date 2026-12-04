// Task 6: boot, login overlay, server-backed shell, offline banner.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep } from './lib.mjs';

resetDb();
cli('create-manager.ts', ['selom', 'motdepasse1', 'Sélom', 'Adjo']);
await startServer();
const browser = await chromium.launch();
try {
  const page = await screen(browser, '/cuisine');
  await page.waitForSelector('#av-login', { timeout: 5000 });
  check(true, 'the kitchen screen shows the sign-in overlay when nobody is signed in');
  await signIn(page, 'selom', 'faux');
  await page.waitForSelector('#av-login-err:not(:empty)');
  check((await page.textContent('#av-login-err')) === 'Identifiant ou mot de passe incorrect', 'a wrong password shows the French error');
  page.errors.length = 0; // the 401s before signing in are expected
  await signIn(page, 'selom', 'motdepasse1');
  await page.waitForSelector('text=Cuisine', { timeout: 15000 });
  await sleep(1500);
  check(await page.evaluate(() => !!window.AVBus && window.AVBus.me().id === 'selom'), 'the screen boots with the signed-in user');
  check(page.errors.length === 0, 'no console errors (' + page.errors.slice(0, 3).join(' | ') + ')');
  check(page.external.length === 0, 'nothing is loaded from outside the server (' + page.external.slice(0, 3).join(', ') + ')');
  check(!(await page.isVisible('#av-offline')), 'no offline banner while connected');

  await stopServer();
  await page.waitForSelector('#av-offline', { state: 'visible', timeout: 10000 });
  check(true, '[RF 5] the offline banner appears when the server goes away');
  await startServer();
  await page.waitForSelector('#av-offline', { state: 'hidden', timeout: 20000 });
  check(true, '[RF 5] it reconnects by itself and the banner goes away');
} finally {
  await browser.close();
  await stopServer();
}
finish();
