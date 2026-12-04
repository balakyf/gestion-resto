// A device that queues several edits of one table while another device edits it too:
// nothing either of them did may be lost, whether the other edit lands before or after the first send.
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, BASE } from './lib.mjs';

resetDb();
cli('create-manager.ts', ['selom', 'motdepasse1', 'Sélom', 'Adjo']);
await startServer();
const browser = await chromium.launch();
const line = (uid, status) => ({ uid, id: 'x' + uid, name: 'Item ' + uid, qty: 1, status, detail: '', unit: 1000, note: '', dest: 'cuisine', round: 'r1', sentAt: Date.now() });

async function scenario(mode) {
  const page = await screen(browser, '/manager', { width: 1440, height: 900 });
  await page.waitForSelector('#av-login'); await signIn(page, 'selom', 'motdepasse1');
  await page.waitForFunction(() => window.AVBus && window.AVBus.me(), null, { timeout: 20000 });
  await sleep(1000);
  const tid = 'T' + mode, key = 'order:' + tid;
  await page.evaluate(({ tid, l }) => window.AVBus.update(sh => { sh.orders[tid] = { w: 'selom', g: 2, at: Date.now(), ready: false, bill: null, lines: [l] }; }), { tid, l: line('k1', 'sent') });
  await page.waitForFunction(() => window.AVBus.pending() === 0);
  const other = await browser.newContext();
  await other.request.post(BASE + '/api/auth/login', { data: { user: 'selom', password: 'motdepasse1' } });
  const get = async () => (await other.request.get(BASE + '/api/state')).json();
  // this device's first send is slow: the other edit lands while it travels ('before') or right after it ('after')
  await page.evaluate(mode => {
    const f = window.fetch.bind(window); let n = 0;
    window.fetch = async (u, o) => {
      if (String(u).includes('/api/changes') && ++n === 1) {
        if (mode === 'before') await new Promise(r => setTimeout(r, 1500));
        const r = await f(u, o);
        if (mode === 'after') await new Promise(r => setTimeout(r, 1500));
        return r;
      }
      return f(u, o);
    };
  }, mode);
  const st0 = await get();
  await page.evaluate(({ tid, a, b }) => {
    window.AVBus.update(sh => { sh.orders[tid].lines.push(a); });
    window.AVBus.update(sh => { sh.orders[tid].lines.push(b); });
  }, { tid, a: line('w1', 'draft'), b: line('w2', 'draft') });
  await sleep(mode === 'before' ? 300 : 500);
  const st = mode === 'after' ? await get() : st0;
  const o = JSON.parse(JSON.stringify(st.data.orders[tid]));
  o.lines.find(l => l.uid === 'k1').status = 'prep';
  const r = await other.request.post(BASE + '/api/changes', { data: { id: 'other-' + mode, base: { [key]: st.revs[key] }, set: { [key]: o }, del: [], events: [] } });
  check(r.status() === 200, mode + ': the other device’s edit is accepted');
  await page.waitForFunction(() => window.AVBus.pending() === 0, null, { timeout: 20000 });
  await sleep(500);
  const fin = (await get()).data.orders[tid].lines.map(l => l.uid + ':' + l.status).join(', ');
  check(fin === 'k1:prep, w1:draft, w2:draft', mode + ': both queued edits and the other device’s edit are kept (' + fin + ')');
  const shown = await page.evaluate(tid => window.AVBus.read().orders[tid].lines.map(l => l.uid + ':' + l.status).join(', '), tid);
  check(shown === fin, mode + ': the screen shows what the server has (' + shown + ')');
  await page.context().close(); await other.close();
}

try {
  console.log('Queued edits and a concurrent writer');
  await scenario('before');
  await scenario('after');
} catch (e) { check(false, 'unexpected error: ' + e.message); }
finally { await browser.close(); await stopServer(); }
finish();
