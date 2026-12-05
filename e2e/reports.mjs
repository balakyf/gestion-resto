// Sales reports: 30 days of paid tickets and stock sales, the « Ventes & rapports » page, and its Excel export.
// SHOTS=<folder> saves screenshots.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium, resetDb, cli, startServer, stopServer, screen, signIn, check, finish, sleep, DB } from './lib.mjs';

let browser = null;
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png', fullPage: true }); };
const sql = q => execFileSync('psql', [DB, '-q', '-v', 'ON_ERROR_STOP=1', '-c', q], { stdio: 'pipe' }).toString();

/** 30 business days of tickets (one cancelled), with the bar's sales out of stock */
function history() {
  sql(`INSERT INTO shifts(id, opened_by, float, closed_at) VALUES (900, 'Seed', 0, now())`);
  sql(`
    INSERT INTO payments(id, ticket_no, shift_id, total, cash, status, record, paid_at)
    SELECT 'h' || d || '-' || n, 10000 + d * 100 + n, 900, t.total, t.total, CASE WHEN d = 3 AND n = 1 THEN 'cancelled' ELSE 'paid' END,
      jsonb_build_object('id', 'h' || d || '-' || n, 'src', 'E' || (n % 9 + 1), 'w', 'kossi', 'g', 2 + n % 3, 'lines', t.lines, 'total', t.total, 'cashier', 'Akossiwa T.',
        'method', CASE WHEN n % 4 = 0 THEN 'momo' ELSE 'cash' END),
      date_trunc('day', now() AT TIME ZONE 'Africa/Lome') AT TIME ZONE 'Africa/Lome' - make_interval(days => d) + make_interval(hours => 18 + n % 6, mins => n * 7 % 60)
    FROM generate_series(0, 29) d, generate_series(1, 6 + (d * 7) % 9) n,
    LATERAL (SELECT jsonb_build_array(
        jsonb_build_object('id', 'poulet', 'name', 'Poulet braisé', 'dest', 'cuisine', 'qty', 1 + n % 2, 'unit', 7500, 'detail', ''),
        jsonb_build_object('id', 'pils', 'name', 'Pils', 'dest', 'bar', 'qty', 2 + n % 4, 'unit', 1000, 'detail', 'Grand 65 cl'),
        jsonb_build_object('id', 'fanta', 'name', 'Fanta', 'dest', 'bar', 'qty', n % 3, 'unit', 600, 'detail', '')) AS lines,
      (1 + n % 2) * 7500 + (2 + n % 4) * 1000 + (n % 3) * 600 - CASE WHEN n = 2 THEN 500 ELSE 0 END AS total) t`);
  sql(`INSERT INTO stock_moves(type, art, loc, qty, cost, who, at) SELECT 'vente', 'pils65', 'bar', -(2 + n % 4), 420, 'Edem A.', p.paid_at
       FROM payments p, LATERAL (SELECT (split_part(p.id, '-', 2))::int AS n) x WHERE p.id LIKE 'h%' AND p.status = 'paid'`);
}

try {
  resetDb();
  cli('seed-demo.ts');
  history();
  await startServer();
  browser = await chromium.launch();

  console.log('Ventes & rapports');
  const page = await screen(browser, '/manager?page=reports', { width: 1440, height: 900 });
  await signIn(page, 'selom.a', 'demo1234');
  await page.waitForSelector('text=Compte de résultat', { timeout: 15000 });
  page.errors.length = 0; // the 401s before signing in are expected
  await page.getByRole('tab', { name: '30 jours' }).click();
  await page.waitForSelector('text=30 jours', { timeout: 5000 });
  await sleep(800);
  const rep = await page.evaluate(async () => {
    const t = new Date(Date.now() - 5 * 3600000), d = n => { const x = new Date(t.getFullYear(), t.getMonth(), t.getDate() - n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    return (await fetch('/api/reports?from=' + d(29) + '&to=' + d(0))).json();
  });
  check(rep.totals.tickets > 150 && rep.totals.cancelled.n === 1, 'the report counts ' + rep.totals.tickets + ' tickets over 30 days and the cancelled one apart');
  check(rep.stock.cogsBar > 0 && rep.gross < rep.totals.ht, 'the bar’s stock sales come off the margin');
  const kpi = await page.locator('.dash-kpi b').first().innerText();
  check(kpi.replace(/\s/g, '') === String(rep.totals.net).replace(/\B(?=(\d{3})+(?!\d))/g, '') + 'F', 'the revenue card shows the report total (' + kpi + ')');
  check(await page.locator('.hc-col').count() === 30, 'one column per day');
  check(await page.getByText('Grillades', { exact: false }).first().isVisible(), 'sales by menu category');
  check(await page.getByText('Encaissements par mode').isVisible(), 'cash and mobile money apart');
  await page.locator('.hc-col').nth(28).hover();
  await shot(page, 'reports-30');

  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.getByRole('button', { name: /Excel/ }).click()]);
  const file = await dl.path();
  const bytes = readFileSync(file);
  check(/^au-village-rapport-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.xlsx$/.test(dl.suggestedFilename()), 'Excel file named after the period: ' + dl.suggestedFilename());
  check(bytes.readUInt32LE(0) === 0x04034b50 && bytes.includes(Buffer.from('xl/worksheets/sheet5.xml')), 'the workbook holds its five sheets');
  if (process.env.SHOTS) execFileSync('cp', [file, process.env.SHOTS + '/rapport.xlsx']);

  await page.getByRole('button', { name: /PDF/ }).click();
  await sleep(600);
  const frame = page.frames().find(f => f !== page.mainFrame());
  const html = frame ? await frame.content() : '';
  check(/Rapport des ventes/.test(html), 'the PDF page is laid out for printing');
  if (process.env.SHOTS) { const p = await browser.newPage(); await p.setContent(html); await p.pdf({ path: process.env.SHOTS + '/rapport.pdf', format: 'A4', preferCSSPageSize: true }); await p.close(); }

  await page.getByRole('tab', { name: 'Aujourd’hui' }).click();
  await sleep(600);
  check(await page.locator('.hc-col').count() === 1, 'today: one day');
  await page.getByRole('tab', { name: 'Dates' }).click();
  check(await page.locator('#rep-from').isVisible(), 'custom dates');

  const tab = await screen(browser, '/manager?page=reports', { width: 1024, height: 768 });
  await signIn(tab, 'selom.a', 'demo1234');
  await tab.waitForSelector('text=Compte de résultat', { timeout: 15000 });
  tab.errors.length = 0;
  await sleep(500);
  await shot(tab, 'reports-tablet');
  check(!page.errors.length && !tab.errors.length, 'no console errors' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
  check(!page.external.length, 'nothing loaded from outside the server');
} catch (e) {
  console.error(e);
  check(false, 'unexpected error: ' + e.message);
} finally {
  await browser?.close();
  await stopServer();
}
finish();
