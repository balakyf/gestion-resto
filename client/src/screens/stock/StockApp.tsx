// The storekeeper's screen (/stock): the stock pages on their own, for an account with the « Stock » access.
import { useState } from 'react';
import { getStore, logout } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { useStock } from '../../lib/stock';
import { Avatar, Icon, cx } from '../../ui/ui';
import { STOCK_TABS, Stock, stockBadges, type StockTab } from './Stock';
import '../manager/manager.css';

const TITLES: Record<StockTab, [string, string]> = {
  arts: ['Articles', 'Catalogue du stock · ce qu’on achète et range'],
  moves: ['Mouvements', 'Chaque entrée et sortie, datée et signée'],
  transfers: ['Transferts', 'Du magasin vers le bar et la cuisine'],
  count: ['Inventaire', 'Comptage et écarts, par emplacement'],
  po: ['Achats', 'Bons de commande et réceptions des fournisseurs'],
  sup: ['Fournisseurs', 'Ce qui est dû à chacun, échéances et paiements'],
  dep: ['Consignes', 'Casiers et bouteilles consignés, chez nous et chez les clients'],
};

export default function StockApp() {
  const st = useAppState();
  const me = getStore().me!;
  const { data } = useStock();
  const b = stockBadges(data);
  const [tab, setTab] = useState<StockTab>(() => { const p = new URLSearchParams(location.search).get('page') as StockTab | null; return p && STOCK_TABS.some(t => t[0] === p) ? p : 'arts'; });
  const go = (t: StockTab) => {
    setTab(t);
    const u = new URL(location.href);
    if (t === 'arts') u.searchParams.delete('page'); else u.searchParams.set('page', t);
    history.replaceState(null, '', u);
    document.querySelector('.mgr-main')?.scrollTo(0, 0);
  };
  return (
    <div className="mgr stk-app">
      <nav className="mgr-nav" aria-label="Stock">
        <div className="mgr-brand">
          <span className="brand-mark">AV</span>
          <span className="mgr-brand-text"><b>{st.settings?.name || 'Au Village'}</b><span className="faint">Stock</span></span>
        </div>
        <div className="mgr-nav-list">
          {STOCK_TABS.map(([id, icon, label]) => (
            <button key={id} type="button" className={cx('mgr-nav-btn', tab === id && 'on')} onClick={() => go(id)} aria-current={tab === id ? 'page' : undefined}>
              <Icon name={icon} fill={tab === id} /><span className="lbl">{label}</span>
              {id === 'arts' && b.low > 0 && <span className="badge bad">{b.low}</span>}
              {id === 'transfers' && b.transfers > 0 && <span className="badge">{b.transfers}</span>}
            </button>
          ))}
          {me.access.includes('admin') && <>
            <div className="mgr-nav-sep section-label"><span className="lbl">Autres écrans</span></div>
            <a className="mgr-nav-btn" href="/manager" title="Back-office"><Icon name="space_dashboard" /><span className="lbl">Back-office</span><Icon name="arrow_outward" className="ext" /></a>
          </>}
        </div>
        <div className="mgr-me">
          <Avatar ini={me.ini} />
          <span className="mgr-me-text"><b className="ellipsis">{me.name}</b><span className="faint">{me.role || 'Magasinier'}</span></span>
          <button type="button" className="icon-btn" title="Se déconnecter" aria-label="Se déconnecter" onClick={() => void logout()}><Icon name="logout" /></button>
        </div>
      </nav>
      <main className="mgr-main scroll">
        <header className="mgr-head">
          <h1>{TITLES[tab][0]}</h1>
          <p className="muted">{TITLES[tab][1]}</p>
        </header>
        <div className="mgr-page p-stock">
          <Stock tab={tab} onTab={go} tabs={false} />
        </div>
      </main>
    </div>
  );
}
