import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// The bill shown to the customer at the table.
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { dateFr, fmt, hm, plural } from '../../lib/format';
import { billTotal, billedLines } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import { Btn } from '../../ui/ui';
import { askBill } from './actions';
export function BillView({ tid, go }) {
    const st = useAppState(), refs = useRefs(), now = useNow(30000), store = getStore();
    const o = st.orders[tid];
    const p = refs.person(o.w), title = orderTitle(tid, o);
    const lines = billedLines(o);
    const done = () => { store.update(askBill(tid, 'tablet')); toast(title + ' · encaissez en espèces, puis remettez à la caisse'); go({ k: 'plan' }); };
    return (_jsxs("div", { className: "tab-screen bv", children: [_jsxs("header", { className: "tab-bar", children: [_jsx(Btn, { variant: "soft", icon: "arrow_back", onClick: () => go({ k: 'order', tid }), children: "Commande" }), _jsx("span", { className: "pill gray bv-tag", children: "Vue client" }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "primary", size: "lg", icon: "check", onClick: done, children: "Termin\u00E9" })] }), _jsx("div", { className: "bv-body scroll", children: _jsxs("article", { className: "bv-card", children: [_jsxs("div", { className: "bv-brand", children: [_jsx("span", { className: "brand-mark", children: "AV" }), _jsx("b", { children: st.settings.name || 'Au Village' })] }), _jsxs("div", { className: "bv-meta", children: [_jsxs("b", { children: [title, o.kind ? '' : ' · ' + refs.zoneOfTable(tid)] }), _jsxs("span", { className: "muted", children: [plural(o.g, 'couvert', 'couverts'), " \u00B7 Serveur : ", p?.short || '—'] }), _jsxs("span", { className: "faint tnum", children: [dateFr(now, { day: '2-digit', month: '2-digit', year: 'numeric' }), " \u00B7 ", hm(now)] })] }), _jsxs("div", { className: "bv-lines", children: [lines.map(l => (_jsxs("div", { className: "bv-line", children: [_jsx("span", { className: "bv-q tnum", children: l.qty }), _jsxs("span", { className: "grow", children: [_jsx("span", { children: l.name }), l.detail && _jsx("small", { className: "faint", children: l.detail })] }), _jsx("span", { className: "tnum", children: fmt(l.qty * l.unit) })] }, l.uid))), !!o.fee && _jsxs("div", { className: "bv-line", children: [_jsx("span", { className: "bv-q tnum", children: "1" }), _jsx("span", { className: "grow", children: "Frais de livraison" }), _jsx("span", { className: "tnum", children: fmt(o.fee) })] }), o.discount && _jsxs("div", { className: "bv-line", children: [_jsx("span", { className: "bv-q" }), _jsxs("span", { className: "grow", children: [_jsxs("span", { children: ["Remise ", o.discount.label] }), o.discount.reason && _jsx("small", { className: "faint", children: o.discount.reason })] }), _jsxs("span", { className: "tnum", children: ["\u2212", fmt(o.discount.amount)] })] })] }), _jsxs("div", { className: "bv-total", children: [_jsx("span", { children: "Total \u00E0 payer" }), _jsxs("b", { className: "tnum", children: [fmt(billTotal(o)), " FCFA"] })] }), _jsx("p", { className: "faint bv-foot", children: "Paiement en esp\u00E8ces \u00B7 Merci de votre visite" })] }) })] }));
}
