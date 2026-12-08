// French formatting used on every screen: 12 500 F, 20:45, « il y a 5 min ».

const NNBSP = ' ';
/** 12500 → "12 500" (narrow no-break space, as printed on French tickets) */
export const fmt = (n: number, sep = NNBSP): string => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
export const money = (n: number): string => fmt(n) + ' F';
export const hm = (t: number | Date): string => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
export function ago(t: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - t) / 60000));
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0');
}
export const plural = (n: number, one: string, many: string): string => n + ' ' + (n > 1 ? many : one);
/** « 3 couverts », or nothing: tables are no longer opened with a number of guests */
export const covers = (g: number | undefined): string => (g && g > 0 ? plural(g, 'couvert', 'couverts') : '');
export const normalize = (t: string): string => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
export const dateFr = (t: number | Date, o: Intl.DateTimeFormatOptions): string => new Date(t).toLocaleDateString('fr-FR', o);
export const shortName = (n: string): string => { const p = String(n || '').trim().split(/\s+/); return p[0] + (p[1] ? ' ' + p[1][0] + '.' : ''); };
export const initials = (n: string): string => String(n || '').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase();
/** a slug for new ids: "Poulet DG" → "poulet_dg" */
export const slug = (t: string, max = 20): string => normalize(t).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, max);
