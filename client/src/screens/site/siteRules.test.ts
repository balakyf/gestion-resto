import { describe, expect, it } from 'vitest';
import type { Item } from '../../lib/types';
import { BOOK_TIMES, barCards, hoursLine, bookDays, bookTimes, bookingError, dayLabel, eventDays, eventError, lowestPrice, siteCats, waLink } from './siteRules';

const ALL = [0, 1, 2, 3, 4, 5, 6];
const item = (id: string, cat: string, price: number, o: Partial<Item> = {}): Item => ({ id, name: id[0].toUpperCase() + id.slice(1), cat, price, groups: [], ...o });

describe('website rules', () => {
  it('offers every open day from today, two months ahead', () => {
    const all = bookDays(ALL, '2026-12-07');
    expect(all).toHaveLength(61);
    expect(all[0]).toBe('2026-12-07');
    expect(all[60]).toBe('2027-02-05');
    const noSunday = bookDays([1, 2, 3, 4, 5, 6], '2026-12-07', 7);
    expect(noSunday).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14']);
  });

  it('offers only the times still to come today', () => {
    expect(BOOK_TIMES).toEqual(['12:00', '12:30', '13:00', '13:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30']);
    expect(bookTimes('2026-12-07', '2026-12-07', 12 * 60)).toEqual(BOOK_TIMES.slice(1));
    expect(bookTimes('2026-12-07', '2026-12-07', 21 * 60 + 30)).toEqual([]);
    expect(bookTimes('2026-12-08', '2026-12-07', 23 * 60)).toEqual(BOOK_TIMES);
  });

  it('leaves today out once its last booking time has passed', () => {
    expect(bookDays(ALL, '2026-12-07', 2, 21 * 60)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
    expect(bookDays(ALL, '2026-12-07', 2, 21 * 60 + 30)).toEqual(['2026-12-08', '2026-12-09']);
  });

  it('explains what is wrong in a booking', () => {
    const ctx = { days: ALL, today: '2026-12-07', nowMin: 12 * 60 };
    const ok = { day: '2026-12-08', at: '19:30', n: 4, name: 'Afi', tel: '90 12 34 56' };
    expect(bookingError(ok, ctx)).toBe('');
    expect(bookingError({ ...ok, n: 9 }, ctx)).toBe('Plus de 8 personnes ? Faites une demande d’événement.');
    expect(bookingError({ ...ok, tel: '9012' }, ctx)).toBe('Indiquez un numéro de téléphone à 8 chiffres.');
    expect(bookingError({ ...ok, name: ' ' }, ctx)).toBe('Indiquez votre nom.');
    expect(bookingError({ ...ok, day: '2026-12-07', at: '12:00' }, ctx)).toBe('Cette heure est passée. Choisissez une heure plus tard.');
    expect(bookingError({ ...ok, day: '' }, ctx)).toBe('Choisissez une date.');
  });

  it('explains what is wrong in an event request', () => {
    const ok = { type: 'Anniversaire', day: '2027-01-15', space: 'Paillote', guests: 40, name: 'Kossi', tel: '91000000' };
    expect(eventError(ok, '2026-12-07')).toBe('');
    expect(eventError({ ...ok, guests: 8 }, '2026-12-07')).toBe('Indiquez entre 9 et 500 invités.');
    expect(eventError({ ...ok, day: '2026-12-07' }, '2026-12-07')).toBe('Choisissez une date à partir de demain, dans l’année qui vient.');
    expect(eventDays('2026-12-07')).toEqual({ min: '2026-12-08', max: '2027-12-07' });
  });

  it('builds the bar cards from the real bar categories', () => {
    const cats = [{ id: 'plats', name: 'Plats', dest: 'cuisine' }, { id: 'bieres', name: 'Bières', dest: 'bar' }, { id: 'cock', name: 'Cocktails', dest: 'bar' },
      { id: 'vins', name: 'Vins', dest: 'bar' }, { id: 'spi', name: 'Spiritueux', dest: 'bar' }, { id: 'eaux', name: 'Eaux', dest: 'bar' }];
    const items = [
      item('riz', 'plats', 3000),
      item('pils', 'bieres', 600, { photo: 'p1', groups: [{ label: 'Taille', req: true, variant: true, choices: [['Grand', 1000], ['Moyen', 800], ['Petit', 600]] }] }),
      item('flag', 'bieres', 700), item('castel', 'bieres', 650), item('awooyo', 'bieres', 700), item('guinness', 'bieres', 1000),
      item('mojito', 'cock', 4000), item('rouge', 'vins', 2000), item('jw', 'spi', 3500), item('eau', 'eaux', 500),
    ];
    const c = barCards(cats, items);
    expect(c.map(x => x.title)).toEqual(['Bières', 'Cocktails', 'Vins', 'Spiritueux']);
    expect(c[0]).toEqual({ cat: 'bieres', title: 'Bières', text: 'Pils, Flag, Castel, Awooyo', from: 600, itemId: 'pils', photo: 'p1' });
    expect(c[1].photo).toBeUndefined();
  });

  it('the lowest price counts the cheapest size', () => {
    expect(lowestPrice(item('x', 'c', 900, { groups: [{ label: 'T', req: true, variant: true, choices: [['G', 1200], ['P', 700]] }] }))).toBe(700);
    expect(lowestPrice(item('y', 'c', 900))).toBe(900);
  });

  it('says the delivery days and hours in words', () => {
    expect(hoursLine({ from: '11:00', to: '22:30', days: ALL })).toBe('tous les jours, de 11:00 à 22:30');
    expect(hoursLine({ from: '11:00', to: '22:30', days: [1, 2, 3, 4, 5, 6] })).toBe('du lundi au samedi, de 11:00 à 22:30');
    expect(hoursLine({ from: '18:00', to: '02:00', days: [5, 6, 1] })).toBe('lundi, vendredi et samedi, de 18:00 à 02:00');
  });

  it('writes days and WhatsApp links for people', () => {
    expect(dayLabel('2026-12-08')).toBe('mardi 8 décembre');
    expect(waLink('+228 70 21 23 23')).toBe('https://wa.me/22870212323');
    expect(waLink('12 34')).toBe('');
  });

  it('shows chicken and guinea fowl as one category on the website, in place of the first', () => {
    const cats = [
      { id: 'signature', name: 'La Signature', dest: 'cuisine' as const },
      { id: 'poulet', name: 'Poulet local braisé', dest: 'cuisine' as const },
      { id: 'pintade', name: 'Pintade braisée', dest: 'cuisine' as const },
      { id: 'fufu', name: 'Fufu du village', dest: 'cuisine' as const },
    ];
    const merge = [{ name: 'Poulet & Pintade braisés', ids: ['poulet', 'pintade'] }];
    expect(siteCats(cats, merge)).toEqual([
      { id: 'signature', name: 'La Signature', dest: 'cuisine', ids: ['signature'] },
      { id: 'poulet', name: 'Poulet & Pintade braisés', dest: 'cuisine', ids: ['poulet', 'pintade'] },
      { id: 'fufu', name: 'Fufu du village', dest: 'cuisine', ids: ['fufu'] },
    ]);
    // one of the two gone from the menu: the other keeps its own name
    expect(siteCats(cats.filter(c => c.id !== 'pintade'), merge).map(c => c.name)).toEqual(['La Signature', 'Poulet local braisé', 'Fufu du village']);
    // the guinea fowl listed first: the group takes its place, chicken still first inside
    expect(siteCats([cats[2], cats[0], cats[1]], merge).map(c => [c.name, c.ids])).toEqual([['Poulet & Pintade braisés', ['poulet', 'pintade']], ['La Signature', ['signature']]]);
  });
});
