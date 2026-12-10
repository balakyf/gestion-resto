// Clock-in at the till: each person taps their name and types their personal PIN, on arrival and on leaving.
import { useEffect, useRef, useState } from 'react';
import { hm } from '../../lib/format';
import { toast } from '../../lib/toast';
import { newRid, postApi, useApi } from '../../lib/people';
import { Avatar, Btn, Empty, ErrorLine, Icon, Sheet, cx } from '../../ui/ui';
import '../manager/people.css';

type Person = { id: string; name: string; short: string; ini: string; role: string; in: number | null; planned: string | null };

/** `onOpenChange` lets the till pause its own keyboard shortcuts while PINs are typed here */
export function ClockInButton({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const show = (v: boolean) => { setOpen(v); onOpenChange?.(v); };
  return (
    <>
      <Btn variant="outline" size="md" icon="badge" className="cash-shift-btn sec" title="Pointage" onClick={() => show(true)}><span className="lbl">Pointage</span></Btn>
      {open && <ClockInSheet onClose={() => show(false)} />}
    </>
  );
}

// an attempt whose answer was lost, per person: typed again (even after closing the sheet), the same PIN reuses its
// request id, so an arrival the server already recorded is not turned into a departure
const unsure = new Map<string, { pin: string; rid: string }>();

function ClockInSheet({ onClose }: { onClose: () => void }) {
  const { data, error, reload } = useApi<{ day: string; staff: Person[] }>('/api/team/board');
  const [who, setWho] = useState<Person | null>(null);
  const whoRef = useRef(who);
  whoRef.current = who;
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (p: string) => {
    if (!who || busy) return;
    const staff = who.id;
    const u = unsure.get(staff);
    const rid = u && u.pin === p ? u.rid : newRid();
    setBusy(true);
    const r = await postApi('/api/team/clock', { staff, pin: p }, rid);
    setBusy(false);
    if (!r.ok && r.unsure) unsure.set(staff, { pin: p, rid }); else unsure.delete(staff);
    // the screen may now show someone else: only touch it if it is still this person's
    const mine = whoRef.current?.id === staff;
    if (!r.ok) { if (mine) { setErr(r.error); setPin(''); } return; }
    const d = r.data;
    toast(d.action === 'in' ? 'Bonjour ' + d.name + ' · arrivée ' + hm(d.at) + (d.late > 5 ? ' · retard ' + d.late + ' min' : '') : 'Au revoir ' + d.name + ' · départ ' + hm(d.at));
    if (mine) { setWho(null); setPin(''); setErr(''); }
    reload();
  };
  const key = (k: string) => {
    setErr('');
    if (k === 'del') return setPin(p => p.slice(0, -1));
    const next = (pin + k).slice(0, 8);
    setPin(next);
    if (next.length === 4) void submit(next);
  };
  useEffect(() => {
    if (!who) return;
    const h = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('del'); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  if (who) {
    return (
      <Sheet title={who.name} sub={who.in ? 'Départ · arrivé à ' + hm(who.in) : 'Arrivée' + (who.planned ? ' · prévu à ' + who.planned : '')} width="narrow" onClose={() => { setWho(null); setPin(''); setErr(''); }}>
        <div className="ck-pin">
          <span className="muted">Tapez votre code PIN</span>
          <div className="ck-dots">{[0, 1, 2, 3].map(i => <i key={i} className={cx(i < pin.length && 'on')} />)}</div>
          <div className="ck-pad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) => k === '' ? <span key={i} /> : (
              <button key={i} type="button" disabled={busy} onClick={() => key(k)} aria-label={k === 'del' ? 'Effacer' : k}>{k === 'del' ? <Icon name="backspace" /> : k}</button>
            ))}
          </div>
          <ErrorLine>{err}</ErrorLine>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title="Pointage" sub="Touchez votre nom à l’arrivée et au départ" onClose={onClose} width="wide">
      {!data ? (error ? <Empty icon="cloud_off">{error}</Empty> : <div className="stk-loading"><div className="spinner" /></div>) : (
        <div className="ck-people">
          {data.staff.map(p => (
            <button key={p.id} type="button" className={cx('ck-person', !!p.in && 'in')} onClick={() => { setWho(p); setErr(''); }}>
              <Avatar ini={p.ini} />
              <b>{p.short || p.name}</b>
              <span className="faint small">{p.in ? 'En service depuis ' + hm(p.in) : p.planned ? 'Prévu à ' + p.planned : p.role}</span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
