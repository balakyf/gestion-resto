// Manager back-office: dashboard, live orders, menu, team, floor plan, business details.
import { useEffect, useState } from 'react';
import { getStore, logout } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { hm, dateFr } from '../../lib/format';
import { Avatar, Icon, cx } from '../../ui/ui';
import { Dashboard } from './Dashboard';
import { approvalsOf } from '../../lib/orderOps';
import { Orders } from './Orders';
import { Carte } from './Carte';
import { Team } from './Team';
import { Clients } from './Clients';
import { Salle } from './Salle';
import { Etab } from './Etab';
import { Reports } from './Reports';
import { Times } from './Times';
import { Expenses } from './Expenses';
import { Journal } from './Journal';
import { Reservations } from './Reservations';
import { Compte } from './Compte';
import { Stock, stockBadges } from '../stock/Stock';
import { useStock } from '../../lib/stock';
import './manager.css';

export type Page = 'dash' | 'orders' | 'resa' | 'reports' | 'times' | 'expenses' | 'carte' | 'stock' | 'staff' | 'clients' | 'salle' | 'journal' | 'etab' | 'compte';
const PAGES: [Page, string, string][] = [
  ['dash', 'space_dashboard', 'Tableau de bord'], ['orders', 'receipt_long', 'Commandes en cours'], ['resa', 'event_seat', 'Réservations'], ['reports', 'monitoring', 'Ventes & rapports'], ['times', 'timer', 'Temps de service'], ['expenses', 'payments', 'Dépenses'], ['carte', 'restaurant_menu', 'Carte & prix'], ['stock', 'inventory_2', 'Stock'],
  ['staff', 'badge', 'Équipe'], ['clients', 'groups', 'Clients'], ['salle', 'table_restaurant', 'Salle'], ['journal', 'history', 'Journal d’activité'], ['etab', 'storefront', 'Établissement'],
];
const OTHER: [string, string, string][] = [['/caisse', 'point_of_sale', 'Caisse'], ['/stock', 'inventory', 'Écran stock'], ['/cuisine', 'skillet', 'Écran cuisine'], ['/bar', 'local_bar', 'Écran bar'], ['/tablette', 'tablet', 'Tablette serveur']];

function pageFromUrl(): Page {
  const p = new URLSearchParams(location.search).get('page') as Page | null;
  return p && (p === 'compte' || PAGES.some(x => x[0] === p)) ? p : 'dash';
}

export default function Manager() {
  const st = useAppState();
  const me0 = getStore().me!;
  // the saved record, so a name changed in « Mon compte » shows at once
  const me = st.staff?.find(x => x.id === me0.id) || me0;
  const [page, setPage] = useState<Page>(pageFromUrl);
  const [orderSel, setOrderSel] = useState<string | null>(null);

  const go = (p: Page, sel?: string) => {
    setPage(p);
    if (sel !== undefined) setOrderSel(sel);
    const u = new URL(location.href);
    if (p === 'dash') u.searchParams.delete('page'); else u.searchParams.set('page', p);
    history.replaceState(null, '', u);
    document.querySelector('.mgr-main')?.scrollTo(0, 0);
  };
  useEffect(() => { const h = () => setPage(pageFromUrl()); window.addEventListener('popstate', h); return () => window.removeEventListener('popstate', h); }, []);

  const nAppr = approvalsOf(st).length;
  const sb = stockBadges(useStock().data);
  const shift = st.shift;
  const today = dateFr(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' });
  const shiftSub = !shift ? 'Caisse pas encore ouverte · ' + today
    : shift.closed ? 'Dernière caisse · ouverte à ' + hm(shift.openedAt || 0) + ', clôturée à ' + hm(shift.closedAt || 0)
    : 'Service en cours depuis ' + hm(shift.openedAt || 0) + ' · ' + today;
  const titles: Record<Page, [string, string]> = {
    dash: ['Tableau de bord', shiftSub],
    orders: ['Commandes en cours', 'Toutes les commandes ouvertes · modifications envoyées en direct'],
    resa: ['Réservations', 'Tables et événements demandés sur le site internet ou au téléphone'],
    reports: ['Ventes & rapports', 'Chiffre d’affaires, ventes par catégorie, marges et résultat · export Excel et PDF'],
    times: ['Temps de service', 'Minuteries de la cuisine et du bar · où les clients attendent, et pourquoi'],
    expenses: ['Dépenses', 'Sorties de caisse et paiements par banque, avec la photo du reçu'],
    carte: ['Carte & prix', 'Plats, boissons, options, photos et fiches techniques · visible tout de suite sur les tablettes'],
    stock: ['Stock', 'Magasin, bar et cuisine · chaque entrée et sortie est un mouvement daté et signé'],
    staff: ['Équipe', 'Comptes, planning, pointages, paie et performance des serveurs'],
    clients: ['Clients', 'Fichier clients et messages SMS ou WhatsApp'],
    salle: ['Salle', 'Zones et tables du plan de salle · visibles tout de suite sur les tablettes'],
    journal: ['Journal d’activité', 'Qui a fait quoi et quand, sur tous les écrans'],
    etab: ['Établissement', 'Nom, adresse et identifiants imprimés sur les tickets'],
    compte: ['Mon compte', 'Vos informations et votre mot de passe'],
  };

  return (
    <div className="mgr">
      <nav className="mgr-nav" aria-label="Back-office">
        <div className="mgr-brand">
          <span className="brand-mark">AV</span>
          <span className="mgr-brand-text"><b>{st.settings?.name || 'Au Village'}</b><span className="faint">Back-office</span></span>
        </div>
        <div className="mgr-nav-list">
          {PAGES.map(([id, icon, label]) => (
            <button key={id} type="button" className={cx('mgr-nav-btn', page === id && 'on')} onClick={() => go(id)} aria-current={page === id ? 'page' : undefined} title={label}>
              <Icon name={icon} fill={page === id} /><span className="lbl">{label}</span>
              {id === 'dash' && nAppr > 0 && <span className="badge">{nAppr}</span>}
              {id === 'stock' && sb.low > 0 && <span className="badge bad" title="Articles à acheter">{sb.low}</span>}
            </button>
          ))}
          <div className="mgr-nav-sep section-label"><span className="lbl">Autres écrans</span></div>
          {OTHER.map(([href, icon, label]) => (
            <a key={href} className="mgr-nav-btn" href={href} target="_blank" rel="noreferrer" title={label}><Icon name={icon} /><span className="lbl">{label}</span><Icon name="arrow_outward" className="ext" /></a>
          ))}
        </div>
        <div className="mgr-me">
          <button type="button" className={cx('mgr-me-btn', page === 'compte' && 'on')} onClick={() => go('compte')} title="Mon compte : informations et mot de passe" aria-current={page === 'compte' ? 'page' : undefined}>
            <Avatar ini={me.ini} />
            <span className="mgr-me-text"><b className="ellipsis">{me.name}</b><span className="faint">Mon compte</span></span>
          </button>
          <button type="button" className="icon-btn" title="Se déconnecter" aria-label="Se déconnecter" onClick={() => void logout()}><Icon name="logout" /></button>
        </div>
      </nav>
      <main className="mgr-main scroll">
        <header className="mgr-head">
          <h1>{titles[page][0]}</h1>
          <p className="muted">{titles[page][1]}</p>
        </header>
        <div className={cx('mgr-page', 'p-' + page)}>
          {page === 'dash' && <Dashboard onOpenOrder={tid => go('orders', tid)} />}
          {page === 'orders' && <Orders sel={orderSel} onSel={setOrderSel} />}
          {page === 'resa' && <Reservations />}
          {page === 'reports' && <Reports />}
          {page === 'times' && <Times />}
          {page === 'expenses' && <Expenses />}
          {page === 'carte' && <Carte />}
          {page === 'stock' && <Stock />}
          {page === 'staff' && <Team />}
          {page === 'clients' && <Clients />}
          {page === 'salle' && <Salle />}
          {page === 'journal' && <Journal />}
          {page === 'etab' && <Etab />}
          {page === 'compte' && <Compte />}
        </div>
      </main>
    </div>
  );
}
