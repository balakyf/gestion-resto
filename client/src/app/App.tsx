import { lazy, Suspense } from 'react';
import { Home } from './Home';
import { Boot, type ScreenId } from './Boot';

const Tablet = lazy(() => import('../screens/tablet/Tablet'));
const Kitchen = lazy(() => import('../screens/kitchen/Kitchen'));
const Cashier = lazy(() => import('../screens/cashier/Cashier'));
const Manager = lazy(() => import('../screens/manager/Manager'));
const StockApp = lazy(() => import('../screens/stock/StockApp'));
const QrMenu = lazy(() => import('../screens/qr/QrMenu'));

function route(): { screen: ScreenId | null; station: 'cuisine' | 'bar' } {
  const p = location.pathname.replace(/\/+$/, '') || '/';
  const station = /[?&]station=bar/.test(location.search) || p === '/bar' ? 'bar' : 'cuisine';
  const screen = ({ '/tablette': 'tablette', '/cuisine': 'cuisine', '/bar': 'cuisine', '/caisse': 'caisse', '/manager': 'manager', '/stock': 'stock' } as Record<string, ScreenId>)[p] || null;
  return { screen, station };
}

export function App() {
  const { screen, station } = route();
  // the customer's menu: no account, no shared state
  if ((location.pathname.replace(/\/+$/, '') || '/') === '/qr') return <Suspense fallback={<div className="loading"><div className="spinner" /></div>}><QrMenu /></Suspense>;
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
