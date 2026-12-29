// Waiter tablet: sign-in, floor plan, order taking, bill, profile.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getStore, logout } from '../../lib/store';
import { useAppState, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ring, wakeAudio } from '../../lib/chime';
import { askOnTap, clearNotices, syncPush, tabletManifest } from '../../lib/notify';
import { Icon } from '../../ui/ui';
import { orderTitle } from '../../lib/refs';
import { actorOf, decisions } from '../../lib/orderOps';
import type { Alert, Order, State } from '../../lib/types';
import { TabletLogin } from './Login';
import { Plan } from './Plan';
import { OrderScreen } from './OrderScreen';
import { BillView } from './BillView';
import { Profile } from './Profile';
import { dropIfEmpty, markSeen } from './actions';
import './tablet.css';

export type TabletScreen = { k: 'plan' } | { k: 'order'; tid: string } | { k: 'bill'; tid: string; parts?: number } | { k: 'profile' };

export default function Tablet() {
  const store = getStore();
  if (store.anon || !store.me) return <TabletLogin />;
  return <TabletApp me={store.me.id} />;
}

/** a recent sign-in on this device, shown as a shortcut on the sign-in screen */
export function rememberUser(): void {
  const me = getStore().me;
  if (!me) return;
  try {
    const r = JSON.parse(localStorage.getItem('av-recent') || '[]').filter((x: { user: string }) => x.user !== me.user);
    r.unshift({ user: me.user, ini: me.ini, short: me.short });
    localStorage.setItem('av-recent', JSON.stringify(r.slice(0, 6)));
    localStorage.removeItem('av-since-' + me.id);
  } catch { /* private mode */ }
}
export function lock(): void { rememberUser(); void logout(); }

function signedInSince(id: string): number {
  let since = Date.now();
  try {
    const k = 'av-since-' + id, v = Number(localStorage.getItem(k));
    if (v && Date.now() - v < 16 * 3600000) since = v; else localStorage.setItem(k, String(since));
  } catch { /* private mode */ }
  return since;
}

function TabletApp({ me }: { me: string }) {
  const st = useAppState();
  const refs = useRefs();
  const [screen, setScreen] = useState<TabletScreen>({ k: 'plan' });
  const [since] = useState(() => signedInSince(me));
  // calls, bill requests, QR orders, unavailable items and ready dishes: a banner that rings until the waiter taps it
  const [urgent, setUrgent] = useState<string[]>([]);
  const store = getStore();

  useEffect(() => {
    tabletManifest();
    void syncPush();
    // phones play sound only after a touch on the page
    const wake = () => { wakeAudio(); };
    // a click counts as a tap for the phone (a finger's pointerdown does not): it may ask for notifications there
    const tap = () => { wakeAudio(); askOnTap(); };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('click', tap, true);
    return () => { window.removeEventListener('pointerdown', wake); window.removeEventListener('click', tap, true); };
  }, []);
  useEffect(() => {
    if (!urgent.length) return;
    ring();
    let n = 0;
    const t = setInterval(() => { if (++n > 5) clearInterval(t); else ring(); }, 10000);
    return () => clearInterval(t);
  }, [urgent.length]);
  const seenUrgent = () => { setUrgent([]); void clearNotices(); };

  const leave = useCallback((tid: string | null) => { if (tid) store.update(dropIfEmpty(tid, me)); }, [store, me]);
  const go = useCallback((next: TabletScreen) => {
    setScreen(cur => {
      const curTid = cur.k === 'order' ? cur.tid : null, nextTid = next.k === 'order' || next.k === 'bill' ? next.tid : null;
      if (curTid && curTid !== nextTid) leave(curTid);
      return next;
    });
    if (next.k === 'order') { const o = store.state.orders[next.tid]; if (o && o.ready) store.update(markSeen(next.tid)); }
  }, [leave, store]);

  // messages for this waiter when other screens change their tables, and following a table the manager moved
  const prev = useRef<State | null>(null);
  useEffect(() => {
    const a = prev.current, b = st;
    prev.current = st;
    if (!a) return;
    const msgs: string[] = [], alarms: string[] = [];
    const seen: Record<string, string> = {};
    for (const x of a.inbox || []) seen[x.id] = x.status;
    const myShort = refs.person(me)?.short;
    for (const x of b.inbox || []) {
      // one of this waiter's tables cancelled as a whole: it leaves their screen, so say why
      if (x.kind === 'void' && !seen[x.id] && x.to === me) alarms.push((x.title || 'Table ' + x.table) + ' annulée par ' + actorOf(x.till));
      if (x.status === 'new' && !seen[x.id] && alertForMe(x, me, b.orders)) alarms.push(alertText(x));
      // another waiter took the free table this QR order came from
      if (seen[x.id] === 'new' && x.kind === 'qr' && x.status === 'confirmed' && x.by && x.by !== myShort && alertForMe(x, me, a.orders)) msgs.push('Table ' + x.table + ' prise par ' + x.by);
    }
    const title = (k: string, o?: Order) => orderTitle(k, o || b.orders[k] || a.orders[k]);
    const who = (id: string | null) => refs.person(id)?.short || 'un autre serveur';
    for (const k of Object.keys(b.orders)) {
      const x = a.orders[k], y = b.orders[k];
      if (!x || !y) continue;
      // a hand-over this waiter made is already confirmed on their screen
      const passed = !!y.passAt && y.passAt !== x.passAt;
      if (x.w === me && y.w && y.w !== me && !(passed && y.passBy === me)) msgs.push(title(k) + ' confiée à ' + who(y.w) + ' par ' + actorOf(y.mgrTill));
      if (y.w !== me) continue;
      if (x.w && x.w !== me) { msgs.push(title(k) + ' vous est confiée par ' + (passed && y.passBy ? who(y.passBy) : actorOf(y.mgrTill))); continue; }
      if (y.mgrAt && y.mgrAt !== x.mgrAt) { const said = decisions(x, y); msgs.push(said.length ? said.join(', ') + ' · ' + title(k) : title(k) + ' modifiée par ' + actorOf(y.mgrTill)); }
      const fresh = y.lines.filter(l => l.status === 'ready' && !x.lines.some(z => z.uid === l.uid && z.status === 'ready'));
      if (fresh.length) {
        // each dish is ticked on its own in the kitchen: say which ones are ready
        const what = fresh.map(l => (l.qty > 1 ? l.qty + ' × ' : '') + l.name).join(', ');
        alarms.push(title(k) + ' · ' + what + (fresh.length > 1 || fresh[0].qty > 1 ? ' prêts' : ' prêt') + (fresh.every(l => l.dest === 'bar') ? ' au bar' : fresh.some(l => l.dest === 'bar') ? '' : ' en cuisine'));
      }
    }
    // a table the manager moved: the new order says where it came from
    const mv: Record<string, string> = {};
    for (const t of Object.keys(b.orders)) { const o = b.orders[t]; if (o.movedFrom && Date.now() - (o.movedAt || 0) < 120000) mv[o.movedFrom] = t; }
    for (const k of Object.keys(a.orders)) if (a.orders[k].w === me && !b.orders[k] && b.orders[mv[k]] && b.orders[mv[k]].movedBy !== me) msgs.push(title(k, a.orders[k]) + ' déplacée en ' + mv[k] + ' par ' + actorOf(b.orders[mv[k]].mgrTill));
    // a takeaway created offline whose number another tablet took meanwhile: it got the next free number
    const renum: Record<string, string> = {};
    for (const t of Object.keys(b.orders)) { const o = b.orders[t]; if (o.renumFrom && o.w === me && Date.now() - (o.renumAt || 0) < 120000) renum[o.renumFrom] = t; }
    for (const [from, to] of Object.entries(renum)) if (!a.orders[to]) msgs.unshift('Le numéro ' + from + ' était déjà pris sur une autre tablette : votre commande devient ' + to);
    if (alarms.length) setUrgent(u => u.concat(alarms).slice(-5));
    if (msgs.length) toast(msgs[0]);
    setScreen(cur => {
      if (cur.k !== 'order' && cur.k !== 'bill') return cur;
      let tid = cur.tid;
      if (renum[tid] && b.orders[renum[tid]] && (!b.orders[tid] || b.orders[tid].w !== me)) tid = renum[tid];
      else if (!b.orders[tid] && mv[tid] && b.orders[mv[tid]]) tid = mv[tid];
      const o = b.orders[tid];
      if (o && o.w && o.w !== me) return { k: 'plan' };
      if (!o && a.orders[cur.tid]) return { k: 'plan' }; // paid or removed elsewhere
      return tid === cur.tid ? cur : { ...cur, tid };
    });
  }, [st, me, refs]);

  const common = { me, since, go };
  const view: TabletScreen = (screen.k === 'order' || screen.k === 'bill') && !st.orders[screen.tid] ? { k: 'plan' } : screen;
  return (
    <div className="tab-app">
      {urgent.length > 0 && (
        <button type="button" className="tab-alarm" onClick={seenUrgent}>
          <Icon name="notifications_active" size={30} />
          <span className="tab-alarm-text">{urgent.slice().reverse().map((m, i) => <b key={i}>{m}</b>)}</span>
          <span className="tab-alarm-ok">Vu</span>
        </button>
      )}
      {view.k === 'plan' && <Plan {...common} />}
      {view.k === 'order' && <OrderScreen {...common} tid={view.tid} />}
      {view.k === 'bill' && <BillView {...common} tid={view.tid} parts={view.parts} />}
      {view.k === 'profile' && <Profile {...common} />}
    </div>
  );
}

/** an unavailable item goes to its table's waiter; a QR order, a call or a bill request to the table's waiter,
 *  or to every waiter while the table is free. Online orders never reach a tablet. */
export const alertForMe = (x: Alert, me: string, orders: Record<string, Order>): boolean => {
  if (x.kind === 'web' || x.kind === 'void') return false; // online orders are the till's; a cancelled order asks nothing
  if (x.kind === 'unavail') return !x.to || x.to === me;
  const o = orders[x.table];
  return !o || !o.w || o.w === me;
};
export function alertText(x: Alert): string {
  if (x.kind === 'unavail') return (x.station === 'bar' ? 'Bar' : 'Cuisine') + ' : ' + x.lines.map(l => l.qty + ' × ' + l.name).join(', ') + ' indisponible · Table ' + x.table;
  if (x.kind === 'qr') return 'Nouvelle commande QR · Table ' + x.table;
  return x.kind === 'bill' ? 'Table ' + x.table + ' demande l’addition' : 'Table ' + x.table + ' appelle un serveur';
}
