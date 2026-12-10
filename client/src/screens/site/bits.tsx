// Small pieces shared by the website's sections: prices, photos with their credit line, section titles.
import type { ReactNode } from 'react';
import { fmt } from '../../lib/format';
import { PHOTOS } from './content';

export const F = (n: number) => fmt(n) + ' F';

/** a dish photo from the back-office menu */
export const dishPhoto = (id: string, tag: string) => '/api/qr/photo/' + encodeURIComponent(id) + '?v=' + tag;

/** the tel: link of a phone as written in the settings */
export const telHref = (phone: string) => 'tel:' + phone.replace(/[^\d+]/g, '');

/** a big photo from content.ts, cropped to fill its box, with the photographer's credit when it is a stock photo */
export function Photo({ name, className, alt = '', eager }: { name: string; className?: string; alt?: string; eager?: boolean }) {
  const p = PHOTOS[name];
  return (
    <span className={'site-photo' + (className ? ' ' + className : '')}>
      {p && <img src={p.src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />}
      {p?.credit && <a className="site-credit" href={p.href} target="_blank" rel="noopener noreferrer">{p.credit}</a>}
    </span>
  );
}

/** the small orange line above a title, then the title with its script flourish */
export function Title({ kicker, children, script, dark, center }: { kicker?: string; children: ReactNode; script: string; dark?: boolean; center?: boolean }) {
  return (
    <div className={'site-title' + (center ? ' center' : '')}>
      {kicker && <span className={'site-kicker' + (dark ? ' gold' : '')}>{kicker}</span>}
      <h2>{children} <span className="site-script">{script}</span></h2>
    </div>
  );
}
