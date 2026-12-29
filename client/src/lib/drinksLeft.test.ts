import { describe, expect, it } from 'vitest';
import { overLeft } from './drinksLeft';

const l = (id: string, qty: number, variant?: string) => ({ id, name: id, qty, ...(variant ? { variant } : {}) });

describe('drinks left', () => {
  it('stops an order beyond what is left, adding up the lines of one drink', () => {
    expect(overLeft({ Pils: 2 }, [l('Pils', 2)])).toBeNull();
    expect(overLeft({ Pils: 2 }, [l('Pils', 2), l('Pils', 1)])).toBe('Pils : il en reste 2, pas 3');
    expect(overLeft({ Pils: 0 }, [l('Pils', 1)])).toContain('il n’en reste plus');
  });
  it('counts sizes apart, and lets through what the stock does not follow', () => {
    expect(overLeft({ 'Pils|Grand': 1, 'Pils|Petit': 5 }, [l('Pils', 1, 'Grand'), l('Pils', 5, 'Petit')])).toBeNull();
    expect(overLeft({ 'Pils|Grand': 1 }, [l('Pils', 2, 'Grand')])).toContain('il en reste 1');
    expect(overLeft({}, [l('Sodabi', 50)])).toBeNull();
    expect(overLeft(null, [l('Pils', 50)])).toBeNull();
  });
});
