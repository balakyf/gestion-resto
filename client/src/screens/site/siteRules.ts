// The website's small rules: which days and times can be booked, what is wrong in a form, the bar cards built
// from the real menu, and a few labels. The server checks the forms again (server/src/site.ts, same values).
import type { Hours, Item } from '../../lib/types';
import { telDigits } from '../qr/deliveryRules';

export const BOOK_TIMES = ['12:00', '12:30', '13:00', '13:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30'];
export const BOOK_ZONES = ['Sans préférence', 'Esplanade', 'Terrasse', 'Paillote'];
export const EVENT_TYPES = ['Anniversaire', 'Dot & mariage', 'Entreprise', 'Baptême & famille'];
export const EVENT_SPACES = ['Paillote', 'Terrasse', 'Esplanade', 'Tout le village'];
export const MAX_PEOPLE = 8, MIN_GUESTS = 9, MAX_GUESTS = 500;

const DAY = 86400000;
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay();
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** today (AAAA-MM-JJ) and the minute of the day, in Lomé (UTC all year) */
export const lomeNow = (now = Date.now()): { today: string; nowMin: number } => {
  const d = new Date(now);
  return { today: d.toISOString().slice(0, 10), nowMin: d.getUTCHours() * 60 + d.getUTCMinutes() };
};

/** the open days (weekdays from the delivery hours) from today to `ahead` days later */
export function bookDays(days: number[], today: string, ahead = 60, nowMin?: number): string[] {
  const out: string[] = [];
  for (let i = 0; i <= ahead; i++) {
    const d = addDays(today, i);
    // today goes away once its last booking time has passed (given the current minute)
    if (i === 0 && nowMin !== undefined && !bookTimes(d, today, nowMin).length) continue;
    if (days.includes(weekday(d))) out.push(d);
  }
  return out;
}

/** the booking times of a day; today, only those still to come */
export const bookTimes = (day: string, today: string, nowMin: number): string[] => (day === today ? BOOK_TIMES.filter(t => toMin(t) > nowMin) : BOOK_TIMES.slice());

export const eventDays = (today: string): { min: string; max: string } => ({ min: addDays(today, 1), max: addDays(today, 365) });

const person = (name: string, tel: string): string =>
  !name.trim() ? 'Indiquez votre nom.' : !/^\d{8}$/.test(telDigits(tel)) ? 'Indiquez un numéro de téléphone à 8 chiffres.' : '';

export function bookingError(f: { day: string; at: string; n: number; name: string; tel: string }, ctx: { days: number[]; today: string; nowMin: number }): string {
  if (!f.day) return 'Choisissez une date.';
  if (!bookDays(ctx.days, ctx.today).includes(f.day)) return 'Nous sommes fermés ce jour-là. Choisissez une autre date.';
  if (!BOOK_TIMES.includes(f.at)) return 'Choisissez une heure.';
  if (!bookTimes(f.day, ctx.today, ctx.nowMin).includes(f.at)) return 'Cette heure est passée. Choisissez une heure plus tard.';
  if (!(f.n >= 1)) return 'Indiquez le nombre de personnes.';
  if (f.n > MAX_PEOPLE) return 'Plus de 8 personnes ? Faites une demande d’événement.';
  return person(f.name, f.tel);
}

export function eventError(f: { type: string; day: string; space: string; guests: number; name: string; tel: string }, today: string): string {
  if (!EVENT_TYPES.includes(f.type)) return 'Choisissez le type d’événement.';
  const { min, max } = eventDays(today);
  if (!f.day || f.day < min || f.day > max) return 'Choisissez une date à partir de demain, dans l’année qui vient.';
  if (!EVENT_SPACES.includes(f.space)) return 'Choisissez un espace.';
  if (!(f.guests >= MIN_GUESTS && f.guests <= MAX_GUESTS)) return 'Indiquez entre ' + MIN_GUESTS + ' et ' + MAX_GUESTS + ' invités.';
  return person(f.name, f.tel);
}

/** the price a customer pays at least: the cheapest size when the size sets the price */
export function lowestPrice(it: Item): number {
  const g = it.groups.find(x => x.variant);
  return g && g.choices.length ? Math.min(...g.choices.map(c => c[1])) : it.price;
}

export interface BarCard { cat: string; title: string; text: string; from: number; itemId?: string; photo?: string }

/** up to four cards, one per bar category in menu order: its name, its first items, its lowest price, a photo */
export function barCards(cats: { id: string; name: string; dest: string }[], items: Item[]): BarCard[] {
  return cats.filter(c => c.dest === 'bar').map(c => {
    const its = items.filter(i => i.cat === c.id);
    if (!its.length) return null;
    const pic = its.find(i => i.photo);
    return {
      cat: c.id, title: c.name, text: its.slice(0, 4).map(i => i.name).join(', '), from: Math.min(...its.map(lowestPrice)),
      ...(pic ? { itemId: pic.id, photo: pic.photo } : {}),
    };
  }).filter((x): x is BarCard => !!x).slice(0, 4);
}

const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
/** « mardi 8 décembre » */
export const dayLabel = (day: string): string => dayFmt.format(new Date(day + 'T12:00:00Z'));

/** the WhatsApp link of a Togo number, or '' */
export const waLink = (phone: string): string => { const d = telDigits(phone); return /^\d{8}$/.test(d) ? 'https://wa.me/228' + d : ''; };

const WEEK = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
/** « tous les jours, de 11:00 à 22:30 », « du lundi au samedi, … », or the days listed from Monday */
export function hoursLine(h: Hours): string {
  const order = [1, 2, 3, 4, 5, 6, 0], days = order.filter(d => h.days.includes(d)), at = ', de ' + h.from + ' à ' + h.to;
  if (days.length === 7) return 'tous les jours' + at;
  const run = days.length > 2 && order.indexOf(days[days.length - 1]) - order.indexOf(days[0]) === days.length - 1;
  if (run) return 'du ' + WEEK[days[0]] + ' au ' + WEEK[days[days.length - 1]] + at;
  const names = days.map(d => WEEK[d]);
  return (names.length > 1 ? names.slice(0, -1).join(', ') + ' et ' + names[names.length - 1] : names[0] || 'fermé') + at;
}

export interface SiteCat { id: string; name: string; dest: 'cuisine' | 'bar'; ids: string[] }
/** the categories as the website shows them: each group of `merge` becomes one card named by the group, where its
 *  first category stands, with its categories' dishes in the group's order. A group with only one of its categories
 *  on the menu leaves it alone. The back office, tablets and QR menu keep the real categories. */
export function siteCats(cats: { id: string; name: string; dest: 'cuisine' | 'bar' }[], merge: { name: string; ids: string[] }[]): SiteCat[] {
  const out: SiteCat[] = [];
  const done = new Set<string>();
  for (const c of cats) {
    if (done.has(c.id)) continue;
    const g = merge.find(m => m.ids.includes(c.id));
    const here = g ? g.ids.filter(id => cats.some(x => x.id === id && x.dest === c.dest)) : [];
    if (!g || here.length < 2) { out.push({ ...c, ids: [c.id] }); continue; }
    here.forEach(id => done.add(id));
    out.push({ id: here[0], name: g.name, dest: c.dest, ids: here });
  }
  return out;
}
