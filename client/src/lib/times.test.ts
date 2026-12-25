import { describe, it, expect } from 'vitest';
import { evolution, fmtMin, levelOf, worstOf } from './times';

describe('service times', () => {
  it('keeps the usual colours when a category has no limit', () => {
    expect([11.9, 12, 19.9, 20].map(m => levelOf(m, undefined, 'cuisine'))).toEqual(['ok', 'warn', 'warn', 'bad']);
    expect([3.9, 4, 7.9, 8].map(m => levelOf(m, undefined, 'bar'))).toEqual(['ok', 'warn', 'warn', 'bad']);
  });
  it('follows the limit of the category', () => {
    expect([20, 21, 34, 35].map(m => levelOf(m, 35, 'cuisine'))).toEqual(['ok', 'warn', 'warn', 'bad']);
  });
  it('a ticket takes the colour of its most urgent dish', () => {
    expect(worstOf(['ok', 'bad', 'warn'])).toBe('bad');
    expect(worstOf(['ok', 'warn'])).toBe('warn');
    expect(worstOf([])).toBe('ok');
  });
  it('writes times the French way', () => {
    expect([null, 0.75, 2.5, 3, 9.96, 18.4, 59.7, 65].map(fmtMin)).toEqual(['—', '45 s', '2,5 min', '3 min', '10 min', '18 min', '1 h 00', '1 h 05']);
  });
  it('groups a long period by week, then by month, each dish counting once', () => {
    const days = [{ day: '2026-12-13', n: 1, avg: 30, late: 1 }, { day: '2026-12-14', n: 1, avg: 10, late: 0 }, { day: '2026-12-20', n: 3, avg: 20, late: 2 }];
    expect(evolution(days, '2026-12-01', '2026-12-31').points).toHaveLength(3);
    // the 13th is a Sunday, the 14th a Monday
    expect(evolution(days, '2026-10-01', '2026-12-31')).toEqual({ step: 'week', points: [{ key: '2026-12-07', n: 1, avg: 30, late: 1 }, { key: '2026-12-14', n: 4, avg: 17.5, late: 2 }] });
    expect(evolution(days, '2026-01-01', '2026-12-31')).toEqual({ step: 'month', points: [{ key: '2026-12-01', n: 5, avg: 20, late: 3 }] });
  });
});
