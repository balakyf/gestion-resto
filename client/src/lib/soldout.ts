// Sold-out rules shared by every screen. A record `soldout:<id>` takes an item, or a supplement, off sale.
// An item uses its own id. A supplement (a choice in an option group, such as « Alloco » in « Accompagnement »)
// uses `opt~` and its name, so marking it once takes it off in every dish that offers it.
// « Pas encore prêt »: the record has `until`. Past that time it counts as on sale again, with nothing to do.
import { normalize } from './format';
import type { Category, Item, SoldOut } from './types';

/** the sold-out id of a supplement, from its name. The server builds the same id (server/src/qr.ts). */
export const optKey = (name: string): string => 'opt~' + normalize(name.trim()).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** off sale right now: sold out, or not ready yet and its time has not come */
export const isOut = (x: SoldOut | undefined | null, now = Date.now()): boolean => !!(x && x.out && (!x.until || x.until > now));
/** a « pas encore prêt » record whose time has passed: the kitchen screen deletes it */
export const isExpired = (x: SoldOut | undefined | null, now = Date.now()): boolean => !!(x && x.out && x.until && x.until <= now);

export const itemOut = (menu: Record<string, SoldOut> | undefined, id: string, now = Date.now()): SoldOut | null => {
  const x = menu?.[id];
  return isOut(x, now) ? x! : null;
};
export const choiceOut = (menu: Record<string, SoldOut> | undefined, name: string, now = Date.now()): SoldOut | null => itemOut(menu, optKey(name), now);

/** short state text: « Épuisé » or « Prêt à 19:45 » */
export const outLabel = (x: SoldOut): string => (x.until ? 'Prêt à ' + new Date(x.until).toTimeString().slice(0, 5) : 'Épuisé');

/** why a drink marked by the stock cannot be put back on sale by hand */
export const stockMsg = (name: string): string => name + ' : stock à 0 au magasin et au bar. Elle revient en vente dès que l’arrivage est enregistré.';

/** a category of supplements sold on their own, such as « Suppléments » or « Accompagnements » */
export const isSupplementCat = (c: Category): boolean => /^(suppl|accomp)/.test(normalize(c.name.trim()));

export interface Supplement { name: string; keys: string[] }

/**
 * Every supplement of a station, once each, sorted by name: the choices of option groups (not sizes, which set
 * the price) and the items of a supplements category. An item with the same name as a choice is the same thing,
 * so one tap marks both.
 */
export function supplements(items: Item[], cats: Category[], dest: 'cuisine' | 'bar'): Supplement[] {
  const mine = new Set(cats.filter(c => c.dest === dest).map(c => c.id));
  const supCats = new Set(cats.filter(c => mine.has(c.id) && isSupplementCat(c)).map(c => c.id));
  const by = new Map<string, Supplement>();
  const add = (name: string, key: string) => {
    const k = optKey(name);
    if (k === 'opt~') return;
    const s = by.get(k) || { name: name.trim().replace(/^\+\s*/, ''), keys: [k] };
    if (!s.keys.includes(key)) s.keys.push(key);
    by.set(k, s);
  };
  for (const it of items) {
    if (!mine.has(it.cat)) continue;
    if (supCats.has(it.cat)) add(it.name, it.id);
    for (const g of it.groups) if (!g.variant) for (const c of g.choices) add(c[0], optKey(c[0]));
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** an order line off sale: its item, or one of the supplements in its detail (« Alloco · Piment ») */
export const lineOut = (menu: Record<string, SoldOut> | undefined, l: { id: string; detail?: string }, now = Date.now()): SoldOut | null =>
  itemOut(menu, l.id, now) || (l.detail || '').split(' · ').map(n => (n.trim() ? choiceOut(menu, n, now) : null)).find(Boolean) || null;
