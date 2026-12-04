import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Floor plan: zones, tables by status, this waiter's tables and what they owe the cashier.
import { useMemo, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { useSize } from '../../lib/useSize';
import { ago, hm, money, plural } from '../../lib/format';
import { tableTotal } from '../../lib/money';
import { Avatar, Btn, Icon, cx } from '../../ui/ui';
import { alertForMe, lock } from './Tablet';
import { GuestsSheet, InfoSheet, NewTakeawaySheet, UnavailSheet } from './Sheets';
export function Plan({ me, since, go }) {
    const st = useAppState(), refs = useRefs(), now = useNow(15000);
    const [zone, setZone] = useState(() => sessionStorage.getItem('av-zone') || '');
    const [sheet, setSheet] = useState(null);
    const zoneId = refs.zones.some(z => z.id === zone) ? zone : refs.zones[0]?.id || '';
    const pickZone = (id) => { setZone(id); try {
        sessionStorage.setItem('av-zone', id);
    }
    catch { /* ignore */ } };
    const p = refs.person(me) || getStore().me;
    const mine = useMemo(() => Object.keys(st.orders).filter(id => st.orders[id].w === me).map(id => {
        const o = st.orders[id], pending = o.lines.some(l => l.status === 'sent' || l.status === 'prep');
        const pill = o.ready ? ['Prêt à servir', 'ok'] : o.bill ? ['Addition', 'bill'] : pending ? ['En préparation', ''] : o.lines.some(l => l.status !== 'draft') ? ['Servi', 'gray'] : ['Ouverte', 'dashed'];
        return { id, o, pill, rank: o.ready ? 0 : pending ? 1 : o.bill ? 3 : 2 };
    }).sort((a, b) => a.rank - b.rank || a.o.at - b.o.at), [st.orders, me]);
    const billed = mine.filter(x => x.o.bill);
    const inbox = (st.inbox || []).filter(x => x.status === 'new' && alertForMe(x, me)).sort((a, b) => a.at - b.at);
    const tap = (t) => {
        const o = st.orders[t.id];
        if (o && o.w === me)
            return go({ k: 'order', tid: t.id });
        if (o)
            return setSheet({ k: 'info', tid: t.id });
        setSheet({ k: 'guests', tid: t.id });
    };
    const openMine = (id) => { const t = refs.tables.find(x => x.id === id); if (t)
        pickZone(t.zone); go({ k: 'order', tid: id }); };
    return (_jsxs("div", { className: "tab-screen", children: [_jsxs("header", { className: "tab-bar", children: [_jsxs("div", { className: "tab-brand", children: [_jsx("span", { className: "brand-mark", children: "AV" }), _jsx("span", { className: "tab-brand-name", children: "Au Village" })] }), _jsx("nav", { className: "zone-tabs", "aria-label": "Zones", children: refs.zones.map(z => {
                            const ts = refs.tables.filter(t => t.zone === z.id);
                            return (_jsxs("button", { type: "button", className: cx(z.id === zoneId && 'on'), onClick: () => pickZone(z.id), children: [_jsx("span", { children: z.name }), _jsxs("span", { className: "tnum", children: [ts.filter(t => st.orders[t.id]).length, "/", ts.length] })] }, z.id));
                        }) }), _jsx("div", { className: "grow" }), _jsxs("button", { type: "button", className: "tab-me", onClick: () => go({ k: 'profile' }), children: [_jsx(Avatar, { ini: p.ini }), _jsxs("span", { className: "tab-me-text", children: [_jsx("b", { children: p.name }), _jsxs("small", { children: ["Mon profil \u00B7 Connect\u00E9 depuis ", hm(since)] })] })] }), _jsx(Btn, { variant: "outline", icon: "lock", onClick: lock, children: "Verrouiller" })] }), _jsxs("div", { className: "plan", children: [_jsxs("div", { className: "plan-main", children: [refs.zones.length === 0
                                ? _jsxs("div", { className: "plan-empty", children: [_jsx(Icon, { name: "table_restaurant", size: 40 }), _jsx("b", { children: "Aucune table pour l\u2019instant" }), _jsx("span", { children: "Le manager cr\u00E9e les zones et les tables dans le back-office (Salle)." })] })
                                : _jsx(FloorCanvas, { tables: refs.tables.filter(t => t.zone === zoneId), orders: st.orders, me: me, now: now, onTap: tap, ini: id => refs.person(id)?.ini || '?' }), _jsxs("div", { className: "legend", children: [_jsxs("span", { children: [_jsx("i", { className: "sw free" }), "Libre"] }), _jsxs("span", { children: [_jsx("i", { className: "sw mine" }), "Mes tables"] }), _jsxs("span", { children: [_jsx("i", { className: "sw other" }), "Autre serveur"] }), _jsxs("span", { children: [_jsx("i", { className: "sw bill" }), "Addition demand\u00E9e"] }), _jsxs("span", { children: [_jsx("span", { className: "pill ok sm-pill", children: "Pr\u00EAt" }), "\u00C0 servir"] })] })] }), _jsxs("aside", { className: "plan-side", children: [inbox.length > 0 && (_jsxs("div", { className: "inbox", children: [_jsxs("span", { className: "inbox-title", children: [_jsx(Icon, { name: "notifications_active", size: 19 }), "\u00C0 traiter \u00B7 ", inbox.length] }), inbox.map(x => _jsx(InboxRow, { x: x, now: now, onOpen: () => setSheet({ k: 'unav', id: x.id }) }, x.id))] })), _jsxs("div", { className: "side-top", children: [_jsx("div", { className: "side-actions", children: _jsxs("button", { type: "button", className: "side-action", onClick: () => setSheet({ k: 'take' }), children: [_jsx(Icon, { name: "takeout_dining", size: 24 }), "\u00C0 emporter"] }) }), _jsxs("div", { className: "cash-due", children: [_jsxs("span", { className: "cash-label", children: [_jsx(Icon, { name: "payments", size: 19 }), "\u00C0 remettre \u00E0 la caisse"] }), _jsx("span", { className: "cash-amount tnum", children: money(billed.reduce((a, x) => a + tableTotal(x.o), 0)) }), _jsx("span", { className: "faint", children: billed.length ? plural(billed.length, 'addition en attente', 'additions en attente') + ' d’encaissement' : 'Aucune addition en attente' })] })] }), _jsxs("div", { className: "mine-head", children: [_jsx("b", { children: "Mes tables" }), _jsx("span", { className: "faint tnum", children: mine.length })] }), _jsxs("div", { className: "mine-list scroll", children: [mine.map(({ id, o, pill }) => (_jsxs("button", { type: "button", className: "mine-row", onClick: () => openMine(id), children: [_jsx("span", { className: "mine-id", children: id }), _jsxs("span", { className: "grow", children: [_jsx("b", { className: "tnum", children: money(tableTotal(o)) }), _jsx("small", { className: "ellipsis", children: o.kind ? 'À emporter · ' + (o.cust?.name || '') + ' · retrait ' + (o.cust?.when || '') : refs.zoneOfTable(id) + ' · ' + o.g + ' couv. · ' + ago(o.at, now) })] }), _jsx("span", { className: cx('pill', pill[1]), children: pill[0] })] }, id))), !mine.length && _jsx("p", { className: "mine-empty", children: "Touchez une table libre pour commencer." })] })] })] }), sheet?.k === 'guests' && _jsx(GuestsSheet, { tid: sheet.tid, mode: "new", onClose: () => setSheet(null), onPicked: () => { const tid = sheet.tid; setSheet(null); go({ k: 'order', tid }); }, me: me }), sheet?.k === 'info' && _jsx(InfoSheet, { tid: sheet.tid, onClose: () => setSheet(null) }), sheet?.k === 'take' && _jsx(NewTakeawaySheet, { me: me, onClose: () => setSheet(null), onCreated: tid => { setSheet(null); go({ k: 'order', tid }); } }), sheet?.k === 'unav' && _jsx(UnavailSheet, { id: sheet.id, me: me, onClose: () => setSheet(null), onOpen: tid => { setSheet(null); go({ k: 'order', tid }); } })] }));
}
function InboxRow({ x, now, onOpen }) {
    return (_jsxs("div", { className: "inbox-row", children: [_jsx(Icon, { name: "remove_shopping_cart", className: "inbox-ic" }), _jsxs("span", { className: "grow", children: [_jsxs("b", { children: ["Indisponible \u00B7 Table ", x.table] }), _jsxs("small", { className: "ellipsis", children: [x.lines.map(l => l.qty + ' × ' + l.name).join(', '), " \u00B7 ", x.station === 'bar' ? 'bar' : 'cuisine', " \u00B7 ", ago(x.at, now)] })] }), _jsx(Btn, { variant: "primary", size: "sm", onClick: onOpen, children: "Voir" })] }));
}
/** The floor drawn at the prototype's coordinates, scaled to fit the space it has. */
function FloorCanvas({ tables, orders, me, now, onTap, ini }) {
    const [ref, size] = useSize();
    const PAD = 24;
    const cw = Math.max(400, ...tables.map(t => t.x + t.w)) + PAD, ch = Math.max(300, ...tables.map(t => t.y + t.h)) + PAD;
    // fill the width (the plan scrolls if it is taller than the screen); never smaller than a finger can tap
    const scale = size.w ? Math.max(0.6, Math.min(1.3, (size.w - 2) / cw)) : 1;
    return (_jsx("div", { className: "floor", ref: ref, children: _jsx("div", { className: "floor-inner", style: { width: cw * scale, height: ch * scale }, children: _jsx("div", { style: { width: cw, height: ch, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative' }, children: tables.map(t => {
                    const o = orders[t.id], round = t.shape === 'round' || t.shape === 'big';
                    const k = o ? (o.w === me ? (o.bill ? 'bill' : 'mine') : 'other') : 'free';
                    const otherBill = !!(o && o.bill && o.w !== me);
                    const sub1 = o ? money(tableTotal(o)) : t.seats + ' places';
                    const sub2 = o ? (otherBill ? 'Addition' : (t.shape === 'round' ? ago(o.at, now) : o.g + ' couv. · ' + ago(o.at, now))) : '';
                    return (_jsxs("button", { type: "button", className: cx('tbl', k, round && 'round', otherBill && 'other-bill'), style: { left: t.x, top: t.y, width: t.w, height: t.h }, onClick: () => onTap(t), "aria-label": 'Table ' + t.id, children: [_jsx("span", { className: "tbl-id", children: t.id }), _jsx("span", { className: "tbl-sub tnum", children: sub1 }), sub2 && _jsx("span", { className: "tbl-sub2", children: sub2 }), o && o.w === me && o.ready && _jsxs("span", { className: "tbl-ready", children: [_jsx(Icon, { name: "room_service", size: 16 }), "Pr\u00EAt"] }), o && o.w !== me && _jsx("span", { className: "tbl-ini", children: ini(o.w) })] }, t.id));
                }) }) }) }));
}
