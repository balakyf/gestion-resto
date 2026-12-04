import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Dashboard: the current till's real sales, cancellations to approve, alerts, best sellers.
import { useMemo, useState } from 'react';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { fmt, hm, money, plural } from '../../lib/format';
import { billTotal } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import { Btn, Empty, Icon, cx } from '../../ui/ui';
import { decide } from './actions';
export function approvalsOf(st) {
    const out = [];
    for (const [tid, o] of Object.entries(st.orders || {}))
        for (const l of o.lines)
            if (l.status === 'cancelReq')
                out.push({ tid, o, l });
    return out.sort((x, y) => (x.l.reqAt || 0) - (y.l.reqAt || 0));
}
const destTot = (b, d) => (b.lines || []).filter(l => (l.dest === 'bar' ? 'bar' : 'cuisine') === d).reduce((a, l) => a + l.qty * l.unit, 0);
const SL = { sent: 'pas encore accepté', prep: 'en préparation', ready: 'prêt, pas encore servi', served: 'déjà servi' };
export function Dashboard({ onOpenOrder }) {
    const st = useAppState();
    const refs = useRefs();
    const now = useNow(30000);
    const shift = st.shift;
    const who = (id) => refs.person(id)?.short || '—';
    const all = (st.paid || []).filter(b => !shift || b.shiftId == null || b.shiftId === shift.id);
    const paid = all.filter(b => b.status !== 'cancelled'), canc = all.filter(b => b.status === 'cancelled');
    const ca = paid.reduce((a, b) => a + (b.total || 0), 0), cui = paid.reduce((a, b) => a + destTot(b, 'cuisine'), 0), bar = paid.reduce((a, b) => a + destTot(b, 'bar'), 0);
    const covers = paid.reduce((a, b) => a + (Number(b.g) || 0), 0);
    const pend = Object.values(st.orders || {}).filter(o => o.bill);
    const open = Object.keys(st.orders || {}).length;
    const kpis = [
        { label: 'Chiffre d’affaires', value: money(ca), sub: 'Cuisine ' + money(cui) + ' · Bar ' + money(bar) },
        { label: 'Couverts', value: String(covers), sub: plural(paid.length, 'ticket', 'tickets') + (canc.length ? ' · ' + plural(canc.length, 'annulé', 'annulés') : '') },
        { label: 'Ticket moyen', value: money(paid.length ? ca / paid.length : 0), sub: 'par addition encaissée' },
        { label: 'Additions en attente', value: money(pend.reduce((a, o) => a + billTotal(o), 0)), sub: plural(pend.length, 'addition demandée', 'additions demandées') + ' · ' + plural(open, 'commande ouverte', 'commandes ouvertes'), bill: true },
    ];
    // sales per hour since the till opened (at most the last 12 hours)
    const hours = useMemo(() => {
        const H = 3600000, start = shift?.openedAt || (paid.length ? Math.min(...paid.map(b => b.paidAt)) : now), end = shift && shift.closed ? shift.closedAt || now : now;
        const h0 = Math.max(Math.floor(start / H), Math.floor(end / H) - 11), out = [];
        for (let h = h0; h <= Math.floor(end / H); h++) {
            const bs = paid.filter(b => Math.floor(b.paidAt / H) === h);
            out.push({ t: h * H, cui: bs.reduce((a, b) => a + destTot(b, 'cuisine'), 0), bar: bs.reduce((a, b) => a + destTot(b, 'bar'), 0) });
        }
        return out;
    }, [paid, shift, now]);
    const ap = approvalsOf(st);
    const alerts = [];
    if (!shift)
        alerts.push({ icon: 'point_of_sale', text: 'Caisse pas encore ouverte', meta: 'La caissière l’ouvre avec le fond de caisse', tone: 'amber' });
    else if (shift.closed) {
        const g = shift.gap || 0;
        alerts.push({ icon: 'lock', text: 'Caisse clôturée à ' + hm(shift.closedAt || 0) + ' par ' + (shift.closedBy || ''), meta: 'Attendu ' + money(shift.expected || 0) + ' · compté ' + money(shift.counted || 0) + ' · écart ' + (g > 0 ? '+' : g < 0 ? '−' : '') + money(Math.abs(g)), tone: g ? 'red' : 'gray' });
    }
    else
        alerts.push({ icon: 'point_of_sale', text: 'Caisse ouverte à ' + hm(shift.openedAt || 0) + ' par ' + (shift.openedBy || ''), meta: 'Fond de caisse ' + money(shift.float), tone: 'gray' });
    for (const [id, x] of Object.entries(st.menu || {}))
        if (x && x.out)
            alerts.push({ icon: 'block', text: (x.name || refs.byId[id]?.name || id) + ' épuisé', meta: (x.at ? hm(x.at) + ' · ' : '') + (x.by ? 'signalé par ' + x.by : '') + ' · la cuisine ou le bar le remet en vente', tone: 'red' });
    for (const [k, o] of Object.entries(st.orders || {}))
        if (o.bill && o.bill.outdated)
            alerts.push({ icon: 'receipt_long', text: 'Addition modifiée · ' + orderTitle(k, o), meta: 'À réimprimer avant l’encaissement', tone: 'amber', tid: k });
    for (const b of canc)
        alerts.push({ icon: 'receipt_long', text: 'Ticket n° ' + b.ticket + ' annulé · ' + money(b.total || 0), meta: (b.cancelReason || '') + (b.cancelledBy ? ' · ' + b.cancelledBy : ''), tone: 'amber' });
    const top = {};
    for (const b of paid)
        for (const l of b.lines || []) {
            const t = (top[l.name] ||= { name: l.name, q: 0, a: 0, d: l.dest === 'bar' ? 'bar' : 'cuisine' });
            t.q += l.qty;
            t.a += l.qty * l.unit;
        }
    const tops = Object.values(top).sort((x, y) => y.a - x.a).slice(0, 6);
    const topMax = Math.max(1, ...tops.map(t => t.a));
    return (_jsxs("div", { className: "dash", children: [_jsx("div", { className: "dash-kpis", children: kpis.map(k => (_jsxs("div", { className: "card dash-kpi", children: [_jsx("span", { className: "muted", children: k.label }), _jsx("b", { className: "tnum", children: k.value }), _jsx("span", { className: cx('small', k.bill ? 'bill-ink' : 'faint'), children: k.sub })] }, k.label))) }), _jsxs("div", { className: "dash-grid", children: [_jsxs("section", { className: "card dash-chart", children: [_jsxs("div", { className: "card-head", children: [_jsxs("h3", { children: ["Ventes par heure \u00B7 ", shift && !shift.closed ? 'ce service' : 'dernier service'] }), _jsxs("div", { className: "legend", children: [_jsxs("span", { children: [_jsx("i", { className: "dot cui" }), "Cuisine"] }), _jsxs("span", { children: [_jsx("i", { className: "dot bar" }), "Bar"] })] })] }), _jsx(HourChart, { hours: hours })] }), _jsxs("section", { className: "card dash-appr", children: [_jsxs("div", { className: "card-head", children: [_jsx("h3", { children: "\u00C0 valider" }), _jsx("span", { className: "faint small", children: "Demandes d\u2019annulation" })] }), ap.length ? ap.map(({ tid, o, l }) => (_jsxs("div", { className: "appr", children: [_jsxs("div", { className: "kv", children: [_jsxs("b", { children: [l.qty, " \u00D7 ", l.name] }), _jsx("span", { className: "tnum", children: money(l.qty * l.unit) })] }), _jsx("span", { className: "muted small", children: (l.reqAt ? hm(l.reqAt) + ' · ' : '') + orderTitle(tid, o) + ' · ' + who(o.w) + ' · ' + (l.reason || '') }), _jsx("span", { className: "faint small", children: (l.dest === 'bar' ? 'Bar' : 'Cuisine') + ' · ' + (SL[l.prev || ''] || 'en préparation') }), _jsxs("div", { className: "appr-btns", children: [_jsx(Btn, { variant: "outline", size: "sm", onClick: () => decide(tid, l.uid, false, who), children: "Refuser" }), _jsx(Btn, { variant: "danger", size: "sm", onClick: () => decide(tid, l.uid, true, who), children: "Accepter l\u2019annulation" })] })] }, tid + l.uid))) : _jsx(Empty, { icon: "task_alt", children: "Rien \u00E0 valider." })] }), _jsxs("section", { className: "card dash-alerts", children: [_jsx("div", { className: "card-head", children: _jsx("h3", { children: "Alertes" }) }), alerts.map((a, i) => (_jsxs("button", { type: "button", className: cx('alert-row', a.tid && 'link'), disabled: !a.tid, onClick: () => a.tid && onOpenOrder(a.tid), children: [_jsx("span", { className: cx('alert-ic', a.tone), children: _jsx(Icon, { name: a.icon }) }), _jsxs("span", { className: "grow", children: [_jsx("b", { children: a.text }), _jsx("span", { className: "muted small", children: a.meta })] }), a.tid && _jsx(Icon, { name: "chevron_right", className: "faint" })] }, i)))] }), _jsxs("section", { className: "card dash-top", children: [_jsx("div", { className: "card-head", children: _jsxs("h3", { children: ["Meilleures ventes \u00B7 ", shift && !shift.closed ? 'ce service' : 'dernier service'] }) }), tops.length ? tops.map(t => (_jsxs("div", { className: "top-row", children: [_jsxs("span", { className: "grow", children: [_jsxs("span", { className: "kv", children: [_jsxs("b", { className: "ellipsis", children: [_jsx("i", { className: cx('dot', t.d === 'bar' ? 'bar' : 'cui') }), t.name] }), _jsx("span", { className: "tnum", children: money(t.a) })] }), _jsx("span", { className: "top-bar", children: _jsx("i", { className: t.d === 'bar' ? 'bar' : 'cui', style: { width: Math.max(2, (t.a / topMax) * 100) + '%' } }) })] }), _jsxs("span", { className: "faint tnum q", children: ["\u00D7", t.q] })] }, t.name))) : _jsx(Empty, { icon: "restaurant", children: "Les ventes du service appara\u00EEtront ici." })] })] })] }));
}
/** stacked columns: kitchen at the base, bar on top, one per hour; a tooltip per column and a table for screen readers */
function HourChart({ hours }) {
    const [hover, setHover] = useState(null);
    const max = Math.max(...hours.map(h => h.cui + h.bar));
    const step = niceStep(max);
    const top = max ? Math.ceil(max / step) * step : 3 * step;
    const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
    const H = 190, gap = 2;
    const label = (n) => (n >= 1000 ? String(Math.round(n / 100) / 10).replace('.', ',') + ' k' : fmt(n));
    const peak = max ? hours.findIndex(h => h.cui + h.bar === max) : -1;
    const hh = (t) => String(new Date(t).getHours()).padStart(2, '0') + 'h';
    return (_jsxs("div", { className: "hc", children: [_jsxs("div", { className: "hc-plot", style: { height: H + 24 }, children: [_jsx("div", { className: "hc-axis", children: ticks.slice().reverse().map(t => _jsx("span", { className: "tnum", children: label(t) }, t)) }), _jsxs("div", { className: "hc-area", children: [_jsxs("div", { className: "hc-cols", style: { height: H }, children: [ticks.map(t => _jsx("i", { className: "hc-grid", style: { bottom: (t / top) * H } }, t)), hours.map((h, i) => {
                                        const tot = h.cui + h.bar, hc = (h.cui / top) * H, hb = (h.bar / top) * H;
                                        return (_jsxs("div", { className: cx('hc-col', hover === i && 'on'), onMouseEnter: () => setHover(i), onMouseLeave: () => setHover(null), onFocus: () => setHover(i), onBlur: () => setHover(null), tabIndex: tot ? 0 : -1, "aria-label": hh(h.t) + ' : ' + money(tot), children: [i === peak && tot > 0 && _jsx("span", { className: "hc-val tnum", style: { bottom: hc + hb + (h.bar && h.cui ? gap : 0) + 4 }, children: label(tot) }), _jsxs("div", { className: "hc-stack", children: [h.bar > 0 && _jsx("i", { className: cx('bar', 'end'), style: { height: Math.max(2, hb) } }), h.bar > 0 && h.cui > 0 && _jsx("i", { className: "gap", style: { height: gap } }), h.cui > 0 && _jsx("i", { className: cx('cui', !h.bar && 'end'), style: { height: Math.max(2, hc) } })] }), hover === i && tot > 0 && (_jsxs("div", { className: cx('hc-tip', i > hours.length / 2 && 'left'), children: [_jsxs("b", { children: [hh(h.t), " \u2013 ", hh(h.t + 3600000)] }), _jsxs("span", { children: [_jsx("i", { className: "dot cui" }), "Cuisine", _jsx("em", { className: "tnum", children: money(h.cui) })] }), _jsxs("span", { children: [_jsx("i", { className: "dot bar" }), "Bar", _jsx("em", { className: "tnum", children: money(h.bar) })] }), _jsxs("span", { className: "tot", children: ["Total", _jsx("em", { className: "tnum", children: money(tot) })] })] }))] }, h.t));
                                    })] }), _jsx("div", { className: "hc-x", children: hours.map(h => _jsx("span", { className: "tnum", children: hh(h.t) }, h.t)) })] })] }), !max && _jsx("p", { className: "hc-empty faint", children: "Aucune vente encaiss\u00E9e pour l\u2019instant." }), _jsxs("table", { className: "sr-only", children: [_jsx("caption", { children: "Ventes par heure" }), _jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Heure" }), _jsx("th", { children: "Cuisine" }), _jsx("th", { children: "Bar" }), _jsx("th", { children: "Total" })] }) }), _jsx("tbody", { children: hours.map(h => _jsxs("tr", { children: [_jsx("td", { children: hh(h.t) }), _jsx("td", { children: money(h.cui) }), _jsx("td", { children: money(h.bar) }), _jsx("td", { children: money(h.cui + h.bar) })] }, h.t)) })] })] }));
}
function niceStep(max) {
    if (!max)
        return 10000;
    const raw = max / 3, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
