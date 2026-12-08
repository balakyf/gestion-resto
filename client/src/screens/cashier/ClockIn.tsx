// Clock-in at the till: each person taps their name and types their personal PIN, on arrival and on leaving.
import { useEffect, useState } from 'react';
import { hm } from '../../lib/format';
import { toast } from '../../lib/toast';
import { postApi, useApi } from '../../lib/people';
import { Avatar, Btn, Empty, ErrorLine, Icon, Sheet, cx } from '../../ui/ui';
import '../manager/people.css';

type Person = { id: string; name: string; short: string; ini: string; role: string; in: number | null; planned: string | null };

export function ClockInButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn variant="outline" size="md" icon="badge" className="cash-shift-btn sec" title="Pointage" onClick={() => setOpen(true)}><span className="lbl">Pointage</span></Btn>
      {open && <ClockInSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function ClockInSheet({ onClose }: { onClose: () => void }) {
  const { data, error, reload } = useApi<{ day: string; staff: Person[] }>('/api/team/board');
  const [who, setWho] = useState<Person | null>(null);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (p: string) => {
    if (!who || busy) return;
    setBusy(true);
    const r = await postApi('/api/team/clock', { staff: who.id, pin: p });
    setBusy(false);
    if (!r.ok) { setErr(r.error); setPin(''); return; }
    const d = r.data;
    toast(d.action === 'in' ? 'Bonjour ' + d.name + ' · arrivée ' + hm(d.at) + (d.late > 5 ? ' · retard ' + d.late + ' min' : '') : 'Au revoir ' + d.name + ' · départ ' + hm(d.at));
    setWho(null); setPin(''); setErr(''); reload();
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
