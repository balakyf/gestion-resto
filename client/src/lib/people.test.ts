import { describe, it, expect } from 'vitest';
import { addDays, addMonths, mondayOf, monthName, telText } from './people';
import { audience, fill, firstName, smsLink, waLink } from '../screens/manager/Clients';
import type { Client } from './types';

const cl = (o: Partial<Client>): Client => ({ id: 'c', name: 'M. Lawson', tel: '91457802', wa: true, optin: true, tags: [], birthday: '', note: '', ...o });

describe('people helpers', () => {
  it('dates: weeks start on Monday, months roll over', () => {
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
    expect(mondayOf('2026-11-30')).toBe('2026-11-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(monthName('2026-11')).toBe('novembre 2026');
    expect(telText('91457802')).toBe('91 45 78 02');
  });

  it('messages: first names, links with the Togo code', () => {
    expect(firstName('M. Lawson')).toBe('Lawson');
    expect(firstName('Kossi Amegah')).toBe('Kossi');
    expect(firstName('Famille Agbeko')).toBe('Agbeko');
    expect(fill('Bonjour {prénom} !', cl({}))).toBe('Bonjour Lawson !');
    expect(waLink('91457802', 'Bonjour à vous')).toBe('https://wa.me/22891457802?text=Bonjour%20%C3%A0%20vous');
    expect(smsLink('22891457802', 'Salut')).toBe('sms:+22891457802?body=Salut');
  });

  it('audiences: loyal, inactive for 30 days, birthday this month', () => {
    const now = new Date(2026, 11, 4).getTime(), D = 86400000;
    const list = [cl({ id: 'a', birthday: '12-25' }), cl({ id: 'b', since: now - 40 * D }), cl({ id: 'c', since: now - 2 * D })];
    const stats = { a: { visits: 6, spent: 0, last: now - D }, c: { visits: 1, spent: 0, last: now - 31 * D } };
    expect(audience(list, stats, 'fideles', now).map(c => c.id)).toEqual(['a']);
    expect(audience(list, stats, 'inactifs', now).map(c => c.id)).toEqual(['b', 'c']);
    expect(audience(list, stats, 'anniv', now).map(c => c.id)).toEqual(['a']);
    expect(audience(list, stats, 'tous', now)).toHaveLength(3);
  });
});
