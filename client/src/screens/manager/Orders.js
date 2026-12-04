import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Live orders: every open table, with line changes, cancellations to approve, items to add,
// another waiter or another table. Each change reaches the kitchen, the bar, the tablet and the cashier.
import { useState } from 'react';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { ago, fmt, hm, money, normalize, plural } from '../../lib/format';
import { billTotal } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import { Btn, Chip, Empty, Icon, Seg, Stepper, TextInput, cx } from '../../ui/ui';
import { addItem, decide, lineOp, moveTable, setGuests, setWaiter } from './actions';
const hasReq = (o) => o.lines.some(l => l.status === 'cancelReq');
const FL = { all: () => true, req: hasReq, bill: o => !!o.bill };
function statusOf(o) {
    if (hasReq(o))
        return ['Annulation à valider', 'warn'];
    if (o.bill)
        return ['Addition demandée', 'bill'];
    if (o.lines.some(l => l.status === 'ready'))
        return ['Prêt à servir', 'ok'];
    if (o.lines.some(l => l.status === 'sent' || l.status === 'prep'))
        return ['En préparation', 'gray'];
    if (!o.lines.some(l => l.status !== 'draft'))
        return ['Ouverte', 'dashed'];
    return ['Servi', 'gray'];
}
const PS = {
    draft: ['Brouillon du serveur', 'dashed'], sent: ['Envoyé', 'gray'], prep: ['En préparation', 'gray'], ready: ['Prêt', 'ok'], served: ['Servi', 'gray'],
    cancelReq: ['Annulation demandée', 'warn'], cancelled: ['Annulé', 'bad'], unavail: ['Indisponible', 'bad'],
};
const REASONS = ['Erreur de saisie', 'Le client a changé d’avis', 'Article indisponible', 'Geste commercial'];
export function Orders({ sel, onSel }) {
    const st = useAppState();
    const refs = useRefs();
    const now = useNow(30000);
    const [filter, setFilter] = useState('all');
    const orders = st.orders || {};
    const ids = Object.keys(orders);
    const list = ids.filter(k => FL[filter](orders[k])).sort((x, y) => orders[x].at - orders[y].at);
    const cur = sel && orders[sel] ? sel : null;
    const who = (id) => refs.person(id)?.short || '—';
    return (_jsxs("div", { className: cx('ord', cur && 'has-sel'), children: [_jsxs("aside", { className: "ord-list", children: [_jsx(Seg, { block: true, value: filter, onChange: setFilter, options: [['all', 'Toutes'], ['req', 'À valider'], ['bill', 'Addition']].map(([id, l]) => [id, l + ' · ' + ids.filter(k => FL[id](orders[k])).length]) }), _jsx("div", { className: "ord-rows", children: list.length ? list.map(id => {
                            const o = orders[id], [pl, pc] = statusOf(o), n = o.lines.filter(l => l.status !== 'cancelled' && l.status !== 'draft').reduce((a, l) => a + l.qty, 0);
                            return (_jsxs("button", { type: "button", className: cx('ord-row', id === cur && 'on'), onClick: () => onSel(id), children: [_jsx("span", { className: "lab", children: id }), _jsxs("span", { className: "grow", children: [_jsx("b", { className: "ellipsis", children: o.kind ? (o.kind === 'take' ? 'À emporter' : 'Livraison') + (o.cust ? ' · ' + o.cust.name : '') : refs.zoneOfTable(id) + ' · ' + plural(o.g, 'couvert', 'couverts') }), _jsx("span", { className: "muted small ellipsis", children: (o.w ? who(o.w) : 'Sans serveur') + ' · ' + ago(o.at, now) + ' · ' + n + ' art.' })] }), _jsxs("span", { className: "end", children: [_jsx("b", { className: "tnum", children: money(billTotal(o)) }), _jsx("span", { className: cx('pill', pc), children: pl })] })] }, id));
                        }) : _jsx(Empty, { icon: "receipt_long", children: ids.length ? 'Aucune commande pour ce filtre.' : 'Aucune commande ouverte.' }) })] }), cur ? _jsx(OrderDetail, { tid: cur, o: orders[cur], onBack: () => onSel(null), onMoved: to => onSel(to) }, cur) : (_jsxs("section", { className: "ord-none", children: [_jsx(Icon, { name: "receipt_long" }), list.length ? 'Choisissez une commande.' : 'Les commandes ouvertes apparaissent ici en direct.'] }))] }));
}
function OrderDetail({ tid, o, onBack, onMoved }) {
    const st = useAppState();
    const refs = useRefs();
    const now = useNow(30000);
    const [panel, setPanel] = useState(null);
    const [ask, setAsk] = useState(null);
    const [reason, setReason] = useState('');
    const who = (id) => refs.person(id)?.short || '—';
    const isT = !o.kind;
    const meta = [o.w ? 'Serveur : ' + who(o.w) : 'Sans serveur', isT ? plural(o.g, 'couvert', 'couverts') : o.cust ? o.cust.name + (o.cust.tel ? ' · ' + o.cust.tel : '') : '', 'ouverte à ' + hm(o.at) + ' · ' + ago(o.at, now)].filter(Boolean).join(' · ');
    const re = new RegExp('(^|[^A-Za-z0-9-])' + tid.replace(/[-]/g, '\\-') + '($|[^0-9])');
    const log = (st.log || []).filter(e => e.tid === tid || re.test(e.text || '')).slice(-10).reverse();
    const toggle = (p) => setPanel(cur => (cur === p ? null : p));
    return (_jsxs("section", { className: "ord-detail", children: [_jsxs("button", { type: "button", className: "ord-back", onClick: onBack, children: [_jsx(Icon, { name: "arrow_back" }), "Commandes"] }), _jsxs("div", { className: "card ord-card", children: [_jsxs("div", { className: "ord-head", children: [_jsxs("div", { className: "grow", children: [_jsxs("h2", { children: [orderTitle(tid, o), isT && refs.zoneOfTable(tid) ? ' · ' + refs.zoneOfTable(tid) : ''] }), _jsx("span", { className: "muted", children: meta })] }), _jsxs("div", { className: "ord-total", children: [_jsx("b", { className: "tnum", children: money(billTotal(o)) }), _jsx("span", { className: cx('small', o.bill ? 'bill-ink' : 'faint'), children: o.bill ? (o.bill.outdated ? 'Addition modifiée · à réimprimer' : 'Addition demandée à ' + hm(o.bill.at)) : 'Addition pas encore demandée' })] })] }), _jsxs("div", { className: "ord-tools", children: [_jsx(Btn, { variant: panel === 'add' ? 'primary' : 'outline', size: "sm", icon: "add", onClick: () => toggle('add'), children: "Ajouter un article" }), _jsx(Btn, { variant: panel === 'waiter' ? 'primary' : 'outline', size: "sm", icon: "person", onClick: () => toggle('waiter'), children: "Changer de serveur" }), isT && _jsx(Btn, { variant: panel === 'move' ? 'primary' : 'outline', size: "sm", icon: "swap_horiz", onClick: () => toggle('move'), children: "Changer de table" }), isT && _jsxs("span", { className: "ord-guests", children: [_jsx("span", { className: "muted small", children: "Couverts" }), _jsx(Stepper, { value: o.g, onMinus: () => setGuests(tid, -1), onPlus: () => setGuests(tid, 1) })] })] }), panel === 'waiter' && (_jsxs("div", { className: "ord-panel", children: [_jsx("span", { className: "section-label", children: "Confier la table \u00E0" }), _jsx("div", { className: "chips", children: refs.waiters.filter(p => p.status !== 'suspended').map(p => (_jsx(Chip, { on: p.id === o.w, onClick: () => { setWaiter(tid, p.id, who); setPanel(null); }, children: p.short + (p.id === o.w ? ' · actuel' : '') }, p.id))) })] })), panel === 'move' && isT && (_jsxs("div", { className: "ord-panel", children: [_jsx("span", { className: "section-label", children: "D\u00E9placer vers une table libre" }), refs.zones.map(z => {
                                const free = refs.tables.filter(t => t.zone === z.id && !st.orders[t.id]);
                                return free.length ? (_jsxs("div", { className: "ord-zone", children: [_jsx("span", { className: "muted small", children: z.name }), _jsx("div", { className: "chips", children: free.map(t => _jsx(Chip, { size: "sm", onClick: () => { if (moveTable(tid, t.id))
                                                    onMoved(t.id); }, children: t.id + ' · ' + t.seats + ' pl.' }, t.id)) })] }, z.id)) : null;
                            }), !refs.tables.some(t => !st.orders[t.id]) && _jsx("span", { className: "faint", children: "Aucune table libre." })] })), panel === 'add' && _jsx(AddPanel, { tid: tid }), _jsxs("div", { className: "ord-lines", children: [o.lines.map(l => (_jsx(LineRow, { l: l, o: o, tid: tid, asking: ask?.uid === l.uid ? ask.kind : null, reason: reason, who: who, onAsk: kind => { setAsk({ uid: l.uid, kind }); setReason(''); }, onReason: setReason, onCancelAsk: () => { setAsk(null); setReason(''); }, onConfirm: () => { if (ask && reason) {
                                    lineOp(tid, l.uid, ask.kind, reason);
                                    setAsk(null);
                                    setReason('');
                                } } }, l.uid))), !o.lines.length && _jsx(Empty, { icon: "restaurant", children: "Aucun article pour l\u2019instant." })] })] }), _jsxs("div", { className: "card ord-log", children: [_jsx("div", { className: "card-head", children: _jsx("h3", { children: "Historique de la table" }) }), log.length ? log.map((e, i) => (_jsxs("div", { className: "log-row", children: [_jsx("span", { className: "faint tnum", children: hm(e.at) }), _jsx("span", { className: "grow", children: e.text }), _jsx("span", { className: "faint small", children: e.who || '' })] }, i))) : _jsx(Empty, { children: "Rien pour l\u2019instant." })] })] }));
}
function LineRow({ l, o, tid, asking, reason, who, onAsk, onReason, onCancelAsk, onConfirm }) {
    const [pl, pc] = PS[l.status === 'cancelled' && l.unavail ? 'unavail' : l.status] || PS.sent;
    const can = ['sent', 'prep', 'ready', 'served'].includes(l.status), gone = l.status === 'cancelled';
    const sub = [l.detail, l.note && '« ' + l.note + ' »', gone && l.reason ? l.reason + (l.by ? ' · ' + l.by : '') : '', l.mgrAdd && !gone ? 'Ajouté par le manager' : ''].filter(Boolean).join(' · ');
    return (_jsxs("div", { className: cx('ord-line', gone && 'gone', l.status === 'draft' && 'draft', asking && 'asking'), children: [_jsxs("div", { className: "ord-line-main", children: [_jsx("i", { className: cx('dot', l.dest === 'bar' ? 'bar' : 'cui') }), can ? (_jsxs("span", { className: "ord-qty", children: [_jsx("button", { type: "button", className: "icon-btn", "aria-label": 'Retirer un ' + l.name, onClick: () => onAsk(l.qty > 1 ? 'minus' : 'remove'), children: _jsx(Icon, { name: "remove" }) }), _jsx("b", { className: "tnum", children: l.qty }), _jsx("button", { type: "button", className: "icon-btn", "aria-label": 'Ajouter un ' + l.name, onClick: () => lineOp(tid, l.uid, 'plus'), children: _jsx(Icon, { name: "add" }) })] })) : _jsxs("span", { className: "ord-qty static tnum", children: [l.qty, " \u00D7"] }), _jsxs("span", { className: "grow ord-line-text", children: [_jsx("b", { children: l.name }), sub && _jsx("span", { className: "muted small", children: sub })] }), _jsx("span", { className: cx('pill', pc), children: pl }), _jsx("span", { className: "tnum ord-line-total", children: gone ? '—' : fmt(l.qty * l.unit) + ' F' }), can && _jsx("button", { type: "button", className: "icon-btn plain", "aria-label": 'Retirer ' + l.name, title: "Retirer de la commande", onClick: () => onAsk('remove'), children: _jsx(Icon, { name: "delete" }) })] }), l.status === 'cancelReq' && (_jsxs("div", { className: "ord-req", children: [_jsxs("span", { className: "grow small", children: ["Demand\u00E9e par ", who(o.w), l.reqAt ? ' à ' + hm(l.reqAt) : '', " \u00B7 ", l.reason || ''] }), _jsx(Btn, { variant: "outline", size: "sm", onClick: () => decide(tid, l.uid, false, who), children: "Refuser" }), _jsx(Btn, { variant: "danger", size: "sm", onClick: () => decide(tid, l.uid, true, who), children: "Accepter l\u2019annulation" })] })), asking && (_jsxs("div", { className: "ord-ask", children: [_jsxs("span", { className: "small", children: [_jsx("b", { children: asking === 'minus' ? 'Retirer 1 × ' + l.name : 'Retirer ' + l.qty + ' × ' + l.name }), l.status === 'served' ? ' · déjà servi, compté en perte' : '', " \u00B7 choisissez le motif"] }), _jsx("div", { className: "chips", children: REASONS.map(r => _jsx(Chip, { size: "sm", on: reason === r, onClick: () => onReason(r), children: r }, r)) }), _jsxs("div", { className: "ord-ask-btns", children: [_jsx(Btn, { variant: "ghost", size: "sm", onClick: onCancelAsk, children: "Annuler" }), _jsx(Btn, { variant: "danger", size: "sm", disabled: !reason, onClick: onConfirm, children: "Retirer" })] })] }))] }));
}
function AddPanel({ tid }) {
    const st = useAppState();
    const refs = useRefs();
    const [q, setQ] = useState('');
    const [it, setIt] = useState(null);
    const [sel, setSel] = useState({});
    const nq = normalize(q.trim());
    const res = nq ? refs.items.filter(i => normalize(i.name).includes(nq)).slice(0, 12) : refs.items.slice(0, 12);
    const out = (id) => !!(st.menu[id] && st.menu[id].out);
    const dest = (i) => refs.destOf(i.cat);
    if (it) {
        const rq = it.groups.map((g, gi) => [g, gi]).filter(([g]) => g.req), missing = rq.filter(([, gi]) => sel[gi] == null);
        let unit = it.price;
        const parts = [];
        rq.forEach(([g, gi]) => { if (g.variant && sel[gi] != null)
            unit = g.choices[sel[gi]][1]; });
        rq.forEach(([g, gi]) => { if (sel[gi] == null)
            return; const c = g.choices[sel[gi]]; parts.push(c[0]); if (!g.variant)
            unit += c[1]; });
        return (_jsxs("div", { className: "ord-panel", children: [_jsxs("div", { className: "kv", children: [_jsx("b", { children: it.name }), _jsx(Btn, { variant: "ghost", size: "sm", icon: "arrow_back", onClick: () => { setIt(null); setSel({}); }, children: "Autre article" })] }), rq.map(([g, gi]) => (_jsxs("div", { className: "ord-zone", children: [_jsx("span", { className: "muted small", children: g.label }), _jsx("div", { className: "chips", children: g.choices.map((c, ci) => _jsx(Chip, { size: "sm", on: sel[gi] === ci, onClick: () => setSel({ ...sel, [gi]: ci }), children: c[0] + (g.variant ? ' · ' + fmt(c[1]) : c[1] ? ' +' + fmt(c[1]) : '') }, ci)) })] }, gi))), _jsx(Btn, { variant: "primary", size: "md", disabled: missing.length > 0, onClick: () => { addItem(tid, it, dest(it), parts.join(' · '), unit); setIt(null); setSel({}); }, children: missing.length ? 'Choisir : ' + missing.map(([g]) => g.label.toLowerCase()).join(', ') : 'Ajouter · ' + money(unit) })] }));
    }
    return (_jsxs("div", { className: "ord-panel", children: [_jsx(TextInput, { size: "sm", value: q, onChange: e => setQ(e.target.value), placeholder: "Chercher un plat ou une boisson", autoFocus: true }), _jsxs("div", { className: "ord-results", children: [res.map(i => (_jsxs("button", { type: "button", className: cx('ord-res', out(i.id) && 'out'), disabled: out(i.id), onClick: () => (i.groups.some(g => g.req) ? (setIt(i), setSel({})) : addItem(tid, i, dest(i), '', i.price)), children: [_jsx("i", { className: cx('dot', dest(i) === 'bar' ? 'bar' : 'cui') }), _jsxs("span", { className: "grow ellipsis", children: [i.name, out(i.id) ? ' · épuisé' : ''] }), _jsx("span", { className: "tnum muted", children: (i.groups.some(g => g.variant) ? 'dès ' : '') + money(i.price) })] }, i.id))), !res.length && _jsx("span", { className: "faint", children: "Aucun article ne correspond." })] })] }));
}
