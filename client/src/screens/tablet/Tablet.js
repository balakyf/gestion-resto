import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Waiter tablet: sign-in, floor plan, order taking, bill, profile.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getStore, logout } from '../../lib/store';
import { useAppState, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { orderTitle } from '../../lib/refs';
import { TabletLogin } from './Login';
import { Plan } from './Plan';
import { OrderScreen } from './OrderScreen';
import { BillView } from './BillView';
import { Profile } from './Profile';
import { dropIfEmpty, markSeen } from './actions';
import './tablet.css';
export default function Tablet() {
    const store = getStore();
    if (store.anon || !store.me)
        return _jsx(TabletLogin, {});
    return _jsx(TabletApp, { me: store.me.id });
}
/** a recent sign-in on this device, shown as a shortcut on the sign-in screen */
export function rememberUser() {
    const me = getStore().me;
    if (!me)
        return;
    try {
        const r = JSON.parse(localStorage.getItem('av-recent') || '[]').filter((x) => x.user !== me.user);
        r.unshift({ user: me.user, ini: me.ini, short: me.short });
        localStorage.setItem('av-recent', JSON.stringify(r.slice(0, 6)));
        localStorage.removeItem('av-since-' + me.id);
    }
    catch { /* private mode */ }
}
export function lock() { rememberUser(); void logout(); }
function signedInSince(id) {
    let since = Date.now();
    try {
        const k = 'av-since-' + id, v = Number(localStorage.getItem(k));
        if (v && Date.now() - v < 16 * 3600000)
            since = v;
        else
            localStorage.setItem(k, String(since));
    }
    catch { /* private mode */ }
    return since;
}
function TabletApp({ me }) {
    const st = useAppState();
    const refs = useRefs();
    const [screen, setScreen] = useState({ k: 'plan' });
    const [since] = useState(() => signedInSince(me));
    const store = getStore();
    const leave = useCallback((tid) => { if (tid)
        store.update(dropIfEmpty(tid, me)); }, [store, me]);
    const go = useCallback((next) => {
        setScreen(cur => {
            const curTid = cur.k === 'order' ? cur.tid : null, nextTid = next.k === 'order' || next.k === 'bill' ? next.tid : null;
            if (curTid && curTid !== nextTid)
                leave(curTid);
            return next;
        });
        if (next.k === 'order') {
            const o = store.state.orders[next.tid];
            if (o && o.ready)
                store.update(markSeen(next.tid));
        }
    }, [leave, store]);
    // messages for this waiter when other screens change their tables, and following a table the manager moved
    const prev = useRef(null);
    useEffect(() => {
        const a = prev.current, b = st;
        prev.current = st;
        if (!a)
            return;
        const msgs = [];
        const seen = {};
        for (const x of a.inbox || [])
            seen[x.id] = x.status;
        for (const x of b.inbox || [])
            if (x.status === 'new' && !seen[x.id] && alertForMe(x, me))
                msgs.push(alertText(x));
        const title = (k, o) => orderTitle(k, o || b.orders[k] || a.orders[k]);
        const who = (id) => refs.person(id)?.short || 'un autre serveur';
        for (const k of Object.keys(b.orders)) {
            const x = a.orders[k], y = b.orders[k];
            if (!x || !y)
                continue;
            if (x.w === me && y.w && y.w !== me)
                msgs.push(title(k) + ' confiée à ' + who(y.w) + ' par le manager');
            if (y.w !== me)
                continue;
            if (x.w && x.w !== me) {
                msgs.push(title(k) + ' vous est confiée par le manager');
                continue;
            }
            if (y.mgrAt && y.mgrAt !== x.mgrAt)
                msgs.push(title(k) + ' modifiée par le manager');
            const fresh = y.lines.filter(l => l.status === 'ready' && !x.lines.some(z => z.uid === l.uid && z.status === 'ready'));
            if (fresh.length)
                msgs.push(title(k) + ' · ' + (fresh.some(l => l.dest === 'bar') ? 'boissons prêtes au bar' : 'plats prêts en cuisine'));
        }
        // a table the manager moved: the new order says where it came from
        const mv = {};
        for (const t of Object.keys(b.orders)) {
            const o = b.orders[t];
            if (o.movedFrom && Date.now() - (o.movedAt || 0) < 120000)
                mv[o.movedFrom] = t;
        }
        for (const k of Object.keys(a.orders))
            if (a.orders[k].w === me && !b.orders[k] && b.orders[mv[k]])
                msgs.push(title(k, a.orders[k]) + ' déplacée en ' + mv[k] + ' par le manager');
        if (msgs.length)
            toast(msgs[0]);
        setScreen(cur => {
            if (cur.k !== 'order' && cur.k !== 'bill')
                return cur;
            let tid = cur.tid;
            if (!b.orders[tid] && mv[tid] && b.orders[mv[tid]])
                tid = mv[tid];
            const o = b.orders[tid];
            if (o && o.w && o.w !== me)
                return { k: 'plan' };
            if (!o && a.orders[cur.tid])
                return { k: 'plan' }; // paid or removed elsewhere
            return tid === cur.tid ? cur : { ...cur, tid };
        });
    }, [st, me, refs]);
    const common = { me, since, go };
    const view = (screen.k === 'order' || screen.k === 'bill') && !st.orders[screen.tid] ? { k: 'plan' } : screen;
    return (_jsxs("div", { className: "tab-app", children: [view.k === 'plan' && _jsx(Plan, { ...common }), view.k === 'order' && _jsx(OrderScreen, { ...common, tid: view.tid }), view.k === 'bill' && _jsx(BillView, { ...common, tid: view.tid }), view.k === 'profile' && _jsx(Profile, { ...common })] }));
}
export const alertForMe = (x, me) => x.kind === 'unavail' && (!x.to || x.to === me);
export function alertText(x) {
    if (x.kind === 'unavail')
        return (x.station === 'bar' ? 'Bar' : 'Cuisine') + ' : ' + x.lines.map(l => l.qty + ' × ' + l.name).join(', ') + ' indisponible · Table ' + x.table;
    return x.kind === 'bill' ? 'Table ' + x.table + ' demande l’addition' : 'Table ' + x.table + ' appelle un serveur';
}
