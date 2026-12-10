// « Imprimer à la caisse » on the tablet: the till prints the addition (the bill before payment) as soon as it arrives.
// A printed addition is remembered on the device by its table and the time it was asked, so a reload does not
// print it again, while a bill asked again (after the order changed) prints anew.
import { useEffect } from 'react';
import type { Bill } from './bills';

/** an addition asked longer ago than this is not printed by itself (the till was off when it was asked) */
export const MAX_AGE = 10 * 60000;
const KEEP = 12 * 3600000;
const STORE = 'av-printed-bills';

export const billPrintKey = (b: Pick<Bill, 'id' | 'at'>): string => b.id + '@' + b.at;

/** the waiting bills to print now: asked « Imprimer à la caisse », still up to date, recent, not printed yet */
export function billsToPrint(pend: Bill[], printed: Record<string, number>, now: number): Bill[] {
  return pend
    .filter(b => b.status === 'pending' && b.mode === 'print' && !b.outdated && now - b.at < MAX_AGE && !printed[billPrintKey(b)])
    .sort((a, b) => a.at - b.at);
}

function load(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || '{}');
    const out: Record<string, number> = {};
    for (const [k, at] of Object.entries(v && typeof v === 'object' ? v : {})) if (typeof at === 'number' && Date.now() - at < KEEP) out[k] = at;
    return out;
  } catch { return {}; }
}

/** marks an addition printed (by hand or by the till), so automatic printing does not print it again */
export function markBillPrinted(b: Pick<Bill, 'id' | 'at'>): void {
  const p = load();
  p[billPrintKey(b)] = Date.now();
  try { localStorage.setItem(STORE, JSON.stringify(p)); } catch { /* private mode */ }
}

/** prints each new addition asked « Imprimer à la caisse », once on this device */
export function useBillAutoPrint(pend: Bill[], print: (bs: Bill[]) => void): void {
  const key = pend.filter(b => b.mode === 'print' && !b.outdated).map(billPrintKey).join(',');
  useEffect(() => {
    const fresh = billsToPrint(pend, load(), Date.now());
    if (!fresh.length) return;
    for (const b of fresh) markBillPrinted(b);
    print(fresh);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
