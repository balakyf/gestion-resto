import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Manager back-office: dashboard, live orders, menu, team, floor plan, business details.
import { useEffect, useState } from 'react';
import { getStore, logout } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { hm, dateFr } from '../../lib/format';
import { Avatar, Icon, cx } from '../../ui/ui';
import { Dashboard, approvalsOf } from './Dashboard';
import { Orders } from './Orders';
import { Carte } from './Carte';
import { Staff } from './Staff';
import { Salle } from './Salle';
import { Etab } from './Etab';
import './manager.css';
const PAGES = [
    ['dash', 'space_dashboard', 'Tableau de bord'], ['orders', 'receipt_long', 'Commandes en cours'], ['carte', 'restaurant_menu', 'Carte & prix'],
    ['staff', 'badge', 'Équipe & comptes'], ['salle', 'table_restaurant', 'Salle'], ['etab', 'storefront', 'Établissement'],
];
const OTHER = [['/caisse', 'point_of_sale', 'Caisse'], ['/cuisine', 'skillet', 'Écran cuisine'], ['/bar', 'local_bar', 'Écran bar'], ['/tablette', 'tablet', 'Tablette serveur']];
function pageFromUrl() {
    const p = new URLSearchParams(location.search).get('page');
    return p && PAGES.some(x => x[0] === p) ? p : 'dash';
}
export default function Manager() {
    const st = useAppState();
    const me = getStore().me;
    const [page, setPage] = useState(pageFromUrl);
    const [orderSel, setOrderSel] = useState(null);
    const go = (p, sel) => {
        setPage(p);
        if (sel !== undefined)
            setOrderSel(sel);
        const u = new URL(location.href);
        if (p === 'dash')
            u.searchParams.delete('page');
        else
            u.searchParams.set('page', p);
        history.replaceState(null, '', u);
        document.querySelector('.mgr-main')?.scrollTo(0, 0);
    };
    useEffect(() => { const h = () => setPage(pageFromUrl()); window.addEventListener('popstate', h); return () => window.removeEventListener('popstate', h); }, []);
    const nAppr = approvalsOf(st).length;
    const shift = st.shift;
    const today = dateFr(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' });
    const shiftSub = !shift ? 'Caisse pas encore ouverte · ' + today
        : shift.closed ? 'Dernière caisse · ouverte à ' + hm(shift.openedAt || 0) + ', clôturée à ' + hm(shift.closedAt || 0)
            : 'Service en cours depuis ' + hm(shift.openedAt || 0) + ' · ' + today;
    const titles = {
        dash: ['Tableau de bord', shiftSub],
        orders: ['Commandes en cours', 'Toutes les commandes ouvertes · modifications envoyées en direct'],
        carte: ['Carte & prix', 'Plats, boissons, options et photos · visible tout de suite sur les tablettes'],
        staff: ['Équipe & comptes', 'Comptes du personnel, écrans autorisés et droits'],
        salle: ['Salle', 'Zones et tables du plan de salle · visibles tout de suite sur les tablettes'],
        etab: ['Établissement', 'Nom, adresse et identifiants imprimés sur les tickets'],
    };
    return (_jsxs("div", { className: "mgr", children: [_jsxs("nav", { className: "mgr-nav", "aria-label": "Back-office", children: [_jsxs("div", { className: "mgr-brand", children: [_jsx("span", { className: "brand-mark", children: "AV" }), _jsxs("span", { className: "mgr-brand-text", children: [_jsx("b", { children: st.settings?.name || 'Au Village' }), _jsx("span", { className: "faint", children: "Back-office" })] })] }), _jsxs("div", { className: "mgr-nav-list", children: [PAGES.map(([id, icon, label]) => (_jsxs("button", { type: "button", className: cx('mgr-nav-btn', page === id && 'on'), onClick: () => go(id), "aria-current": page === id ? 'page' : undefined, title: label, children: [_jsx(Icon, { name: icon, fill: page === id }), _jsx("span", { className: "lbl", children: label }), id === 'dash' && nAppr > 0 && _jsx("span", { className: "badge", children: nAppr })] }, id))), _jsx("div", { className: "mgr-nav-sep section-label", children: _jsx("span", { className: "lbl", children: "Autres \u00E9crans" }) }), OTHER.map(([href, icon, label]) => (_jsxs("a", { className: "mgr-nav-btn", href: href, target: "_blank", rel: "noreferrer", title: label, children: [_jsx(Icon, { name: icon }), _jsx("span", { className: "lbl", children: label })] }, href)))] }), _jsxs("div", { className: "mgr-me", children: [_jsx(Avatar, { ini: me.ini }), _jsxs("span", { className: "mgr-me-text", children: [_jsx("b", { className: "ellipsis", children: me.name }), _jsx("span", { className: "faint", children: me.role || 'Manager' })] }), _jsx("button", { type: "button", className: "icon-btn", title: "Se d\u00E9connecter", "aria-label": "Se d\u00E9connecter", onClick: () => void logout(), children: _jsx(Icon, { name: "logout" }) })] })] }), _jsxs("main", { className: "mgr-main scroll", children: [_jsxs("header", { className: "mgr-head", children: [_jsx("h1", { children: titles[page][0] }), _jsx("p", { className: "muted", children: titles[page][1] })] }), _jsxs("div", { className: cx('mgr-page', 'p-' + page), children: [page === 'dash' && _jsx(Dashboard, { onOpenOrder: tid => go('orders', tid) }), page === 'orders' && _jsx(Orders, { sel: orderSel, onSel: setOrderSel }), page === 'carte' && _jsx(Carte, {}), page === 'staff' && _jsx(Staff, {}), page === 'salle' && _jsx(Salle, {}), page === 'etab' && _jsx(Etab, {})] })] })] }));
}
