import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { lazy, Suspense } from 'react';
import { Home } from './Home';
import { Boot } from './Boot';
const Tablet = lazy(() => import('../screens/tablet/Tablet'));
const Kitchen = lazy(() => import('../screens/kitchen/Kitchen'));
const Cashier = lazy(() => import('../screens/cashier/Cashier'));
const Manager = lazy(() => import('../screens/manager/Manager'));
function route() {
    const p = location.pathname.replace(/\/+$/, '') || '/';
    const station = /[?&]station=bar/.test(location.search) || p === '/bar' ? 'bar' : 'cuisine';
    const screen = { '/tablette': 'tablette', '/cuisine': 'cuisine', '/bar': 'cuisine', '/caisse': 'caisse', '/manager': 'manager' }[p] || null;
    return { screen, station };
}
export function App() {
    const { screen, station } = route();
    if (!screen)
        return _jsx(Home, {});
    return (_jsx(Boot, { screen: screen, station: station, children: _jsxs(Suspense, { fallback: _jsx("div", { className: "loading", children: _jsx("div", { className: "spinner" }) }), children: [screen === 'tablette' && _jsx(Tablet, {}), screen === 'cuisine' && _jsx(Kitchen, { station: station }), screen === 'caisse' && _jsx(Cashier, {}), screen === 'manager' && _jsx(Manager, {})] }) }));
}
