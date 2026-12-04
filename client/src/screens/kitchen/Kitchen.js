import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Kitchen and bar display: the same screen for both, each showing only its own items.
// A ticket is one round sent by a waiter. Nouveaux → Accepter → En préparation → Prêt → Prêts (until served).
import { useEffect, useMemo, useRef, useState } from 'react';
import { getStore, logout } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { hm, plural } from '../../lib/format';
import { Avatar, Clock, Icon, cx } from '../../ui/ui';
import './kitchen.css';
/** the station's tickets, one per round of an order */
export function tickets(st, station) {
    const out = [];
    for (const [tid, o] of Object.entries(st.orders || {})) {
        const groups = {};
        for (const l of o.lines) {
            if (l.dest !== station || l.status === 'draft' || l.status === 'served')
                continue;
            (groups[l.round || 'r0'] ||= []).push(l);
        }
        for (const [k, all] of Object.entries(groups)) {
            const live = all.filter(l => l.status !== 'cancelled');
            if (!live.length)
                continue;
            const status = live.some(l => l.status === 'sent') ? 'new' : live.some(l => l.status !== 'ready') ? 'prep' : 'ready';
            const sentAt = live[0].sentAt || o.at;
            out.push({
                id: tid + '|' + k, tid, status, w: o.w, take: o.kind === 'take' || o.kind === 'deliv', qr: live.some(l => !!l.qr), cust: o.cust ? o.cust.name : '',
                sentAt, acceptedAt: live.map(l => l.acceptedAt).find(Boolean) || sentAt, readyAt: live.map(l => l.readyAt).find(Boolean) || Date.now(),
                lines: all.map(l => ({
                    uid: l.uid, id: l.id, name: l.name, qty: l.qty, detail: l.detail || '', note: l.note || '', cancelled: l.status === 'cancelled', unavail: !!l.unavail,
                    req: l.status === 'cancelReq', mgrAdd: !!l.mgrAdd, mgrEdit: !!l.mgrEdit, sent: l.status === 'sent', ready: l.status === 'ready',
                })),
            });
        }
    }
    return out;
}
const label = (t) => (t.take ? 'Commande ' : 'Table ') + t.tid;
const mmss = (secs) => String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0');
// ---- sound: a short two-tone chime when a ticket arrives ----
let audio = null;
function ctx() {
    try {
        audio ||= new AudioContext();
        if (audio.state === 'suspended')
            void audio.resume();
        return audio;
    }
    catch {
        return null;
    }
}
function chime() {
    const a = ctx();
    if (!a || a.state !== 'running')
        return;
    [[880, 0], [1320, 0.16]].forEach(([f, t]) => {
        const o = a.createOscillator(), g = a.createGain(), at = a.currentTime + t;
        o.type = 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
        o.connect(g).connect(a.destination);
        o.start(at);
        o.stop(at + 0.55);
    });
}
export default function Kitchen({ station = 'cuisine' }) {
    const dest = station === 'bar' ? 'bar' : 'cuisine';
    const cu = dest === 'cuisine';
    const st = useAppState();
    const refs = useRefs();
    const now = useNow(1000);
    const store = getStore();
    const me = store.me;
    const [done, setDone] = useState({});
    const [unav, setUnav] = useState({});
    const [sound, setSound] = useState(() => localStorage.getItem('av-kds-sound') !== 'off');
    const [tab, setTab] = useState('new');
    const [flash, setFlash] = useState({});
    const all = useMemo(() => tickets(st, dest), [st, dest]);
    const by = (k) => all.filter(t => t.status === k).sort((a, b) => a.sentAt - b.sentAt);
    const nw = by('new'), pr = by('prep'), rd = by('ready');
    // new tickets: chime and outline them for a few seconds
    const seen = useRef(null);
    useEffect(() => {
        const ids = nw.map(t => t.id);
        if (seen.current) {
            const fresh = ids.filter(id => !seen.current.has(id));
            if (fresh.length) {
                if (sound)
                    chime();
                setFlash(f => { const n = { ...f }; fresh.forEach(id => { n[id] = true; }); return n; });
                setTimeout(() => setFlash(f => { const n = { ...f }; fresh.forEach(id => { delete n[id]; }); return n; }), 6000);
            }
        }
        seen.current = new Set(ids);
    }, [nw.map(t => t.id).join(','), sound]); // eslint-disable-line react-hooks/exhaustive-deps
    // browsers only allow sound after a touch on the page
    useEffect(() => {
        const wake = () => { if (sound)
            ctx(); };
        window.addEventListener('pointerdown', wake);
        return () => window.removeEventListener('pointerdown', wake);
    }, [sound]);
    useEffect(() => { document.title = (nw.length ? '(' + nw.length + ') ' : '') + (cu ? 'Cuisine' : 'Bar') + ' · Au Village'; }, [nw.length, cu]);
    const toggleSound = () => {
        const on = !sound;
        setSound(on);
        try {
            localStorage.setItem('av-kds-sound', on ? 'on' : 'off');
        }
        catch { /* private mode */ }
        if (on) {
            ctx();
            setTimeout(chime, 60);
        }
    };
    const waiterOf = (t) => (t.w ? refs.person(t.w)?.short || '' : '');
    const warned = (t) => (t.w ? (waiterOf(t) || 'Le serveur') + ' est prévenu' : 'le serveur est prévenu');
    const where = cu ? 'en cuisine' : 'au bar';
    const act = (t) => {
        const now = Date.now(), lab = label(t), uids = t.lines.map(l => l.uid);
        if (t.status === 'new') {
            const off = t.lines.filter(l => !l.cancelled && l.sent && unav[l.uid]), offIds = off.map(l => l.uid);
            const okN = t.lines.filter(l => !l.cancelled && !unav[l.uid]).length;
            store.update(d => {
                const o = d.orders[t.tid];
                if (!o)
                    return;
                let n = 0;
                for (const l of o.lines) {
                    if (!uids.includes(l.uid) || l.status !== 'sent')
                        continue;
                    n++;
                    if (offIds.includes(l.uid))
                        Object.assign(l, { status: 'cancelled', unavail: true, reason: 'Indisponible ' + where, by: me.short, cancelledAt: now });
                    else {
                        l.status = 'prep';
                        l.acceptedAt = now;
                    }
                }
                if (!n)
                    return;
                const ev = [{ kind: 'kds', tid: t.tid, text: lab + (okN ? ' acceptée ' : ' renvoyée ') + where }];
                if (off.length) {
                    if (o.bill)
                        o.bill = { ...o.bill, outdated: (o.bill.outdated || 0) + off.length };
                    for (const l of off)
                        d.menu[l.id] = { out: true, at: now, by: me.short, station: dest, name: l.name };
                    d.inbox = (d.inbox || []).concat([{ id: 'u' + now, kind: 'unavail', table: t.tid, to: o.w || null, at: now, status: 'new', station: dest, by: me.short, lines: off.map(l => ({ id: l.id, qty: l.qty, name: l.name, detail: l.detail })) }]);
                    ev.push({ kind: 'kds', tid: t.tid, text: off.map(l => l.qty + ' × ' + l.name).join(', ') + ' indisponible ' + where + ' · ' + lab });
                }
                return ev;
            });
            setUnav(u => { const n = { ...u }; offIds.forEach(id => { delete n[id]; }); return n; });
            if (!off.length)
                toast(lab + ' acceptée · ' + warned(t));
            else
                toast(lab + (okN ? ' acceptée · ' : ' · ') + (off.length > 1 ? off.length + ' articles indisponibles' : '1 article indisponible') + ' · ' + warned(t));
            return;
        }
        if (t.status === 'prep') {
            store.update(d => {
                const o = d.orders[t.tid];
                if (!o)
                    return;
                const ls = o.lines.filter(l => uids.includes(l.uid) && (l.status === 'sent' || l.status === 'prep'));
                if (!ls.length)
                    return;
                for (const l of ls) {
                    l.status = 'ready';
                    l.readyAt = now;
                }
                o.ready = true;
                return { kind: 'kds', tid: t.tid, text: lab + ' prête ' + where };
            });
            setDone(d => { const n = { ...d }; uids.forEach(id => { delete n[id]; }); return n; });
            toast(lab + ' prête · ' + warned(t));
            return;
        }
        store.update(() => ({ kind: 'kds', tid: t.tid, text: 'Serveur rappelé · ' + lab }));
        toast((waiterOf(t) || 'Le serveur') + ' est rappelé pour ' + lab);
    };
    const backOnSale = (id) => {
        const x = st.menu[id], name = x?.name || refs.byId[id]?.name || 'Article';
        store.update(d => { delete d.menu[id]; return { kind: 'menu', text: name + ' remis en vente' }; });
        toast(name + ' remis en vente sur les tablettes');
    };
    const outs = Object.entries(st.menu || {}).filter(([id, x]) => x && x.out && (x.station || refs.destOf(refs.byId[id]?.cat || '')) === dest);
    const cols = [
        { k: 'new', title: 'Nouveaux', sub: 'Touchez ce qui manque', list: nw, empty: 'Aucune nouvelle commande' },
        { k: 'prep', title: 'En préparation', sub: 'Touchez un article pour le cocher', list: pr, empty: 'Rien en préparation' },
        { k: 'ready', title: 'Prêts', sub: 'En attente du serveur', list: rd, empty: 'Rien en attente' },
    ];
    return (_jsxs("div", { className: cx('kds', cu ? 'is-cui' : 'is-bar'), children: [_jsxs("header", { className: "kds-head", children: [_jsx("span", { className: "kds-mark", children: _jsx(Icon, { name: cu ? 'skillet' : 'local_bar' }) }), _jsxs("div", { className: "kds-title", children: [_jsx("h1", { children: cu ? 'Cuisine' : 'Bar' }), _jsx("span", { className: "muted", children: st.settings?.name || 'Au Village' })] }), _jsxs("span", { className: "kds-counts tnum", children: [plural(nw.length, 'nouveau', 'nouveaux'), " \u00B7 ", pr.length, " en pr\u00E9paration \u00B7 ", plural(rd.length, 'prêt', 'prêts')] }), _jsx("div", { className: "grow" }), _jsxs("button", { type: "button", className: "kds-tool", onClick: toggleSound, "aria-pressed": sound, children: [_jsx(Icon, { name: sound ? 'volume_up' : 'volume_off' }), _jsx("span", { className: "kds-tool-text", children: sound ? 'Son activé' : 'Son coupé' })] }), _jsxs("div", { className: "kds-me", children: [_jsx(Avatar, { ini: me.ini }), _jsxs("span", { className: "kds-me-text", children: [_jsx("b", { children: me.name }), _jsx("span", { className: "faint", children: me.role || (cu ? 'Cuisine' : 'Bar') })] })] }), _jsx("button", { type: "button", className: "kds-tool icon-only", onClick: () => void logout(), title: "Se d\u00E9connecter", "aria-label": "Se d\u00E9connecter", children: _jsx(Icon, { name: "logout" }) }), _jsx(Clock, { now: now, className: "kds-clock" })] }), outs.length > 0 && (_jsxs("div", { className: "kds-outs", children: [_jsxs("span", { className: "kds-outs-label", children: [_jsx(Icon, { name: "remove_shopping_cart" }), "Retir\u00E9s de la carte"] }), _jsx("div", { className: "kds-outs-list", children: outs.map(([id, x]) => (_jsxs("button", { type: "button", className: "kds-out", onClick: () => backOnSale(id), "aria-label": 'Remettre en vente : ' + (x.name || refs.byId[id]?.name || id), children: [x.name || refs.byId[id]?.name || id, _jsxs("span", { className: "at", children: ["depuis ", hm(x.at)] }), _jsx(Icon, { name: "close" })] }, id))) }), _jsx("span", { className: "kds-outs-hint", children: "Touchez pour remettre en vente" })] })), _jsx("main", { className: "kds-board", children: cols.map(c => (_jsxs("section", { className: cx('kds-col', 'c-' + c.k, tab === c.k && 'on'), children: [_jsxs("div", { className: "kds-col-head", children: [_jsx("h2", { children: c.title }), _jsx("span", { className: "n tnum", children: c.list.length }), _jsx("span", { className: "sub", children: c.sub })] }), _jsx("div", { className: "kds-col-body scroll", children: c.list.length ? (_jsx("div", { className: "kds-cards", children: c.list.map(t => (_jsx(TicketCard, { t: t, now: now, cu: cu, refs: refs, flash: !!flash[t.id], done: done, unav: unav, onLine: uid => {
                                        if (t.status === 'prep')
                                            setDone(d => ({ ...d, [uid]: !d[uid] }));
                                        else if (t.status === 'new')
                                            setUnav(u => ({ ...u, [uid]: !u[uid] }));
                                    }, onAct: () => act(t) }, t.id))) })) : _jsx("p", { className: "kds-empty", children: c.empty }) })] }, c.k))) }), _jsx("nav", { className: "kds-tabs", role: "tablist", children: cols.map(c => (_jsxs("button", { type: "button", role: "tab", "aria-selected": tab === c.k, className: cx('kds-tab', 'c-' + c.k, tab === c.k && 'on'), onClick: () => setTab(c.k), children: [c.title, _jsx("span", { className: "n tnum", children: c.list.length })] }, c.k))) })] }));
}
function TicketCard({ t, now, cu, refs, flash, done, unav, onLine, onAct }) {
    const ref = t.status === 'ready' ? t.readyAt : t.sentAt;
    const secs = Math.max(0, Math.floor((now - ref) / 1000)), mins = secs / 60;
    const thr = t.status === 'ready' ? [3, 6] : cu ? [12, 20] : [4, 8];
    const lvl = mins < thr[0] ? 'ok' : mins < thr[1] ? 'warn' : 'bad';
    const live = t.lines.filter(l => !l.cancelled);
    const isNew = t.status === 'new', isPrep = t.status === 'prep';
    const ticked = live.filter(l => l.ready || done[l.uid]).length;
    const nOff = isNew ? live.filter(l => unav[l.uid]).length : 0;
    const w = t.w ? refs.person(t.w) : null;
    const zone = refs.zoneOfTable(t.tid);
    const kind = t.take ? 'À emporter' + (t.cust ? ' · ' + t.cust : '') : t.qr ? 'Commande QR' + (zone ? ' · ' + zone : '') : zone;
    const [actLabel, actCls] = isNew
        ? nOff && nOff === live.length ? ['Tout indisponible', 'danger'] : ['Accepter' + (nOff ? ' · ' + nOff + ' indispo.' : ''), 'primary']
        : isPrep ? ['Prêt', 'station'] : ['Rappeler', 'outline'];
    return (_jsxs("article", { className: cx('kds-card', 's-' + t.status, flash && 'flash'), children: [_jsxs("div", { className: "kds-card-head", children: [_jsx("span", { className: "kds-label", children: t.tid }), _jsxs("span", { className: "grow kds-kind", children: [_jsx("b", { className: "ellipsis", children: kind || label(t) }), _jsx("span", { className: "muted ellipsis", children: w ? w.short : 'Client · serveur de zone' })] }), _jsxs("span", { className: cx('kds-timer tnum', lvl), children: [_jsx(Icon, { name: "timer" }), mmss(secs)] })] }), _jsx("div", { className: "kds-lines", children: t.lines.map(l => {
                    const pick = isNew && !l.cancelled && l.sent, off = pick && !!unav[l.uid];
                    const check = isPrep && !l.cancelled, isDone = l.ready || !!done[l.uid];
                    const flag = l.cancelled ? [l.unavail ? 'Indisponible · retiré de la commande' : 'Annulé par le manager · ne pas préparer', 'bad']
                        : off ? ['Le serveur sera prévenu', 'bad']
                            : l.req ? ['Annulation demandée · attendez le manager', 'warn']
                                : l.mgrEdit ? ['Quantité modifiée par le manager', 'warn']
                                    : l.mgrAdd ? ['Ajouté par le manager', 'warn'] : null;
                    return (_jsxs("button", { type: "button", className: cx('kds-line', (l.cancelled || off) && 'struck', check && isDone && 'checked', (pick || check) && 'tap'), disabled: !pick && !check, onClick: () => onLine(l.uid), children: [_jsxs("span", { className: "q tnum", children: [l.qty, "\u00D7"] }), _jsxs("span", { className: "grow kds-line-text", children: [_jsx("span", { className: "name", children: l.name }), l.detail && _jsx("span", { className: "detail", children: l.detail }), l.note && _jsx("span", { className: "note", children: l.note }), flag && _jsx("span", { className: cx('flag', flag[1]), children: flag[0] })] }), pick && _jsxs("span", { className: cx('avail', off && 'off'), children: [_jsx(Icon, { name: off ? 'block' : 'check_circle' }), off ? 'Indisponible' : 'Disponible'] }), check && _jsx("span", { className: cx('tick', isDone && 'on'), children: isDone && _jsx(Icon, { name: "check" }) })] }, l.uid));
                }) }), _jsxs("div", { className: "kds-card-foot", children: [_jsx("span", { className: "grow faint tnum kds-meta", children: isNew ? 'Envoyé à ' + hm(t.sentAt) + (nOff ? ' · ' + nOff + ' retiré' + (nOff > 1 ? 's' : '') : '')
                            : isPrep ? 'Accepté à ' + hm(t.acceptedAt) + ' · ' + ticked + '/' + live.length + ' cochés'
                                : 'Prêt à ' + hm(t.readyAt) + ' · part quand le serveur marque « Servi »' }), _jsx("button", { type: "button", className: cx('kds-act', actCls), onClick: onAct, children: actLabel })] })] }));
}
