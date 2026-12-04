// French formatting used on every screen: 12 500 F, 20:45, « il y a 5 min ».
const NNBSP = ' ';
/** 12500 → "12 500" (narrow no-break space, as printed on French tickets) */
export const fmt = (n, sep = NNBSP) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
export const money = (n) => fmt(n) + ' F';
export const hm = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
export function ago(t, now = Date.now()) {
    const m = Math.max(0, Math.round((now - t) / 60000));
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0');
}
export const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);
export const normalize = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
export const dateFr = (t, o) => new Date(t).toLocaleDateString('fr-FR', o);
export const shortName = (n) => { const p = String(n || '').trim().split(/\s+/); return p[0] + (p[1] ? ' ' + p[1][0] + '.' : ''); };
export const initials = (n) => String(n || '').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase();
/** a slug for new ids: "Poulet DG" → "poulet_dg" */
export const slug = (t, max = 20) => normalize(t).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, max);
