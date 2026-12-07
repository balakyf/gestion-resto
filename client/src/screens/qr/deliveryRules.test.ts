import { describe, expect, it } from 'vitest';
import { LABEL, closedText, isFinal, keepOrders, stepOf, telDigits } from './deliveryRules';

describe('delivery page rules', () => {
  it('reads a Togo phone written in different ways', () => {
    for (const t of ['90 12 34 56', '+228 90123456', '22890123456', '90-12-34-56']) expect(telDigits(t)).toBe('90123456');
    expect(telDigits('9012')).toBe('9012');
  });

  it('keeps the last 5 orders of the last 24 hours, newest first', () => {
    const now = 100 * 3600000;
    const list = [{ id: 'old', at: now - 25 * 3600000 }, ...[1, 2, 3, 4, 5, 6].map(i => ({ id: 'w' + i, at: now - i * 60000 })), { id: '', at: now }, null];
    expect(keepOrders(list as any, now).map(o => o.id)).toEqual(['w1', 'w2', 'w3', 'w4', 'w5']);
  });

  it('shows the steps in order, and stops polling at the end', () => {
    expect(['waiting', 'confirmed', 'preparing', 'ready', 'out', 'delivered'].map(stepOf)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(LABEL).toMatchObject({ waiting: 'En attente d’appel', refused: 'Refusée', confirmed: 'Confirmée', preparing: 'En préparation', ready: 'Prête', out: 'En route', delivered: 'Livrée', cancelled: 'Annulée' });
    expect(['delivered', 'refused', 'cancelled'].every(isFinal)).toBe(true);
    expect(isFinal('out')).toBe(false);
  });

  it('says why ordering is closed', () => {
    expect(closedText('hours', { from: '11:00', to: '22:30', days: [] })).toBe('Fermé pour le moment. Commandes en ligne de 11:00 à 22:30.');
    expect(closedText('paused', { from: '11:00', to: '22:30', days: [] })).toBe('Nous ne prenons plus de commandes en ligne pour le moment. Réessayez un peu plus tard.');
  });
});
