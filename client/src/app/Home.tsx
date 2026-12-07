import { Icon } from '../ui/ui';
import './home.css';

const SCREENS = [
  ['/tablette', 'Tablette serveur', 'Plan de salle, commandes, additions', 'tablet_android'],
  ['/cuisine', 'Écran cuisine', 'Tickets des plats', 'skillet'],
  ['/bar', 'Écran bar', 'Tickets des boissons', 'local_bar'],
  ['/caisse', 'Caisse', 'Encaissements, tickets, clôture', 'point_of_sale'],
  ['/stock', 'Stock', 'Magasin, transferts, inventaire du bar', 'inventory_2'],
  ['/manager', 'Back-office manager', 'Carte, stock, équipe, salle, suivi du service', 'space_dashboard'],
];

/** Which screen is this device? Each one is bookmarked once and then opens by itself. */
export function Home() {
  return (
    <div className="home">
      <main className="home-card">
        <div className="home-brand"><img className="brand-mark logo" src="/logo.jpg" alt="Au Village" /><div><h1>Au Village</h1><p>Choisissez l’écran de cet appareil.</p></div></div>
        <nav className="home-list">
          {SCREENS.map(([href, label, sub, icon]) => (
            <a key={href} href={href}>
              <span className="home-ic"><Icon name={icon} /></span>
              <span className="grow"><b>{label}</b><small>{sub}</small></span>
              <span className="home-path mono">{href}</span>
              <Icon name="chevron_right" className="faint" />
            </a>
          ))}
        </nav>
      </main>
    </div>
  );
}
