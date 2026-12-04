import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Taking an order: categories, items, the ticket being built and what was already sent.
import { useMemo, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ago, fmt, hm, money, normalize, plural } from '../../lib/format';
import { hasVariant, tableTotal } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import { Btn, Icon, cx } from '../../ui/ui';
import { addLine, bumpLine, makeLine, markServed, sendDrafts } from './actions';
import { alertForMe } from './Tablet';
import { BillSheet, CancelSheet, GuestsSheet, LineSheet, OptionsSheet } from './Sheets';
const STATUS = {
    sent: ['Envoyé', 'dashed'], prep: ['En préparation', ''], ready: ['Prêt', 'ok'], served: ['Servi', 'plain'],
    cancelReq: ['Annulation demandée', 'bad'], cancelled: ['Annulé', 'bad-plain'], unavail: ['Indisponible', 'bad'],
};
export function OrderScreen({ me, tid, go }) {
    const st = useAppState(), refs = useRefs(), now = useNow(15000), store = getStore();
    const o = st.orders[tid];
    const [cat, setCat] = useState(() => sessionStorage.getItem('av-cat') || '');
    const [q, setQ] = useState('');
    const [sheet, setSheet] = useState(null);
    const [ticketOpen, setTicketOpen] = useState(false);
    const pickCat = (id) => { setCat(id); setQ(''); try {
        sessionStorage.setItem('av-cat', id);
    }
    catch { /* ignore */ } };
    const cur = refs.cats.find(c => c.id === cat) || refs.cats[0];
    const title = orderTitle(tid, o);
    const inboxN = (st.inbox || []).filter(x => x.status === 'new' && alertForMe(x, me)).length;
    const drafts = o.lines.filter(l => l.status === 'draft');
    const sent = o.lines.filter(l => l.status !== 'draft');
    const qtyBy = {}, catN = {};
    for (const l of drafts) {
        qtyBy[l.id] = (qtyBy[l.id] || 0) + l.qty;
        const c = refs.byId[l.id]?.cat;
        if (c)
            catN[c] = (catN[c] || 0) + l.qty;
    }
    const nq = normalize(q.trim());
    const list = useMemo(() => nq ? refs.items.filter(i => normalize(i.name).includes(nq)) : cur ? refs.items.filter(i => i.cat === cur.id) : [], [nq, refs.items, cur]);
    const photos = refs.items.some(i => i.photo);
    const dC = drafts.filter(l => l.dest === 'cuisine'), dB = drafts.filter(l => l.dest === 'bar');
    const nC = dC.reduce((a, l) => a + l.qty, 0), nB = dB.reduce((a, l) => a + l.qty, 0);
    const sendSub = [nC ? nC + ' en cuisine' : '', nB ? nB + ' au bar' : ''].filter(Boolean).join(' · ');
    const tapItem = (it) => {
        const out = st.menu?.[it.id];
        if (out && out.out)
            return toast(it.name + ' épuisé · signalé ' + (out.station === 'bar' ? 'par le bar' : 'par la cuisine') + ' à ' + hm(out.at));
        if (it.groups.length)
            return setSheet({ k: 'options', id: it.id });
        store.update(addLine(tid, makeLine(it, refs.destOf(it.cat), 1, '', it.price, '')));
    };
    const send = () => {
        if (!drafts.length)
            return;
        store.update(sendDrafts(tid, drafts.map(l => l.uid), title));
        toast(title + ' envoyée · ' + [nC ? nC + ' en cuisine' : '', nB ? nB + ' au bar' : ''].filter(Boolean).join(', '));
        go({ k: 'plan' });
    };
    const meta = o.kind
        ? [o.cust?.name, o.kind === 'take' ? 'retrait ' + (o.cust?.when || '') : o.cust?.addr, o.cust?.tel].filter(Boolean).join(' · ')
        : refs.zoneOfTable(tid) + ' · ouverte à ' + hm(o.at) + ' · ' + ago(o.at, now);
    const cats = (dest) => refs.cats.filter(c => c.dest === dest);
    const total = tableTotal(o);
    const ticket = (_jsxs(_Fragment, { children: [_jsxs("div", { className: "tk-scroll scroll", children: [o.bill && (_jsxs("div", { className: "tk-bill", children: [_jsx(Icon, { name: "receipt_long", size: 19 }), o.bill.outdated ? 'Addition du ' + hm(o.bill.at) + ' dépassée · la commande a changé depuis. Redemandez l’addition pour la mettre à jour.' : 'Addition demandée à ' + hm(o.bill.at) + (o.bill.mode === 'print' ? ' · imprimée à la caisse' : ' · présentée sur la tablette')] })), sent.length > 0 && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "tk-head", children: [_jsx("span", { className: "tk-label faint", children: "D\u00E9j\u00E0 envoy\u00E9" }), sent.some(l => l.status === 'ready') && _jsx(Btn, { variant: "outline", size: "sm", icon: "done_all", className: "served-btn", onClick: () => store.update(markServed(tid)), children: "Marquer servi" })] }), sent.map(l => _jsx(SentLine, { l: l, onClick: () => setSheet({ k: 'cancel', uid: l.uid }) }, l.uid))] })), _jsxs("div", { className: "tk-head", children: [_jsx("span", { className: "tk-label", children: "\u00C0 envoyer" }), _jsx("span", { className: "faint tnum", children: drafts.length ? plural(nC + nB, 'article', 'articles') : '' })] }), !drafts.length && _jsx("p", { className: "tk-empty", children: "Touchez un article pour l\u2019ajouter." }), dC.length > 0 && _jsx(DraftGroup, { dest: "cuisine", lines: dC, tid: tid, onEdit: uid => setSheet({ k: 'line', uid }) }), dB.length > 0 && _jsx(DraftGroup, { dest: "bar", lines: dB, tid: tid, onEdit: uid => setSheet({ k: 'line', uid }) })] }), _jsxs("div", { className: "tk-foot", children: [_jsxs("div", { className: "kv", children: [_jsx("span", { className: "muted", children: o.kind ? (o.fee ? 'Total · livraison ' + money(o.fee) + ' incluse' : 'Total') : 'Total table' }), _jsx("span", { className: "tk-total tnum", children: money(total) })] }), _jsxs("button", { type: "button", className: cx('send-btn', drafts.length > 0 && 'on'), onClick: send, disabled: !drafts.length, children: [_jsxs("span", { className: "send-l", children: [_jsx(Icon, { name: "send", size: 23 }), drafts.length ? 'Envoyer' : 'Rien à envoyer'] }), _jsx("span", { className: "send-sub", children: sendSub })] })] })] }));
    return (_jsxs("div", { className: "tab-screen", children: [_jsxs("header", { className: "tab-bar", children: [_jsxs(Btn, { variant: "soft", icon: "arrow_back", onClick: () => go({ k: 'plan' }), children: ["Plan", inboxN > 0 && _jsx("span", { className: "badge", children: inboxN })] }), _jsxs("div", { className: "ord-title", children: [_jsx("h1", { children: title }), _jsx("span", { className: "muted ellipsis", children: meta })] }), !o.kind && _jsxs("button", { type: "button", className: "guests-btn", onClick: () => setSheet({ k: 'guests' }), children: [_jsx(Icon, { name: "group", size: 20 }), plural(o.g, 'couvert', 'couverts')] }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "outline", icon: "receipt_long", className: "bill-btn", onClick: () => setSheet({ k: 'bill' }), children: "Addition" })] }), _jsxs("div", { className: "ord", children: [_jsxs("nav", { className: "ord-cats", children: [_jsxs("div", { className: "search", children: [_jsx(Icon, { name: "search", size: 21 }), _jsx("input", { value: q, onChange: e => setQ(e.target.value), placeholder: "Rechercher", "aria-label": "Rechercher un article" }), q && _jsx("button", { type: "button", className: "icon-btn plain", onClick: () => setQ(''), "aria-label": "Effacer", children: _jsx(Icon, { name: "close", size: 18 }) })] }), ['cuisine', 'bar'].map(dest => cats(dest).length > 0 && (_jsxs("div", { className: "cat-group", children: [_jsxs("span", { className: cx('cat-dest', dest), children: [_jsx("span", { className: cx('dot', dest === 'cuisine' ? 'cui' : 'bar') }), dest === 'cuisine' ? 'Cuisine' : 'Bar'] }), cats(dest).map(c => (_jsxs("button", { type: "button", className: cx('cat', !nq && cur && c.id === cur.id && 'on', dest), onClick: () => pickCat(c.id), children: [_jsx("span", { className: "ellipsis", children: c.name }), catN[c.id] ? _jsx("span", { className: "tnum", children: catN[c.id] }) : null] }, c.id)))] }, dest)))] }), _jsxs("section", { className: "ord-grid", children: [_jsxs("div", { className: "grid-head", children: [_jsx("h2", { children: nq ? 'Résultats' : cur?.name || 'Carte' }), !nq && cur && _jsxs("span", { className: cx('pill', cur.dest === 'cuisine' ? 'cui' : 'bar'), children: [_jsx(Icon, { name: cur.dest === 'cuisine' ? 'skillet' : 'local_bar', size: 17 }), cur.dest === 'cuisine' ? 'Part en cuisine' : 'Part au bar'] })] }), _jsxs("div", { className: "items scroll", children: [_jsx("div", { className: cx('item-grid', photos && 'photos'), children: list.map(it => {
                                            const out = st.menu?.[it.id]?.out, dest = refs.destOf(it.cat);
                                            return (_jsxs("button", { type: "button", className: cx('item', out && 'out', dest), onClick: () => tapItem(it), children: [photos && (it.photo ? _jsx("span", { className: "item-ph", style: { backgroundImage: `url("${it.photo}")` } }) : _jsx("span", { className: cx('item-ph', 'none', dest), children: _jsx(Icon, { name: dest === 'bar' ? 'local_bar' : 'restaurant', size: 26 }) })), _jsxs("span", { className: "item-body", children: [_jsx("span", { className: "item-name", children: it.name }), _jsxs("span", { className: "item-foot", children: [_jsx("span", { className: "tnum", children: (hasVariant(it) ? 'dès ' : '') + money(it.price) }), it.groups.length > 0 && _jsxs("span", { className: "item-opt", children: [_jsx(Icon, { name: "tune", size: 16 }), "Options"] })] })] }), out && _jsxs("span", { className: "item-out", children: [_jsx(Icon, { name: "block", size: 16 }), "\u00C9puis\u00E9"] }), qtyBy[it.id] ? _jsx("span", { className: "item-qty tnum", children: qtyBy[it.id] }) : null] }, it.id));
                                        }) }), !list.length && _jsx("p", { className: "faint", style: { margin: '24px 0' }, children: refs.items.length ? 'Aucun article ne correspond.' : 'La carte est vide : le manager l’ajoute dans le back-office (Carte & prix).' })] })] }), _jsxs("aside", { className: cx('ord-ticket', ticketOpen && 'open'), children: [_jsxs("div", { className: "tk-drawer-head", children: [_jsx("b", { children: title }), _jsx("button", { type: "button", className: "icon-btn", onClick: () => setTicketOpen(false), "aria-label": "Fermer", children: _jsx(Icon, { name: "close" }) })] }), ticket] }), ticketOpen && _jsx("div", { className: "tk-scrim", onClick: () => setTicketOpen(false) }), _jsxs("div", { className: "ord-dock", children: [_jsxs("button", { type: "button", className: "dock-ticket", onClick: () => setTicketOpen(true), children: [_jsx(Icon, { name: "receipt" }), _jsxs("span", { className: "grow", children: [_jsx("b", { children: drafts.length ? plural(nC + nB, 'article à envoyer', 'articles à envoyer') : 'Commande' }), _jsx("small", { className: "tnum", children: money(total) })] }), _jsx(Icon, { name: "expand_less" })] }), _jsxs("button", { type: "button", className: cx('send-btn', 'compact', drafts.length > 0 && 'on'), onClick: send, disabled: !drafts.length, children: [_jsx(Icon, { name: "send", size: 22 }), "Envoyer"] })] })] }), sheet?.k === 'options' && refs.byId[sheet.id] && _jsx(OptionsSheet, { item: refs.byId[sheet.id], onClose: () => setSheet(null), onAdd: (qty, detail, unit, note) => {
                    const it = refs.byId[sheet.id];
                    store.update(addLine(tid, makeLine(it, refs.destOf(it.cat), qty, detail, unit, note)));
                    setSheet(null);
                } }), sheet?.k === 'line' && _jsx(LineSheet, { tid: tid, uid: sheet.uid, onClose: () => setSheet(null) }), sheet?.k === 'guests' && _jsx(GuestsSheet, { tid: tid, mode: "edit", me: me, onClose: () => setSheet(null), onPicked: () => setSheet(null) }), sheet?.k === 'cancel' && _jsx(CancelSheet, { tid: tid, uid: sheet.uid, onClose: () => setSheet(null) }), sheet?.k === 'bill' && _jsx(BillSheet, { tid: tid, onClose: () => setSheet(null), onPrinted: () => { setSheet(null); go({ k: 'plan' }); }, onShow: () => { setSheet(null); go({ k: 'bill', tid }); } })] }));
}
function SentLine({ l, onClick }) {
    const [label, cls] = STATUS[l.status === 'cancelled' && l.unavail ? 'unavail' : l.status] || STATUS.sent;
    const sub = [l.detail, l.note && '« ' + l.note + ' »'].filter(Boolean).join(' · ');
    const dim = l.status === 'served' || l.status === 'cancelled';
    return (_jsxs("button", { type: "button", className: "sent-line", onClick: onClick, children: [_jsx("span", { className: cx('dot', l.dest === 'cuisine' ? 'cui' : 'bar') }), _jsxs("span", { className: "grow", children: [_jsxs("span", { className: cx('sl-name', dim && 'dim', l.status === 'cancelled' && 'strike'), children: [l.qty, " \u00D7 ", l.name] }), sub && _jsx("small", { children: sub })] }), _jsx("span", { className: cx('pill', 'sl-pill', cls), children: label })] }));
}
function DraftGroup({ dest, lines, tid, onEdit }) {
    const store = getStore();
    return (_jsxs("div", { className: "draft-group", children: [_jsxs("span", { className: cx('cat-dest', dest), children: [_jsx("span", { className: cx('dot', dest === 'cuisine' ? 'cui' : 'bar') }), dest === 'cuisine' ? 'Cuisine' : 'Bar'] }), lines.map(l => (_jsxs("div", { className: "draft", children: [_jsxs("div", { className: "qty-box", children: [_jsx("button", { type: "button", onClick: () => store.update(bumpLine(tid, l.uid, -1)), "aria-label": "Un de moins", children: _jsx(Icon, { name: "remove", size: 20 }) }), _jsx("span", { className: "tnum", children: l.qty }), _jsx("button", { type: "button", onClick: () => store.update(bumpLine(tid, l.uid, 1)), "aria-label": "Un de plus", children: _jsx(Icon, { name: "add", size: 20 }) })] }), _jsxs("button", { type: "button", className: "draft-txt", onClick: () => onEdit(l.uid), children: [_jsx("b", { children: l.name }), l.detail && _jsx("small", { className: "muted", children: l.detail }), l.note ? _jsxs("small", { className: cx('note', dest), children: ["\u00AB ", l.note, " \u00BB"] }) : _jsxs("small", { className: "faint add-note", children: [_jsx(Icon, { name: "edit_note", size: 15 }), "Note"] })] }), _jsx("span", { className: "tnum draft-total", children: fmt(l.qty * l.unit) })] }, l.uid)))] }));
}
