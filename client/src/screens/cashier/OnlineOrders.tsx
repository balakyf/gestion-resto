// Online orders at the till: the block of orders waiting for the cashier's call, the sheet to accept one (fee,
// items left out) or refuse it, and the header switch that pauses online ordering.
import { useEffect, useRef, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useNow } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ago, hm, money } from '../../lib/format';
import { chime, wakeAudio } from '../../lib/chime';
import { inHours } from '../../lib/hours';
import type { Alert } from '../../lib/types';
import { Btn, Chip, Icon, Sheet, cx } from '../../ui/ui';
import { FEES, acceptWeb, refuseWeb, setPaused, unavailDone, unavailForTill, waitingWeb } from './online';

const REPEAT = 2 * 60000;
const subTotal = (x: Alert) => x.lines.reduce((a, l) => a + l.qty * (l.unit || 0), 0);

export function OnlineOrders({ me, short }: { me: string; short: string }) {
  const st = useAppState();
  const now = useNow(15000);
  const list = waitingWeb(st);
  const un = unavailForTill(st);
  const [open, setOpen] = useState<string | null>(null);

  // a new order rings and shows a toast; while one waits more than 2 minutes, the chime comes back every 2 minutes
  const seen = useRef<Set<string> | null>(null);
  const ids = list.concat(un).map(x => x.id).join(',');
  useEffect(() => {
    if (seen.current) {
      const fresh = list.filter(x => !seen.current!.has(x.id));
      const freshUn = un.filter(x => !seen.current!.has(x.id));
      if (fresh.length) { chime(); toast('Nouvelle commande en ligne · ' + (fresh[fresh.length - 1].cust?.name || '')); }
      else if (freshUn.length) { chime(); toast('Article indisponible · Livraison ' + freshUn[0].table + ' : appelez le client', true); }
    }
    seen.current = new Set(list.concat(un).map(x => x.id));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => { if (waitingWeb(getStore().state).some(x => Date.now() - x.at > REPEAT)) chime(); }, REPEAT);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const wake = () => { wakeAudio(); };
    window.addEventListener('pointerdown', wake);
    return () => window.removeEventListener('pointerdown', wake);
  }, []);

  const cur = open ? list.find(x => x.id === open) : undefined;
  // accepted or refused on another screen meanwhile: the sheet closes
  useEffect(() => { if (open && !cur) setOpen(null); }, [open, cur]);

  if (!list.length && !un.length) return null;
  return (
    <section className="cash-web" aria-label="Commandes en ligne">
      <div className="cash-web-title"><Icon name="delivery_dining" size={19} />Commandes en ligne · {list.length}</div>
      <div className="cash-web-list scroll">
        {un.map(x => {
          const o = st.orders[x.table], tel = o?.cust?.tel || '';
          return (
            <div key={x.id} className="cash-web-card late">
              <span className="cash-web-top"><b className="ellipsis bad-ink">Indisponible · Livraison {x.table}</b><span className="muted tnum">{hm(x.at)}</span></span>
              <span className="ellipsis">{x.lines.map(l => l.qty + ' × ' + l.name).join(', ')}{o?.cust?.name ? ' · ' + o.cust.name : ''}</span>
              <span className="cash-web-sum">
                {tel ? <a className="cash-web-tel small" href={'tel:' + tel}><Icon name="call" size={18} />{tel.replace(/(\d{2})(?=\d)/g, '$1 ')}</a> : <span />}
                <Btn variant="outline" size="sm" icon="check" onClick={() => getStore().update(unavailDone(x.id, short))}>Client prévenu</Btn>
              </span>
            </div>
          );
        })}
        {list.map(x => (
          <button key={x.id} type="button" className={cx('cash-web-card', now - x.at > REPEAT && 'late')} onClick={() => setOpen(x.id)}>
            <span className="cash-web-top"><b className="ellipsis">{x.cust?.name}</b><span className="muted tnum">{hm(x.at)} · il y a {ago(x.at, now)}</span></span>
            <span className="muted ellipsis">{[x.cust?.addr, x.cust?.landmark].filter(Boolean).join(' · ')}</span>
            <span className="cash-web-sum"><span className="muted">{x.lines.reduce((a, l) => a + l.qty, 0)} article(s)</span><b className="tnum">{money(subTotal(x))}</b></span>
          </button>
        ))}
      </div>
      {cur && <AcceptSheet x={cur} me={me} short={short} onClose={() => setOpen(null)} />}
    </section>
  );
}

function AcceptSheet({ x, me, short, onClose }: { x: Alert; me: string; short: string; onClose: () => void }) {
  const [fee, setFee] = useState<number | null>(null);
  const [skip, setSkip] = useState<number[]>([]);
  const kept = x.lines.filter((_, i) => !skip.includes(i));
  const sub = kept.reduce((a, l) => a + l.qty * (l.unit || 0), 0);
  const toggle = (i: number) => setSkip(s => (s.includes(i) ? s.filter(j => j !== i) : [...s, i]));
  const accept = () => {
    if (fee === null || !kept.length) return;
    getStore().update(acceptWeb(x.id, me, short, fee, skip), { onDone: () => toast('Commande acceptée · envoyée en cuisine') });
    onClose();
  };
  const refuse = () => { getStore().update(refuseWeb(x.id, short)); onClose(); };
  const c = x.cust;
  return (
    <Sheet title={'Commande en ligne · ' + (c?.name || '')} sub={'Reçue à ' + hm(x.at) + ' · appelez le client avant d’accepter'} onClose={onClose} width="wide"
      foot={<div className="cash-web-foot">
        <Btn variant="danger-outline" size="lg" icon="block" onClick={refuse}>Refuser</Btn>
        <Btn variant="primary" size="lg" icon="send" onClick={accept} disabled={fee === null || !kept.length}>
          {fee === null ? 'Choisissez les frais de livraison' : 'Accepter et envoyer en cuisine · ' + money(sub + fee)}
        </Btn>
      </div>}>
      <div className="cash-web-cust">
        {c?.tel && <a className="cash-web-tel" href={'tel:' + c.tel}><Icon name="call" />{c.tel.replace(/(\d{2})(?=\d)/g, '$1 ')}</a>}
        <span><Icon name="location_on" size={18} />{c?.addr}</span>
        {c?.landmark && <span><Icon name="signpost" size={18} />{c.landmark}</span>}
        {x.note && <span className="cash-web-note"><Icon name="sticky_note_2" size={18} />{x.note}</span>}
      </div>
      <div className="cash-web-lines">
        {x.lines.map((l, i) => {
          const off = skip.includes(i);
          return (
            <button key={i} type="button" className={cx('cash-web-line', off && 'off')} onClick={() => toggle(i)} aria-pressed={!off}>
              <Icon name={off ? 'check_box_outline_blank' : 'check_box'} />
              <span className="grow"><b>{l.qty} × {l.name}</b>{l.detail && <small>{l.detail}</small>}{l.note && <small>« {l.note} »</small>}{off && <small className="bad-ink">indisponible</small>}</span>
              <span className="tnum">{money(l.qty * (l.unit || 0))}</span>
            </button>
          );
        })}
      </div>
      <div className="cash-web-fee">
        <span className="muted">Frais de livraison</span>
        <div className="chips">{FEES.map(f => <Chip key={f} on={fee === f} onClick={() => setFee(f)}>{money(f)}</Chip>)}</div>
      </div>
      <div className="kv"><span className="muted">Sous-total</span><b className="tnum">{money(sub)}</b></div>
    </Sheet>
  );
}

/** « Commandes en ligne : ouvertes / en pause », and « fermées (horaires) » outside the hours */
export function OnlineSwitch({ short }: { short: string }) {
  const st = useAppState();
  const now = useNow(30000);
  const paused = !!st.online?.paused;
  const hours = inHours(st.settings?.online, new Date(now));
  const label = !hours ? 'fermées (horaires)' : paused ? 'en pause' : 'ouvertes';
  return (
    <Btn variant={!hours || paused ? 'outline' : 'ok'} size="md" icon={!hours ? 'schedule' : paused ? 'pause_circle' : 'language'} className="cash-shift-btn cash-web-sw"
      title={'Commandes en ligne : ' + label + (paused ? ' · toucher pour rouvrir' : ' · toucher pour mettre en pause')}
      onClick={() => getStore().update(setPaused(!paused, short))}>
      <span className="lbl"><span className="long">Commandes en ligne</span><span className="short">En ligne</span> : {label}{!hours && paused ? ' · en pause' : ''}</span>
    </Btn>
  );
}
