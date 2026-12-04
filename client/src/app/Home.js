import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Icon } from '../ui/ui';
import './home.css';
const SCREENS = [
    ['/tablette', 'Tablette serveur', 'Plan de salle, commandes, additions', 'tablet_android'],
    ['/cuisine', 'Écran cuisine', 'Tickets des plats', 'skillet'],
    ['/bar', 'Écran bar', 'Tickets des boissons', 'local_bar'],
    ['/caisse', 'Caisse', 'Encaissements, tickets, clôture', 'point_of_sale'],
    ['/manager', 'Back-office manager', 'Carte, équipe, salle, suivi du service', 'space_dashboard'],
];
/** Which screen is this device? Each one is bookmarked once and then opens by itself. */
export function Home() {
    return (_jsx("div", { className: "home", children: _jsxs("main", { className: "home-card", children: [_jsxs("div", { className: "home-brand", children: [_jsx("span", { className: "brand-mark", children: "AV" }), _jsxs("div", { children: [_jsx("h1", { children: "Au Village" }), _jsx("p", { children: "Choisissez l\u2019\u00E9cran de cet appareil." })] })] }), _jsx("nav", { className: "home-list", children: SCREENS.map(([href, label, sub, icon]) => (_jsxs("a", { href: href, children: [_jsx("span", { className: "home-ic", children: _jsx(Icon, { name: icon }) }), _jsxs("span", { className: "grow", children: [_jsx("b", { children: label }), _jsx("small", { children: sub })] }), _jsx("span", { className: "home-path mono", children: href }), _jsx(Icon, { name: "chevron_right", className: "faint" })] }, href))) })] }) }));
}
