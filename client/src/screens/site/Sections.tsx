// The website's sections made of fixed content (content.ts) plus a few real figures: hero, services, la maison,
// bar & lounge (cards from the real bar menu), our areas (table counts from the floor plan), how delivery works,
// where to find us, footer.
import { useEffect, useState } from 'react';
import type { Hours } from '../../lib/types';
import { Icon } from '../../ui/ui';
import { BAR, HERO, HOW, MAISON, PLACE, SERVICES, SPACES } from './content';
import { F, Photo, Title, dishPhoto, telHref } from './bits';
import { barCards, hoursLine, waLink } from './siteRules';
import type { SiteData } from './Site';

export function Hero() {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI(x => (x + 1) % HERO.slides.length), 4500); return () => clearInterval(t); }, []);
  return (
    <header id="accueil" className="site-wrap site-hero">
      <div className="site-hero-text">
        <div className="site-hero-head">
          <h1><span className="kick">{HERO.kicker}</span><span className="big">Au <span className="gold">Village</span></span></h1>
          <p className="site-tagline">Le goût authentique</p>
        </div>
        <p className="site-lead">{HERO.intro}</p>
        <div className="site-row">
          <a href="#carte" className="site-btn orange">Commander en livraison</a>
          <a href="#reserver" className="site-btn ghost">Réserver une table</a>
        </div>
        <div className="site-atouts">
          {HERO.atouts.map(a => <div key={a.n}><span className="n">{a.n}</span><span>{a.l1}<br />{a.l2}</span></div>)}
        </div>
      </div>
      <div className="site-hero-pic">
        <div className="site-circle">
          {HERO.slides.map((s, k) => <div key={s.photo} className={'slide' + (k === i ? ' on' : '')}><Photo name={s.photo} alt={s.caption} eager={k === 0} /></div>)}
        </div>
        <div className="site-dots">
          <b>{HERO.slides[i].caption}</b>
          <span>{HERO.slides.map((s, k) => <button key={s.photo} type="button" aria-label={s.caption} className={k === i ? 'on' : ''} onClick={() => setI(k)} />)}</span>
        </div>
        <a href="#espaces" className="site-hero-tag"><span>{HERO.under}</span><span className="arrow">→</span></a>
      </div>
    </header>
  );
}

export function Services() {
  return (
    <section className="site-services">
      <div className="site-wrap site-services-in">
        {SERVICES.map(s => (
          <a key={s.title} href={s.href}>
            <Photo name={s.photo} className="round sm" />
            <span><strong>{s.title}</strong><span>{s.text}</span></span>
          </a>
        ))}
      </div>
    </section>
  );
}

export function Maison() {
  return (
    <section id="maison" className="site-band green">
      <div className="site-wrap site-two">
        <div className="site-maison-pic">
          <Photo name={MAISON.photo} className="r22 ratio-54" alt="L’esplanade le soir" />
          <div className="site-badge"><span className="site-script">{MAISON.badge[0]}</span><span>{MAISON.badge[1]}<br />{MAISON.badge[2]}</span></div>
        </div>
        <div className="site-col">
          <Title kicker="La maison" script="au village">Comme</Title>
          <p className="site-lead">{MAISON.text}</p>
          <div className="site-values">{MAISON.values.map(v => <div key={v.t}><strong>{v.t}</strong><span>{v.d}</span></div>)}</div>
        </div>
      </div>
    </section>
  );
}

export function Bar({ data }: { data: SiteData | null }) {
  const cards = data ? barCards(data.cats, data.items) : [];
  return (
    <section id="bar" className="site-band dark">
      <div className="site-wrap site-two">
        <div className="site-col">
          <Title kicker={BAR.kicker} script="bien servi" dark>Bien frais,</Title>
          <p className="site-lead light">{BAR.text}</p>
          <div className="site-drinks">
            {cards.map(c => (
              <a key={c.cat} href="#carte" className="site-drink">
                <span className="site-photo round md">{c.photo && c.itemId ? <img src={dishPhoto(c.itemId, c.photo)} alt="" loading="lazy" /> : null}</span>
                <span className="site-col tight"><b>{c.title}</b><small>{c.text}</small></span>
                <span className="price">dès {F(c.from)}</span>
              </a>
            ))}
          </div>
        </div>
        <div className="site-bar-pics">
          <Photo name={BAR.photos[0]} className="tall" alt="Le lounge" />
          <Photo name={BAR.photos[1]} className="leaf" alt="Cocktail" />
          <Photo name={BAR.photos[2]} className="r22" alt="Bière locale" />
        </div>
      </div>
    </section>
  );
}

export function Spaces({ zones, onReserve, onPrivatise }: { zones: Record<string, number>; onReserve: (z: string) => void; onPrivatise: (z: string) => void }) {
  return (
    <section id="espaces" className="site-wrap site-section">
      <div className="site-head-row">
        <Title kicker="Nos espaces" script="un village">Trois ambiances,</Title>
        <span className="site-muted">Chaque espace peut se réserver pour un repas — ou se privatiser pour votre événement.</span>
      </div>
      <div className="site-grid three">
        {SPACES.map(sp => (
          <article key={sp.name} className="site-card">
            <div className="site-card-pic">
              <Photo name={sp.photo} className="ratio-43" alt={sp.name} />
              {zones[sp.name] ? <span className="site-pill">{zones[sp.name]} table{zones[sp.name] > 1 ? 's' : ''}</span> : null}
            </div>
            <div className="site-card-body">
              <h3>{sp.name}</h3>
              <p>{sp.desc}</p>
              <div className="site-row links">
                <a href="#reserver" onClick={() => onReserve(sp.name)}>Réserver →</a>
                <a href="#evenements" className="orange" onClick={() => onPrivatise(sp.name)}>Privatiser →</a>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function How() {
  return (
    <section className="site-wrap site-section">
      <Title kicker="Livraison à domicile" script="marche ?" center>Comment ça</Title>
      <div className="site-grid four">
        {HOW.map(h => <div key={h.n} className="site-step"><span className="n">{h.n}</span><strong>{h.t}</strong><span>{h.d}</span></div>)}
      </div>
    </section>
  );
}

export function Contact({ phone, hours }: { phone: string; hours?: Hours }) {
  const wa = waLink(phone);
  return (
    <section id="contact" className="site-band white">
      <div className="site-wrap site-two">
        <div className="site-col">
          <Title kicker="Nous trouver" script="Djidjolé">Au cœur de</Title>
          <div className="site-facts">
            <div><strong>Adresse</strong><span>{PLACE.address[0]}<br />{PLACE.address[1]}</span></div>
            <div><strong>Téléphone</strong>{phone && <a href={telHref(phone)} className="b">{phone}</a>}{wa && <a href={wa}>Écrire sur WhatsApp →</a>}</div>
            <div><strong>Livraison</strong><span>{hours ? hoursLine(hours).replace(/^./, c => c.toUpperCase()) : '…'}</span></div>
            <div><strong>Paiement</strong><span>{PLACE.payment[0]}<br />{PLACE.payment[1]}</span></div>
          </div>
        </div>
        <a className="site-map" href={PLACE.map} target="_blank" rel="noopener noreferrer">
          <span className="site-map-pin"><Icon name="location_on" size={40} /></span>
          <strong>{PLACE.address[0]}, {PLACE.address[1]}</strong>
          <span className="site-btn green sm">Voir sur Google Maps</span>
        </a>
      </div>
    </section>
  );
}

export function Footer({ phone }: { phone: string }) {
  const wa = waLink(phone);
  return (
    <footer className="site-footer">
      <div className="site-wrap">
        <div className="site-grid three">
          <div className="site-col tight"><span className="site-script big">Au Village</span><span className="dim">{PLACE.footer}</span></div>
          <div className="site-col tight"><strong>Le site</strong><a href="#carte">Commander en ligne</a><a href="#reserver">Réserver une table</a><a href="#evenements">Événements privés</a><a href="#espaces">Nos espaces</a></div>
          <div className="site-col tight"><strong>Contact</strong>{phone && <a href={telHref(phone)}>{phone}</a>}{wa && <a href={wa}>WhatsApp</a>}<span>{PLACE.site}</span></div>
        </div>
        <div className="site-footer-end"><span>© {new Date().getFullYear()} Au Village · Lomé</span><span>Prix en F CFA, TTC</span></div>
      </div>
    </footer>
  );
}
