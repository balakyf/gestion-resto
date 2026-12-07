import { describe, expect, it } from 'vitest';
import { DEFAULT_HOURS, inHours } from './hours';

const at = (iso: string) => new Date(iso);

describe('online ordering hours (same rule as the server)', () => {
  it('default hours are 11:00 to 22:30 every day, in Lomé time', () => {
    expect(DEFAULT_HOURS).toEqual({ from: '11:00', to: '22:30', days: [0, 1, 2, 3, 4, 5, 6] });
    expect(inHours(undefined, at('2026-12-07T10:59:00Z'))).toBe(false);
    expect(inHours(undefined, at('2026-12-07T11:00:00Z'))).toBe(true);
    expect(inHours(undefined, at('2026-12-07T22:29:00Z'))).toBe(true);
    expect(inHours(undefined, at('2026-12-07T22:30:00Z'))).toBe(false);
  });
  it('a closing time before the opening time closes after midnight', () => {
    const h = { from: '18:00', to: '02:00', days: [0, 1, 2, 3, 4, 5, 6] };
    expect(inHours(h, at('2026-12-07T01:30:00Z'))).toBe(true);
    expect(inHours(h, at('2026-12-07T02:00:00Z'))).toBe(false);
    expect(inHours(h, at('2026-12-07T17:59:00Z'))).toBe(false);
  });
  it('a closed day of the week stays closed', () => {
    expect(inHours({ from: '11:00', to: '22:30', days: [1, 2, 3, 4, 5, 6] }, at('2026-12-06T12:00:00Z'))).toBe(false);
  });
});
