// The sheet where a customer picks a dish's choices (size, side, extras), the quantity and a note. Shared by the
// table menu (QrMenu.tsx) and the website (screens/site). A supplement the kitchen took off sale cannot be picked.
import { useState } from 'react';
import { fmt } from '../../lib/format';
import { unitFor } from '../../lib/money';
import type { Item } from '../../lib/types';
import { FitPhoto, Icon, Sheet, cx } from '../../ui/ui';

/** a menu item as the public menu sends it: `photo` is a version tag for /api/qr/photo/<id> */
export type QItem = Item & { photo?: string };

const F = (n: number) => fmt(n) + ' F';

/** `off`: « Épuisé » or « Prêt à 19:45 » for a supplement the kitchen took off sale, else empty */
export function ItemSheet({ it, off, onClose, onAdd }: { it: QItem; off: (name: string) => string; onClose: () => void; onAdd: (qty: number, sel: Record<number, number[]>, note: string) => void }) {
  const [sel, setSel] = useState<Record<number, number[]>>({});
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const offC = (gi: number, ci: number) => (it.groups[gi].variant ? '' : off(it.groups[gi].choices[ci][0]));
  const pick = (gi: number, ci: number) => {
    const g = it.groups[gi], cur = sel[gi] || [];
    if (offC(gi, ci)) return;
    setSel({ ...sel, [gi]: g.multi ? (cur.includes(ci) ? cur.filter(x => x !== ci) : cur.concat(ci)) : (cur.includes(ci) && !g.req ? [] : [ci]) });
  };
  const missing = it.groups.filter((g, gi) => g.req && !(sel[gi] || []).length).map(g => g.label.toLowerCase());
  const r = unitFor(it, sel);
  return (
    <Sheet title={it.name} sub={(it.groups.some(g => g.variant) ? 'dès ' : '') + F(it.price)} onClose={onClose} className="qr-sheet"
      foot={<>
        <span className="qr-step">
          <button type="button" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Un de moins"><Icon name="remove" /></button>
          <b className="tnum">{qty}</b>
          <button type="button" onClick={() => setQty(qty + 1)} aria-label="Un de plus"><Icon name="add" /></button>
        </span>
        <button type="button" className="qr-btn dark grow" disabled={missing.length > 0} onClick={() => onAdd(qty, sel, note.trim())}>
          {missing.length ? 'Choisir : ' + missing.join(', ') : 'Ajouter · ' + F(r.unit * qty)}
        </button>
      </>}>
      {it.photo && <FitPhoto className="qr-sheet-ph" src={'/api/qr/photo/' + encodeURIComponent(it.id) + '?v=' + it.photo} />}
      {it.desc && <p className="qr-sheet-desc">{it.desc}</p>}
      {it.groups.map((g, gi) => {
        const picked = sel[gi] || [];
        return (
          <div key={gi} className="qr-group">
            <div className="qr-group-head"><b>{g.label}</b><span className={cx(g.req && !picked.length ? 'req' : 'faint')}>{g.multi ? 'Plusieurs choix' : g.req ? 'Obligatoire' : 'Facultatif'}</span></div>
            <div className="qr-chips">
              {g.choices.map((c, ci) => (
                <button key={ci} type="button" className={cx('qr-chip', picked.includes(ci) && 'on', offC(gi, ci) && 'off')} disabled={!!offC(gi, ci)} onClick={() => pick(gi, ci)}>
                  {c[0]}{offC(gi, ci) ? <small>{offC(gi, ci)}</small> : (g.variant || c[1] > 0) && <small>{g.variant ? F(c[1]) : '+' + fmt(c[1])}</small>}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <label className="qr-field">Une précision ?
        <input className="input" value={note} maxLength={140} onChange={e => setNote(e.target.value)} placeholder="Ex. : bien cuit, sans piment" />
      </label>
    </Sheet>
  );
}
