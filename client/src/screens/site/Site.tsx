// The public website at the main address: the restaurant's story, the menu with delivery ordering, the bar, the
// three areas, table bookings, private events, how delivery works, where to find us. No account. The menu, prices,
// hours and phone come from /api/online/menu; the fixed words and big photos from content.ts. Ordering reuses the
// delivery form and status of the QR pages (qr/Delivery.tsx); bookings and events go to /api/site/*.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { unitFor } from '../../lib/money';
import { toast } from '../../lib/toast';
import type { Hours } from '../../lib/types';
import { Toaster } from '../../ui/ui';
import { loadSaved, type OnlineInfo } from '../qr/Delivery';
import type { QItem } from '../qr/ItemSheet';
import { Bar, Contact, Footer, Hero, How, Maison, Services, Spaces } from './Sections';
import { CartDrawer, MenuSection, type CartLine } from './SiteMenu';
import { BookingForm, EventForm } from './SiteForms';
import { F } from './bits';
import '../qr/qr.css';
import './site.css';

export interface SiteData {
  name: string; phone: string; cats: { id: string; name: string; dest: 'cuisine' | 'bar' }[]; items: QItem[];
  soldout: string[]; soon?: Record<string, number>; open: boolean; reason: 'hours' | 'paused' | null; hours: Hours; zones: Record<string, number>;
}

const FONTS = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Kaushan+Script&family=Figtree:wght@400;500;600;700&display=swap';

export default function Site() {
  const [data, setData] = useState<SiteData | null>(null);
  const [failed, setFailed] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [drawer, setDrawer] = useState<'cart' | 'status' | null>(null);
  const [zoneWish, setZoneWish] = useState('Sans préférence');
  const [spaceWish, setSpaceWish] = useState('Paillote');

  const load = useCallback(async () => {
    const r = await api('GET', '/api/online/menu');
    if (r.status === 200 && r.data) { setData({ zones: {}, ...r.data }); setFailed(false); } else setFailed(true);
  }, []);
  useEffect(() => {
    document.title = 'Au Village · Restaurant, bar & lounge à Djidjolé, Lomé';
    // the site's fonts: only this page loads them (the staff screens use bundled fonts and work offline)
    if (!document.getElementById('site-fonts')) {
      const l = document.createElement('link');
      l.id = 'site-fonts'; l.rel = 'stylesheet'; l.href = FONTS;
      document.head.appendChild(l);
    }
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);

  const count = cart.reduce((a, l) => a + l.qty, 0), total = cart.reduce((a, l) => a + l.qty * l.unit, 0);
  const addToCart = (it: QItem, qty: number, sel: Record<number, number[]>, note: string) => {
    const r = unitFor(it, sel), key = it.id + '|' + JSON.stringify(sel) + '|' + note;
    setCart(c => c.some(l => l.key === key) ? c.map(l => l.key === key ? { ...l, qty: l.qty + qty } : l) : c.concat({ key, id: it.id, name: it.name, qty, sel, detail: r.detail, unit: r.unit, note }));
    toast(it.name + ' ajouté au panier');
  };
  const bump = (key: string, d: number) => setCart(c => c.map(l => l.key === key ? { ...l, qty: l.qty + d } : l).filter(l => l.qty > 0));
  const info: OnlineInfo | null = data ? { open: data.open, reason: data.reason, hours: data.hours, phone: data.phone } : null;
  const tracking = loadSaved().length > 0;
  const phone = data?.phone || '';

  return (
    <div className="site">
      <nav className="site-nav">
        <div className="site-wrap site-nav-in">
          <a href="#accueil" className="site-logo"><img src="/logo.jpg" alt="Au Village · Le goût authentique" /></a>
          <div className="site-links">
            <a href="#maison">La maison</a><a href="#carte">La carte</a><a href="#espaces">Nos espaces</a><a href="#evenements">Événements</a><a href="#contact">Nous trouver</a>
          </div>
          <div className="site-nav-btns">
            {tracking && <button type="button" className="site-btn ghost sm" onClick={() => setDrawer('status')}>Suivre ma commande</button>}
            <button type="button" className="site-btn ghost sm" onClick={() => setDrawer('cart')}>Panier <span className="site-count">{count}</span></button>
            <a href="#carte" className="site-btn green sm">Commander</a>
          </div>
        </div>
      </nav>

      <Hero />
      <Services />
      <Maison />
      <MenuSection data={data} failed={failed} onRetry={() => void load()} cart={cart} onAdd={addToCart} />
      <Bar data={data} />
      <Spaces zones={data?.zones || {}} onReserve={setZoneWish} onPrivatise={setSpaceWish} />
      <BookingForm data={data} phone={phone} zone={zoneWish} onZone={setZoneWish} />
      <EventForm phone={phone} space={spaceWish} onSpace={setSpaceWish} />
      <How />
      <Contact phone={phone} hours={data?.hours} />
      <Footer phone={phone} />

      {count > 0 && !drawer && (
        <button type="button" className="site-fab" onClick={() => setDrawer('cart')}>Voir ma commande <span>{count} · {F(total)}</span></button>
      )}
      {drawer && (
        <CartDrawer mode={drawer} cart={cart} total={total} info={info} phone={phone} onBump={bump}
          onSent={() => { setCart([]); setDrawer('status'); }} onRefresh={() => void load()}
          onMenu={() => { setDrawer(null); document.getElementById('carte')?.scrollIntoView({ behavior: 'smooth' }); }}
          onClose={() => setDrawer(null)} />
      )}
      <Toaster />
    </div>
  );
}
