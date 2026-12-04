import { lazy, Suspense } from 'react';
import { Home } from './Home';
import { Boot, type ScreenId } from './Boot';

const Tablet = lazy(() => import('../screens/tablet/Tablet'));
const Kitchen = lazy(() => import('../screens/kitchen/Kitchen'));
const Cashier = lazy(() => import('../screens/cashier/Cashier'));
const Manager = lazy(() => import('../screens/manager/Manager'));

function route(): { screen: ScreenId | null; station: 'cuisine' | 'bar' } {
  const p = location.pathname.replace(/\/+$/, '') || '/';
  const station = /[?&]station=bar/.test(location.search) || p === '/bar' ? 'bar' : 'cuisine';
  const screen = ({ '/tablette': 'tablette', '/cuisine': 'cuisine', '/bar': 'cuisine', '/caisse': 'caisse', '/manager': 'manager' } as Record<string, ScreenId>)[p] || null;
  return { screen, station };
}

export function App() {
  const { screen, station } = route();
  if (!screen) return <Home />;
  return (
    <Boot screen={screen} station={station}>
      <Suspense fallback={<div className="loading"><div className="spinner" /></div>}>
        {screen === 'tablette' && <Tablet />}
        {screen === 'cuisine' && <Kitchen station={station} />}
        {screen === 'caisse' && <Cashier />}
        {screen === 'manager' && <Manager />}
      </Suspense>
    </Boot>
  );
}
