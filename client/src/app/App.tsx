import { lazy, Suspense } from 'react';
import { Home } from './Home';
import { Boot, type ScreenId } from './Boot';

const Tablet = lazy(() => import('../screens/tablet/Tablet'));
const Kitchen = lazy(() => import('../screens/kitchen/Kitchen'));
const Cashier = lazy(() => import('../screens/cashier/Cashier'));
const Manager = lazy(() => import('../screens/manager/Manager'));
const StockApp = lazy(() => import('../screens/stock/StockApp'));
const QrMenu = lazy(() => import('../screens/qr/QrMenu'));
const Site = lazy(() => import('../screens/site/Site'));
const ComingSoon = lazy(() => import('../screens/site/ComingSoon'));

function route(): { screen: ScreenId | null; station: 'cuisine' | 'bar' } {
  const p = location.pathname.replace(/\/+$/, '') || '/';
  const station = /[?&]station=bar/.test(location.search) || p === '/bar' ? 'bar' : 'cuisine';
  const screen = ({ '/tablette': 'tablette', '/cuisine': 'cuisine', '/bar': 'cuisine', '/caisse': 'caisse', '/manager': 'manager', '/stock': 'stock' } as Record<string, ScreenId>)[p] || null;
  return { screen, station };
}

export function App() {
  const { screen, station } = route();
  const path = location.pathname.replace(/\/+$/, '') || '/';
  // the customer's pages: no account, no shared state. The main address is the website (menu and delivery orders,
  // table bookings, private events); /qr is the table menu.
  // The website is not finished: the main address shows « Bientôt en ligne », and the real site is at /apercu for
  // the owner. To open it to everyone, put <Site /> back on '/'.
  if (path === '/') return <Suspense fallback={<div className="loading"><div className="spinner" /></div>}><ComingSoon /></Suspense>;
  if (path === '/apercu') return <Suspense fallback={<div className="loading"><div className="spinner" /></div>}><Site /></Suspense>;
  if (path === '/qr') return <Suspense fallback={<div className="loading"><div className="spinner" /></div>}><QrMenu /></Suspense>;
  // the list of staff screens (/equipe)
  if (!screen) return <Home />;
  return (
    <Boot screen={screen} station={station}>
      <Suspense fallback={<div className="loading"><div className="spinner" /></div>}>
        {screen === 'tablette' && <Tablet />}
        {screen === 'cuisine' && <Kitchen station={station} />}
        {screen === 'caisse' && <Cashier />}
        {screen === 'manager' && <Manager />}
        {screen === 'stock' && <StockApp />}
      </Suspense>
    </Boot>
  );
}
