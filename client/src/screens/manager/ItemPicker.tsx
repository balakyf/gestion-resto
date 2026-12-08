// Picks one menu item and its options (portion, side, extras), priced from the menu. Used to add an item to an open
// order (Orders.tsx) and to type in a sale afterwards (LateSales.tsx).
import { useState } from 'react';
import { useRefs } from '../../lib/hooks';
import { fmt, money, normalize } from '../../lib/format';
import { unitFor } from '../../lib/money';
import type { Item } from '../../lib/types';
import { Btn, Chip, TextInput, cx } from '../../ui/ui';

export type Picked = { unit: number; detail: string; variant?: string };

/** `outChoice`: a supplement the kitchen took off sale, which cannot be picked (live orders only, not late sales) */
export function ItemPicker({ out, outChoice, onPick, className }: { out?: (id: string) => boolean; outChoice?: (name: string) => boolean; onPick: (it: Item, sel: Record<number, number[]>, p: Picked) => void; className?: string }) {
  const refs = useRefs();
  const [q, setQ] = useState('');
  const [it, setIt] = useState<Item | null>(null);
  const [sel, setSel] = useState<Record<number, number[]>>({});
  // one chip per menu category that has items on sale (kitchen first, then the bar), so drinks are one tap away
  const cats = refs.cats.filter(c => refs.items.some(i => i.cat === c.id)).sort((a, b) => (a.dest === b.dest ? 0 : a.dest === 'bar' ? 1 : -1));
  const [cat, setCat] = useState(() => cats[0]?.id || '');
  const nq = normalize(q.trim());
  // a search looks through the whole menu; otherwise the chosen category is shown in full
  const res = nq ? refs.items.filter(i => normalize(i.name).includes(nq)).slice(0, 24) : refs.items.filter(i => i.cat === (cats.some(c => c.id === cat) ? cat : cats[0]?.id));
  const isOut = (id: string) => !!out?.(id);
  const dest = (i: Item) => refs.destOf(i.cat);

  if (it) {
    const offC = (gi: number, ci: number) => !it.groups[gi].variant && !!outChoice?.(it.groups[gi].choices[ci][0]);
    const missing = it.groups.filter((g, gi) => g.req && !(sel[gi] || []).length);
    const r = unitFor(it, sel);
    const pick = (gi: number, ci: number) => {
      const g = it.groups[gi], cur = sel[gi] || [];
      if (offC(gi, ci)) return;
      setSel({ ...sel, [gi]: g.multi ? (cur.includes(ci) ? cur.filter(x => x !== ci) : cur.concat(ci)) : (cur.includes(ci) && !g.req ? [] : [ci]) });
    };
    return (
      <div className={cx('ord-panel', className)}>
        <div className="kv"><b>{it.name}</b><Btn variant="ghost" size="sm" icon="arrow_back" onClick={() => { setIt(null); setSel({}); }}>Autre article</Btn></div>
        {it.groups.map((g, gi) => (
          <div key={gi} className="ord-zone">
            <span className="muted small">{g.label}{g.multi ? ' · plusieurs choix' : g.req ? '' : ' · facultatif'}</span>
            <div className="chips">{g.choices.map((c, ci) => <Chip key={ci} size="sm" on={(sel[gi] || []).includes(ci)} disabled={offC(gi, ci)} onClick={() => pick(gi, ci)}>{c[0] + (offC(gi, ci) ? ' · épuisé' : g.variant ? ' · ' + fmt(c[1]) : c[1] ? ' +' + fmt(c[1]) : '')}</Chip>)}</div>
          </div>
        ))}
        <Btn variant="primary" size="md" disabled={missing.length > 0} onClick={() => { onPick(it, sel, r); setIt(null); setSel({}); }}>
          {missing.length ? 'Choisir : ' + missing.map(g => g.label.toLowerCase()).join(', ') : 'Ajouter · ' + money(r.unit)}
        </Btn>
      </div>
    );
  }
  return (
    <div className={cx('ord-panel', className)}>
      <TextInput size="sm" value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher un plat ou une boisson" autoFocus />
      {!nq && cats.length > 1 && (
        <div className="chips">
          {cats.map(c => (
            <Chip key={c.id} size="sm" on={c.id === (cats.some(x => x.id === cat) ? cat : cats[0].id)} onClick={() => setCat(c.id)}>
              <i className={cx('dot', c.dest === 'bar' ? 'bar' : 'cui')} />{c.name}
            </Chip>
          ))}
        </div>
      )}
      <div className="ord-results">
        {res.map(i => (
          <button key={i.id} type="button" className={cx('ord-res', isOut(i.id) && 'out')} disabled={isOut(i.id)}
            onClick={() => (i.groups.length ? (setIt(i), setSel({})) : onPick(i, {}, unitFor(i, {})))}>
            <i className={cx('dot', dest(i) === 'bar' ? 'bar' : 'cui')} />
            <span className="grow ellipsis">{i.name}{isOut(i.id) ? ' · épuisé' : ''}</span>
            <span className="tnum muted">{(i.groups.some(g => g.variant) ? 'dès ' : '') + money(i.price)}</span>
          </button>
        ))}
        {!res.length && <span className="faint">Aucun article ne correspond.</span>}
      </div>
    </div>
  );
}
