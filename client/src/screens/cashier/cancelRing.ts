// The waiters' cancellation requests at the till: a chime and a message for each new one, whatever view is open,
// and a reminder while one waits. The decision itself is made in the « Commandes » view (manager/Orders.tsx).
import { useEffect, useRef } from 'react';
import { useAppState } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { chime } from '../../lib/chime';
import { orderTitle } from '../../lib/refs';
import { approvalId, approvalsOf, freshApprovals } from '../../lib/orderOps';

/** a request still waiting rings again this often */
const REPEAT = 2 * 60000;

/** returns how many requests wait */
export function useCancelRing(): number {
  const list = approvalsOf(useAppState());
  const seen = useRef<Set<string> | null>(null);
  const ids = list.map(approvalId).join(',');
  useEffect(() => {
    const fresh = freshApprovals(seen.current, list);
    if (fresh.length) {
      const a = fresh[fresh.length - 1];
      chime();
      toast('Annulation demandée · ' + a.l.qty + ' × ' + a.l.name + ' · ' + orderTitle(a.tid, a.o));
    }
    seen.current = new Set(list.map(approvalId));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = list.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(chime, REPEAT);
    return () => clearInterval(t);
  }, [waiting]);
  return list.length;
}
