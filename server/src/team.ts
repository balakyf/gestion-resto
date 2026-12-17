// Team: weekly planning, clock-in and out with a personal PIN at the till, advances and the monthly payroll,
// and waiter performance (sales, tables, guests, time from « Prêt » to « Servi », cancellations, discounts).
import type { FastifyInstance } from 'fastify';
import { pool, type Client } from './db.js';
import { checkSecret, type User } from './auth.js';
import { HttpError, has } from './rules/types.js';
import { onApplied } from './changes.js';
import { isLocked, recordFailure, recordSuccess, TOO_MANY } from './throttle.js';
import { TZ, DAY_START_H, EXPENSE_WARNING, addDays, addExpense, bad, isDay, isMonth, logLine, monday, num, optional, readRoute, serviceDay, str, tableExists, writeRoute } from './rest.js';

const admin = (u: User) => has(u, 'admin');
/** the till's tablet is where people clock in */
const clockDesk = (u: User) => has(u, 'caisse', 'admin');
const anyone = () => true;

/** days in a month when nothing was planned: the usual 26 working days */
export const DEFAULT_DAYS = 26;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

type ShiftDef = { code: string; label: string; start: string; end: string };
async function shifts(c: Client | typeof pool = pool): Promise<ShiftDef[]> {
  return (await c.query('SELECT code, label, start_t AS start, end_t AS "end" FROM team_shifts ORDER BY sort, code')).rows;
}

async function staffRow(c: Client, id: string) {
  const r = await c.query('SELECT id, record, status, pin_hash FROM staff WHERE id = $1', [String(id || '')]);
  if (!r.rows[0]) throw new HttpError(404, 'Membre du personnel introuvable');
  return r.rows[0] as { id: string; record: any; status: string; pin_hash: string | null };
}

/** a time of a service day as a timestamp: before 06:00 it is the next morning */
const AT = (dayExpr: string, timeExpr: string) =>
  `((${dayExpr} + CASE WHEN ${timeExpr}::time < make_time(${DAY_START_H},0,0) THEN 1 ELSE 0 END + ${timeExpr}::time) AT TIME ZONE '${TZ.replace(/'/g, '')}')`;
const ms = (col: string) => `(extract(epoch from ${col})*1000)::bigint`;

// ---------- planning ----------
async function planWeek(week: string) {
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(week, i));
  const r = await pool.query(`SELECT staff_id, to_char(day, 'YYYY-MM-DD') AS day, code FROM team_plan WHERE day BETWEEN $1 AND $2`, [days[0], days[6]]);
  const plan: Record<string, string[]> = {};
  for (const row of r.rows) (plan[row.staff_id] ||= ['', '', '', '', '', '', ''])[days.indexOf(row.day)] = row.code;
  return { week, days, today: await serviceDay(), shifts: await shifts(), plan };
}

async function setPlan(c: Client, u: User, b: any) {
  const s = await staffRow(c, b?.staff);
  if (!isDay(b.day)) bad('Jour invalide.');
  const code = String(b.code || '');
  if (!code) { await c.query('DELETE FROM team_plan WHERE staff_id = $1 AND day = $2', [s.id, b.day]); return; }
  if (!(await shifts(c)).some(x => x.code === code)) bad('Service inconnu.');
  await c.query('INSERT INTO team_plan(staff_id, day, code) VALUES ($1,$2,$3) ON CONFLICT (staff_id, day) DO UPDATE SET code = EXCLUDED.code', [s.id, b.day, code]);
}

async function copyWeek(c: Client, u: User, b: any) {
  if (!isDay(b?.week)) bad('Semaine invalide.');
  const week = monday(b.week), prev = addDays(week, -7);
  await c.query('DELETE FROM team_plan WHERE day BETWEEN $1 AND $2', [week, addDays(week, 6)]);
  const r = await c.query(`INSERT INTO team_plan(staff_id, day, code) SELECT p.staff_id, p.day + 7, p.code FROM team_plan p JOIN staff s ON s.id = p.staff_id
    WHERE s.status = 'active' AND p.day BETWEEN $1 AND $2`, [prev, addDays(prev, 6)]);
  await logLine(c, u, 'staff', 'Planning recopié sur la semaine du ' + week);
  return { n: r.rowCount };
}

async function saveShift(c: Client, u: User, b: any) {
  const code = String(b?.code || '');
  const cur = await c.query('SELECT 1 FROM team_shifts WHERE code = $1', [code]);
  if (!cur.rows[0]) bad('Service inconnu.');
  const label = str(b.label, 30) || bad('Indiquez le nom du service.');
  if (!HHMM.test(String(b.start)) || !HHMM.test(String(b.end))) bad('Heures au format 17:00.');
  await c.query('UPDATE team_shifts SET label = $2, start_t = $3, end_t = $4 WHERE code = $1', [code, label, b.start, b.end]);
  await logLine(c, u, 'staff', 'Horaires du service ' + label + ' : ' + b.start + '–' + b.end);
}

// ---------- clock ----------
/** who is planned today and who is in, for the till's clock-in screen */
async function board() {
  const day = await serviceDay();
  const r = await pool.query(`SELECT s.id, s.record, ${ms('k.in_at')} AS in_at, sh.start_t AS start
    FROM staff s
    LEFT JOIN LATERAL (SELECT in_at FROM team_clock k WHERE k.staff_id = s.id AND k.out_at IS NULL AND k.in_at > now() - interval '20 hours' ORDER BY in_at DESC LIMIT 1) k ON true
    LEFT JOIN team_plan p ON p.staff_id = s.id AND p.day = $1
    LEFT JOIN team_shifts sh ON sh.code = p.code
    WHERE s.status = 'active' ORDER BY s.record->>'name'`, [day]);
  return { day, staff: r.rows.map((x: any) => ({ id: x.id, name: x.record.name, short: x.record.short, ini: x.record.ini, role: x.record.role || '', in: x.in_at == null ? null : Number(x.in_at), planned: x.start || null })) };
}

async function clockInOut(c: Client, u: User, b: any) {
  const id = String(b?.staff || '');
  const key = 'pin:' + id;
  // the till's address is the whole restaurant's: wrong PINs are counted per person only
  if (isLocked(key)) throw new HttpError(429, TOO_MANY);
  const s = await staffRow(c, id);
  if (s.status !== 'active') throw new HttpError(403, 'Compte suspendu, adressez-vous au manager');
  if (!s.pin_hash) bad('Pas de code PIN pour ce compte : le manager en crée un (Équipe › Nouveaux codes).');
  if (!(await checkSecret(String(b.pin || ''), s.pin_hash))) { recordFailure(key); throw new HttpError(400, 'Code PIN incorrect'); }
  recordSuccess(key);
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['clock:' + id]);
  const open = await c.query(`SELECT id, ${ms('in_at')} AS in_at FROM team_clock WHERE staff_id = $1 AND out_at IS NULL ORDER BY in_at DESC LIMIT 1 FOR UPDATE`, [id]);
  const name = s.record.short || s.record.name;
  // an arrival left open for more than 20 hours was a forgotten departure: it stays open for the manager to fix
  if (open.rows[0] && Date.now() - Number(open.rows[0].in_at) < 20 * 3600 * 1000) {
    const r = await c.query(`UPDATE team_clock SET out_at = now(), by_out = $2 WHERE id = $1 RETURNING ${ms('out_at')} AS at`, [open.rows[0].id, u.short]);
    await logLine(c, u, 'clock', 'Départ · ' + name);
    return { action: 'out', name, at: Number(r.rows[0].at), since: Number(open.rows[0].in_at) };
  }
  const day = await serviceDay(c);
  const r = await c.query(`INSERT INTO team_clock(staff_id, day, in_at, by_in) VALUES ($1,$2,now(),$3) RETURNING ${ms('in_at')} AS at`, [id, day, u.short]);
  const at = Number(r.rows[0].at);
  const p = await c.query(`SELECT ${ms(AT('p.day', 'sh.start_t'))} AS start FROM team_plan p JOIN team_shifts sh ON sh.code = p.code WHERE p.staff_id = $1 AND p.day = $2`, [id, day]);
  const late = p.rows[0] ? Math.round((at - Number(p.rows[0].start)) / 60000) : null;
  await logLine(c, u, 'clock', 'Arrivée · ' + name + (late !== null && late > 5 ? ' · retard ' + late + ' min' : ''));
  return { action: 'in', name, at, late };
}

/** the day's attendance for the back-office: everyone planned or clocked in */
async function clockDay(day: string) {
  const r = await pool.query(`SELECT s.id, s.record, s.status, p.code, sh.start_t AS start, sh.end_t AS "end", ${ms(AT('p.day', 'sh.start_t'))} AS planned_at
    FROM staff s
    LEFT JOIN team_plan p ON p.staff_id = s.id AND p.day = $1
    LEFT JOIN team_shifts sh ON sh.code = p.code
    WHERE p.code IS NOT NULL OR EXISTS (SELECT 1 FROM team_clock k WHERE k.staff_id = s.id AND k.day = $1)
    ORDER BY sh.start_t NULLS LAST, s.record->>'name'`, [day]);
  const k = await pool.query(`SELECT id, staff_id, ${ms('in_at')} AS in_at, ${ms('out_at')} AS out_at, edited_by FROM team_clock WHERE day = $1 ORDER BY in_at`, [day]);
  return {
    day, today: await serviceDay(),
    rows: r.rows.map((x: any) => ({
      staff: x.id, name: x.record.name, role: x.record.role || '', code: x.code || null, start: x.start || null, end: x.end || null,
      plannedAt: x.planned_at == null ? null : Number(x.planned_at),
      entries: k.rows.filter((e: any) => e.staff_id === x.id).map((e: any) => ({ id: String(e.id), in: Number(e.in_at), out: e.out_at == null ? null : Number(e.out_at), edited: e.edited_by || null })),
    })),
  };
}

async function editClock(c: Client, u: User, b: any) {
  const s = await staffRow(c, b?.staff);
  if (!isDay(b.day)) bad('Jour invalide.');
  if (!HHMM.test(String(b.in || ''))) bad('Heure d’arrivée au format 17:00.');
  const out = String(b.out || '');
  if (out && !HHMM.test(out)) bad('Heure de départ au format 01:00.');
  // a departure earlier than the arrival is the next morning
  const times = (d: string, i: string, o: string) => {
    const inAt = AT(d + '::date', i + '::text');
    return [inAt, `CASE WHEN ${o}::text = '' THEN NULL ELSE ${inAt} + CASE WHEN (${o}::text)::time > (${i}::text)::time THEN (${o}::text)::time - (${i}::text)::time ELSE (${o}::text)::time - (${i}::text)::time + interval '24 hours' END END`];
  };
  if (b.id) {
    const [i, o] = times('$2', '$3', '$4');
    const r = await c.query(`UPDATE team_clock SET day = $2, in_at = ${i}, out_at = ${o}, edited_by = $5 WHERE id = $1 AND staff_id = $6 RETURNING id`, [String(b.id), b.day, b.in, out, u.short, s.id]);
    if (!r.rows[0]) throw new HttpError(404, 'Pointage introuvable');
  } else {
    const [i, o] = times('$1', '$2', '$3');
    await c.query(`INSERT INTO team_clock(staff_id, day, in_at, out_at, by_in, edited_by) VALUES ($5, $1, ${i}, ${o}, $4, $4)`, [b.day, b.in, out, u.short, s.id]);
  }
  await logLine(c, u, 'clock', 'Pointage corrigé · ' + s.record.name + ' · ' + b.day + ' ' + b.in + (out ? '–' + out : ''));
}

async function deleteClock(c: Client, u: User, id: string) {
  const r = await c.query('DELETE FROM team_clock k USING staff s WHERE k.id = $1 AND s.id = k.staff_id RETURNING s.record->>\'name\' AS name, to_char(k.day, \'YYYY-MM-DD\') AS day', [id]);
  if (!r.rows[0]) throw new HttpError(404, 'Pointage introuvable');
  await logLine(c, u, 'clock', 'Pointage supprimé · ' + r.rows[0].name + ' · ' + r.rows[0].day);
}

/** a person's own week, for the tablet's profile page */
async function mine(u: User) {
  const day = await serviceDay();
  const p = await pool.query(`SELECT to_char(p.day, 'YYYY-MM-DD') AS day, p.code, sh.label, sh.start_t AS start, sh.end_t AS "end" FROM team_plan p JOIN team_shifts sh ON sh.code = p.code
    WHERE p.staff_id = $1 AND p.day BETWEEN $2 AND $3 ORDER BY p.day`, [u.id, day, addDays(day, 7)]);
  const k = await pool.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, ${ms('in_at')} AS in_at, ${ms('out_at')} AS out_at FROM team_clock WHERE staff_id = $1 AND day BETWEEN $2 AND $3 ORDER BY in_at`, [u.id, monday(day), addDays(monday(day), 6)]);
  const now = Date.now();
  const clock = k.rows.map((x: any) => ({ day: x.day, in: Number(x.in_at), out: x.out_at == null ? null : Number(x.out_at) }));
  const weekMinutes = Math.round(clock.reduce((t: number, x: any) => t + Math.max(0, (x.out ?? Math.min(now, x.in + 20 * 3600 * 1000)) - x.in), 0) / 60000);
  return { shifts: p.rows, clock, weekMinutes };
}

// ---------- payroll ----------
const monthRange = (m: string) => { const [y, mo] = m.split('-').map(Number); const from = m + '-01'; const to = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); return [from, to]; };

/** a staff tab (ardoise) balance, when the tabs module is there */
async function tabBalance(c: Client | typeof pool, staffId: string): Promise<number> {
  if (!(await tableExists(c as Client, 'tab_entries'))) return 0;
  const r = await c.query(`SELECT COALESCE(SUM(CASE WHEN kind = 'charge' THEN amount ELSE -amount END),0)::int AS b FROM tab_entries WHERE tab_id = $1`, ['staff:' + staffId]);
  return Math.max(0, r.rows[0].b);
}

export type PayRow = { staff: string; name: string; role: string; base: number; planned: number; plannedSet: boolean; worked: number; workedFix: boolean; gross: number; adv: number; tab: number; other: number; note: string; net: number; carry?: number };

/** gross = base × days worked ÷ days planned (26 when nothing was planned), never above the base; then advances, the
 *  staff tab (as much as the pay covers) and other deductions come off */
export function payLine(base: number, planned: number, worked: number, adv: number, tabOwed: number, other: number) {
  const days = planned > 0 ? planned : DEFAULT_DAYS;
  const gross = Math.min(base, Math.round(base * Math.min(worked, days) / days / 100) * 100);
  const tab = Math.max(0, Math.min(tabOwed, gross - adv - other));
  return { gross, tab, net: gross - adv - tab - other };
}

async function payRows(c: Client | typeof pool, month: string): Promise<PayRow[]> {
  const [from, to] = monthRange(month);
  const r = await c.query(`SELECT s.id, s.record, s.status,
      (SELECT count(*) FROM team_plan p WHERE p.staff_id = s.id AND p.day BETWEEN $1 AND $2)::int AS planned,
      (SELECT count(DISTINCT day) FROM team_clock k WHERE k.staff_id = s.id AND k.day BETWEEN $1 AND $2)::int AS worked,
      (SELECT COALESCE(SUM(amount),0) FROM team_advances a WHERE a.staff_id = s.id AND a.month = $3 AND NOT a.cancelled)::int AS adv,
      y.worked_fix, COALESCE(y.other,0) AS other, COALESCE(y.note,'') AS note
    FROM staff s LEFT JOIN team_payroll y ON y.staff_id = s.id AND y.month = $3
    WHERE (s.record->>'base')::numeric > 0 AND (s.status = 'active' OR EXISTS (SELECT 1 FROM team_clock k WHERE k.staff_id = s.id AND k.day BETWEEN $1 AND $2))
    ORDER BY s.record->>'name'`, [from, to, month]);
  const out: PayRow[] = [];
  for (const x of r.rows) {
    const base = Math.round(Number(x.record.base) || 0);
    const worked = x.worked_fix ?? x.worked;
    const owed = await tabBalance(c, x.id);
    const l = payLine(base, x.planned, worked, x.adv, owed, x.other);
    out.push({ staff: x.id, name: x.record.name, role: x.record.role || '', base, planned: x.planned || DEFAULT_DAYS, plannedSet: x.planned > 0, worked, workedFix: x.worked_fix != null, gross: l.gross, adv: x.adv, tab: l.tab, other: x.other, note: x.note, net: l.net });
  }
  return out;
}

async function payMonth(month: string) {
  const paid = await pool.query(`SELECT y.staff_id, y.paid, ${ms('y.paid_at')} AS at FROM team_payroll y WHERE y.month = $1 AND y.paid_at IS NOT NULL ORDER BY y.paid->>'name'`, [month]);
  const adv = await pool.query(`SELECT a.id, a.staff_id, s.record->>'name' AS name, ${ms('a.at')} AS at, a.amount, a.note, a.who, a.cancelled FROM team_advances a JOIN staff s ON s.id = a.staff_id WHERE a.month = $1 ORDER BY a.at DESC`, [month]);
  const advances = adv.rows.map((a: any) => ({ id: String(a.id), staff: a.staff_id, name: a.name, at: Number(a.at), amount: a.amount, note: a.note || '', who: a.who || '', cancelled: a.cancelled }));
  if (paid.rows.length) return { month, paid: true, paidAt: Number(paid.rows[0].at), src: paid.rows[0].paid.src || '', rows: paid.rows.map((x: any) => x.paid), advances };
  return { month, paid: false, rows: await payRows(pool, month), advances };
}

async function assertOpen(c: Client, month: string) {
  const r = await c.query('SELECT 1 FROM team_payroll WHERE month = $1 AND paid_at IS NOT NULL LIMIT 1', [month]);
  if (r.rows[0]) throw new HttpError(409, 'La paie de ce mois est déjà payée');
}

async function adjustPay(c: Client, u: User, b: any) {
  if (!isMonth(b?.month)) bad('Mois invalide.');
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pay:' + b.month]);
  await assertOpen(c, b.month);
  const s = await staffRow(c, b.staff);
  const worked = b.worked === null || b.worked === '' || b.worked === undefined ? null : num(b.worked);
  if (worked !== null && (!Number.isInteger(worked) || worked < 0 || worked > 31)) bad('Jours travaillés : de 0 à 31.');
  const other = Math.round(num(b.other ?? 0));
  if (!Number.isFinite(other) || other < 0 || other > 1e8) bad('Retenue invalide.');
  await c.query(`INSERT INTO team_payroll(month, staff_id, worked_fix, other, note) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (month, staff_id) DO UPDATE SET worked_fix = EXCLUDED.worked_fix, other = EXCLUDED.other, note = EXCLUDED.note`, [b.month, s.id, worked, other, str(b.note, 120)]);
  await logLine(c, u, 'staff', 'Paie ' + b.month + ' ajustée · ' + s.record.name);
}

const addMonths = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const monthName = (m: string) => MONTHS[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4);

async function closePay(c: Client, u: User, b: any) {
  if (!isMonth(b?.month)) bad('Mois invalide.');
  const src = b.src === 'caisse' ? 'caisse' : 'banque';
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pay:' + b.month]);
  await assertOpen(c, b.month);
  const rows = await payRows(c, b.month);
  if (!rows.length) bad('Aucun salaire à payer : indiquez le salaire de base dans la fiche de chaque membre.');
  // advances above the pay (someone who barely worked): the pay is 0 and the rest is carried to next month as an
  // advance, so it is neither lost nor taken out of the other salaries
  const next = addMonths(b.month, 1);
  let total = 0, carried = 0;
  for (const r of rows) {
    const carry = r.net < 0 ? -r.net : 0;
    if (carry) {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pay:' + next]);
      await assertOpen(c, next);
      await c.query('INSERT INTO team_advances(staff_id, month, amount, note, who) VALUES ($1,$2,$3,$4,$5)', [r.staff, next, carry, 'Reste d’avance reporté de ' + monthName(b.month), u.short]);
      carried += carry;
    }
    const row = carry ? { ...r, net: 0, carry } : r;
    total += row.net;
    await c.query(`INSERT INTO team_payroll(month, staff_id, paid, paid_at) VALUES ($1,$2,$3,now())
      ON CONFLICT (month, staff_id) DO UPDATE SET paid = EXCLUDED.paid, paid_at = EXCLUDED.paid_at`, [b.month, r.staff, JSON.stringify({ ...row, src })]);
    // payRows only finds a tab to deduct when the tabs table is there; this write must succeed with the pay
    if (r.tab > 0) await c.query(`INSERT INTO tab_entries(tab_id, kind, amount, method, ref, who, staff_id, note) VALUES ($1,'deduction',$2,'payroll',$3,$4,$5,$6)`,
      ['staff:' + r.staff, r.tab, 'paie:' + b.month, u.short, u.id, 'Paie ' + monthName(b.month)]);
  }
  const booked = await addExpense(c, u, { id: 'paie-' + b.month, day: await serviceDay(c), cat: 'salaires', label: 'Paie · ' + monthName(b.month) + ' · ' + rows.length + ' salarié(s)', amount: total, src, ref: 'paie:' + b.month });
  await logLine(c, u, 'staff', 'Paie ' + monthName(b.month) + ' payée · ' + total + ' F' + (carried ? ' · ' + carried + ' F d’avances reportés' : ''));
  return { total, n: rows.length, carried, ...(booked ? {} : { warning: EXPENSE_WARNING }) };
}

async function addAdvance(c: Client, u: User, b: any) {
  const s = await staffRow(c, b?.staff);
  const month = isMonth(b.month) ? b.month : (await serviceDay(c)).slice(0, 7);
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pay:' + month]);
  await assertOpen(c, month);
  const amount = Math.round(num(b.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e8) bad('Indiquez le montant de l’avance.');
  const src = b.src === 'banque' ? 'banque' : 'caisse';
  const r = await c.query('INSERT INTO team_advances(staff_id, month, amount, note, who) VALUES ($1,$2,$3,$4,$5) RETURNING id', [s.id, month, amount, str(b.note, 120), u.short]);
  const id = String(r.rows[0].id);
  const booked = await addExpense(c, u, { id: 'avance-' + id, day: await serviceDay(c), cat: 'salaires', label: 'Avance sur salaire · ' + s.record.name, amount, src, ref: 'avance:' + id });
  await logLine(c, u, 'staff', 'Avance sur salaire · ' + s.record.name + ' · ' + amount + ' F');
  return { id, ...(booked ? {} : { warning: EXPENSE_WARNING }) };
}

async function cancelAdvance(c: Client, u: User, id: string) {
  const r = await c.query('SELECT a.*, s.record->>\'name\' AS name FROM team_advances a JOIN staff s ON s.id = a.staff_id WHERE a.id = $1 FOR UPDATE', [id]);
  const a = r.rows[0];
  if (!a) throw new HttpError(404, 'Avance introuvable');
  if (a.cancelled) return;
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pay:' + a.month]);
  await assertOpen(c, a.month);
  await c.query('UPDATE team_advances SET cancelled = true WHERE id = $1', [id]);
  if (await tableExists(c, 'expenses')) await optional(c, `UPDATE expenses SET status = 'cancelled' WHERE id = $1`, ['avance-' + id]);
  await logLine(c, u, 'staff', 'Avance annulée · ' + a.name + ' · ' + a.amount + ' F');
}

// ---------- waiter performance ----------
async function perf(days: number) {
  const p = await pool.query(`SELECT record->>'w' AS w, SUM(total)::int AS ca, count(*)::int AS tables, COALESCE(SUM(NULLIF(record->>'g','')::int),0)::int AS covers,
      count(*) FILTER (WHERE COALESCE(NULLIF(record->'discount'->>'amount','')::numeric,0) > 0)::int AS comps
    FROM payments WHERE status = 'paid' AND paid_at > now() - make_interval(days => $1) AND record->>'w' IS NOT NULL GROUP BY 1`, [days]);
  const l = await pool.query(`SELECT w, AVG(extract(epoch from served_at - ready_at)/60) FILTER (WHERE served_at > ready_at AND served_at - ready_at < interval '3 hours') AS serve,
      count(*) FILTER (WHERE cancelled)::int AS cancels
    FROM line_stats WHERE at > now() - make_interval(days => $1) AND w IS NOT NULL GROUP BY w`, [days]);
  const st = await pool.query('SELECT id, record FROM staff');
  const name = (id: string) => st.rows.find((s: any) => s.id === id)?.record.name || id;
  const ids = new Set<string>([...p.rows.map((x: any) => x.w), ...l.rows.map((x: any) => x.w)]);
  return {
    days,
    rows: [...ids].map(w => {
      const a = p.rows.find((x: any) => x.w === w), b = l.rows.find((x: any) => x.w === w);
      return { staff: w, name: name(w), ca: a?.ca || 0, tables: a?.tables || 0, covers: a?.covers || 0, comps: a?.comps || 0, serve: b?.serve == null ? null : Math.round(Number(b.serve) * 10) / 10, cancels: b?.cancels || 0 };
    }).sort((x, y) => y.ca - x.ca),
  };
}

/** keeps when each line was served and which were cancelled, from the orders as they are saved */
onApplied(a => {
  const uids: string[] = [], ws: (string | null)[] = [], ready: (number | null)[] = [], cancelled: boolean[] = [];
  for (const [k, v] of Object.entries(a.set)) {
    if (!k.startsWith('order:') || !v || !v.value) continue;
    const o = v.value as any;
    for (const line of Array.isArray(o.lines) ? o.lines : []) {
      if (!line || typeof line.uid !== 'string' || (line.status !== 'served' && line.status !== 'cancelled')) continue;
      uids.push(line.uid); ws.push(o.w ? String(o.w) : null);
      ready.push(Number.isFinite(line.readyAt) ? Number(line.readyAt) : null); cancelled.push(line.status === 'cancelled');
    }
  }
  if (!uids.length) return;
  pool.query(`INSERT INTO line_stats(uid, w, ready_at, served_at, cancelled)
      SELECT u, w, CASE WHEN r IS NULL THEN NULL ELSE to_timestamp(r / 1000.0) END, CASE WHEN x THEN NULL ELSE now() END, x
      FROM unnest($1::text[], $2::text[], $3::float8[], $4::bool[]) AS t(u, w, r, x)
    ON CONFLICT (uid) DO UPDATE SET cancelled = line_stats.cancelled OR EXCLUDED.cancelled, w = COALESCE(EXCLUDED.w, line_stats.w),
      ready_at = COALESCE(line_stats.ready_at, EXCLUDED.ready_at), served_at = COALESCE(line_stats.served_at, EXCLUDED.served_at)`, [uids, ws, ready, cancelled])
    .catch(e => console.error('line stats:', e.message));
});

// ---------- routes ----------
export function teamRoutes(app: FastifyInstance): void {
  const q = (req: any) => (req.query || {}) as Record<string, string>;
  const p = (req: any) => (req.params || {}) as Record<string, string>;
  readRoute(app, '/api/team/plan', admin, async (_u, req) => planWeek(monday(isDay(q(req).week) ? q(req).week : await serviceDay())));
  writeRoute(app, '/api/team/plan', admin, (c, u, req) => setPlan(c, u, req.body));
  writeRoute(app, '/api/team/plan/copy', admin, (c, u, req) => copyWeek(c, u, req.body));
  writeRoute(app, '/api/team/shifts', admin, (c, u, req) => saveShift(c, u, req.body));
  readRoute(app, '/api/team/board', clockDesk, async () => board());
  writeRoute(app, '/api/team/clock', clockDesk, (c, u, req) => clockInOut(c, u, req.body));
  readRoute(app, '/api/team/clock', admin, async (_u, req) => clockDay(isDay(q(req).day) ? q(req).day : await serviceDay()));
  writeRoute(app, '/api/team/clock/edit', admin, (c, u, req) => editClock(c, u, req.body));
  writeRoute(app, '/api/team/clock/:id/delete', admin, (c, u, req) => deleteClock(c, u, p(req).id));
  readRoute(app, '/api/team/me', anyone, async u => mine(u));
  readRoute(app, '/api/team/pay', admin, async (_u, req) => payMonth(isMonth(q(req).month) ? q(req).month : (await serviceDay()).slice(0, 7)));
  writeRoute(app, '/api/team/pay/adjust', admin, (c, u, req) => adjustPay(c, u, req.body));
  writeRoute(app, '/api/team/pay/close', admin, (c, u, req) => closePay(c, u, req.body));
  writeRoute(app, '/api/team/advances', admin, (c, u, req) => addAdvance(c, u, req.body));
  writeRoute(app, '/api/team/advances/:id/cancel', admin, (c, u, req) => cancelAdvance(c, u, p(req).id));
  readRoute(app, '/api/team/perf', admin, async (_u, req) => perf(Math.min(365, Math.max(1, Number(q(req).days) || 30))));
}
