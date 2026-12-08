// Splitting a bill, moving items to another table, moving or merging a whole table, and handing tables over.
import { useMemo, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { covers, fmt, money, plural } from '../../lib/format';
import { billTotal } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import type { Line } from '../../lib/types';
import { Avatar, Btn, Chip, Icon, Seg, Sheet, Stepper, cx } from '../../ui/ui';
import { handOver, movable, moveLines, moveTable, splitId, type MoveResult } from './actions';
import type { TabletScreen } from './Tablet';

type Mode = 'items' | 'equal' | 'table';

/** equal parts in amounts a customer can pay: rounded up to 25 F, the last part takes what is left */
export function partsOf(total: number, n: number): number[] {
  if (n <= 1 || total <= 0) return [total];
  const each = Math.ceil(total / n / 25) * 25, last = total - each * (n - 1);
  if (last <= 0) { const base = Math.floor(total / n); return Array.from({ length: n }, (_, i) => base + (i < total - base * n ? 1 : 0)); }
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? last : each));
}

export function SplitSheet({ tid, me, onClose, go }: { tid: string; me: string; onClose: () => void; go: (s: TabletScreen) => void }) {
  const st = useAppState(), refs = useRefs(), store = getStore();
  const o = st.orders[tid];
  const [mode, setMode] = useState<Mode>('items');
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [dest, setDest] = useState<string>(''); // '' = a new bill
  const [parts, setParts] = useState(2);
  const [tbl, setTbl] = useState('');
  const lines = useMemo(() => (o ? movable(o) : []), [o]);

  // tables this waiter can send to: their own dining tables and the free ones, zone by zone
  const mineOpen = Object.keys(st.orders).filter(k => k !== tid && st.orders[k].w === me && !st.orders[k].kind).sort();
  const free = refs.tables.filter(t => !st.orders[t.id]);
  const byZone = refs.zones.map(z => ({ z, ts: free.filter(t => t.zone === z.id) })).filter(x => x.ts.length);
  if (!o) return null;

  const title = orderTitle(tid, o);
  const nPicked = Object.values(picks).reduce((a, n) => a + n, 0);
  const amount = lines.reduce((a, l) => a + (picks[l.uid] || 0) * l.unit, 0);
  const total = billTotal(o);
  const newId = splitId(st, tid);
  const nDraft = o.lines.filter(l => l.status === 'draft').length;
  const setN = (l: Line, n: number) => setPicks(p => ({ ...p, [l.uid]: Math.max(0, Math.min(l.qty, n)) }));
  const all = nPicked > 0 && lines.every(l => (picks[l.uid] || 0) === l.qty);

  const doItems = () => {
    if (!nPicked) return;
    const out: { r: MoveResult } = { r: null };
    store.update(moveLines(tid, picks, dest || null, me, out));
    if (!out.r) return toast('La table a changé entre-temps : vérifiez et recommencez', true);
    toast(plural(out.r.n, 'article déplacé', 'articles déplacés') + ' vers ' + (dest ? 'la table ' + dest : 'la nouvelle addition ' + out.r.to) + ' · redemandez l’addition');
    onClose();
    if (!getStore().state.orders[tid]) go({ k: 'order', tid: out.r.to });
  };
  const doTable = () => {
    if (!tbl) return;
    const out: { r: MoveResult } = { r: null };
    const merge = !!st.orders[tbl];
    store.update(moveTable(tid, tbl, me, out));
    if (!out.r) return toast('La table a changé entre-temps : vérifiez et recommencez', true);
    toast(merge ? title + ' regroupée avec la table ' + tbl : title + ' transférée en ' + tbl);
    onClose();
    go({ k: 'order', tid: tbl });
  };
  const doEqual = () => { onClose(); go({ k: 'bill', tid, parts }); };

  const foot = mode === 'items'
    ? <><span className="split-sum muted">{nPicked ? plural(nPicked, 'article', 'articles') + ' · ' + money(amount) : 'Choisissez les articles à séparer'}</span>
      <Btn variant="primary" size="lg" icon={dest ? 'move_down' : 'call_split'} disabled={!nPicked} onClick={doItems}>{dest ? 'Déplacer vers ' + dest : 'Créer l’addition ' + newId}</Btn></>
    : mode === 'equal'
      ? <><span className="split-sum muted">{plural(parts, 'part', 'parts')} · {money(total)}</span><Btn variant="primary" size="lg" icon="tablet" disabled={total <= 0} onClick={doEqual}>Afficher sur la tablette</Btn></>
      : <><span className="split-sum muted">{tbl ? (st.orders[tbl] ? 'Regrouper ' + tid + ' avec la table ' + tbl : 'Transférer ' + tid + ' en ' + tbl) : 'Choisissez une table'}</span>
        <Btn variant="primary" size="lg" icon={tbl && st.orders[tbl] ? 'merge' : 'swap_horiz'} disabled={!tbl || !!o.discount || !!o.kind} onClick={doTable}>{tbl && st.orders[tbl] ? 'Regrouper' : 'Transférer'}</Btn></>;

  return (
    <Sheet title={'Séparer ou transférer · ' + title} sub={[money(total), covers(o.g)].filter(Boolean).join(' · ')} onClose={onClose} width="wide" className="split" foot={foot}>
      <Seg<Mode> block value={mode} onChange={setMode} options={[['items', 'Par articles'], ['equal', 'Parts égales'], ['table', o.kind ? 'Commande entière' : 'Toute la table']]} />

      {mode === 'items' && (
        <>
          {nDraft > 0 && <div className="note-box info"><Icon name="info" size={19} />{plural(nDraft, 'article pas encore envoyé reste', 'articles pas encore envoyés restent')} sur {title}.</div>}
          <div className="split-head"><b>Articles</b><button type="button" className="link-btn" onClick={() => setPicks(all ? {} : Object.fromEntries(lines.map(l => [l.uid, l.qty])))}>{all ? 'Tout retirer' : 'Tout prendre'}</button></div>
          <div className="split-lines">
            {lines.map(l => {
              const n = picks[l.uid] || 0;
              return (
                <div key={l.uid} className={cx('split-line', n > 0 && 'on')}>
                  <button type="button" className="split-tap" onClick={() => setN(l, n ? 0 : l.qty)}>
                    <span className={cx('split-check', n > 0 && 'on')}>{n > 0 && <Icon name="check" size={18} />}</span>
                    <span className="grow"><b>{l.qty} × {l.name}</b>{l.detail && <small className="faint">{l.detail}</small>}</span>
                    <span className="tnum muted">{fmt(l.unit)} F</span>
                  </button>
                  {l.qty > 1 && <Stepper value={n} min={0} onMinus={() => setN(l, n - 1)} onPlus={() => setN(l, n + 1)} label={'Quantité de ' + l.name} />}
                </div>
              );
            })}
            {!lines.length && <p className="faint">Aucun article envoyé sur cette table.</p>}
          </div>
          <div className="split-head"><b>Vers</b></div>
          <div className="chips">
            <Chip on={!dest} onClick={() => setDest('')} sub="paiement séparé"><Icon name="call_split" size={18} />Nouvelle addition {newId}</Chip>
            {mineOpen.map(k => <Chip key={k} on={dest === k} onClick={() => setDest(k)} sub="ma table">{k}</Chip>)}
          </div>
          {!o.kind && byZone.length > 0 && <details className="split-free"><summary>Une table libre</summary>
            {byZone.map(({ z, ts }) => <div key={z.id} className="split-zone"><span className="faint">{z.name}</span><div className="chips">{ts.map(t => <Chip key={t.id} size="sm" on={dest === t.id} onClick={() => setDest(t.id)}>{t.id}</Chip>)}</div></div>)}
          </details>}
        </>
      )}

      {mode === 'equal' && (
        <>
          <div className="kv"><span className="muted">Nombre de personnes</span><Stepper value={parts} min={2} onMinus={() => setParts(Math.max(2, parts - 1))} onPlus={() => setParts(Math.min(30, parts + 1))} label="Nombre de parts" /></div>
          <div className="split-parts">
            {partsOf(total, parts).map((p, i) => <div key={i} className="split-part"><span className="muted">Part {i + 1}</span><b className="tnum">{money(p)}</b></div>)}
          </div>
          <p className="faint">Chacun paie sa part en espèces : vous remettez le total à la caisse, comme d’habitude. Pour que chacun ait son propre ticket, séparez plutôt par articles.</p>
        </>
      )}

      {mode === 'table' && (
        o.discount ? <div className="note-box warn"><Icon name="sell" size={19} />Cette table a une remise : seul le manager peut la déplacer.</div>
          : o.kind ? <div className="note-box info"><Icon name="info" size={19} />Une commande à emporter ou en livraison ne se déplace pas sur une table. Séparez-la par articles si besoin.</div>
            : <>
              {mineOpen.length > 0 && <><div className="split-head"><b>Regrouper avec une de mes tables</b></div>
                <div className="chips">{mineOpen.map(k => <Chip key={k} on={tbl === k} onClick={() => setTbl(k)} sub={money(billTotal(st.orders[k]))}>{k}</Chip>)}</div></>}
              <div className="split-head"><b>Transférer sur une table libre</b></div>
              {byZone.map(({ z, ts }) => <div key={z.id} className="split-zone"><span className="faint">{z.name}</span><div className="chips">{ts.map(t => <Chip key={t.id} on={tbl === t.id} onClick={() => setTbl(t.id)} sub={t.seats + ' pl.'}>{t.id}</Chip>)}</div></div>)}
              {!byZone.length && <p className="faint">Aucune table libre pour l’instant.</p>}
            </>
      )}
    </Sheet>
  );
}

/** End of shift: give some or all of this waiter's tables to a colleague. */
export function HandoverSheet({ me, onClose }: { me: string; onClose: () => void }) {
  const st = useAppState(), refs = useRefs(), store = getStore();
  const mine = Object.keys(st.orders).filter(k => st.orders[k].w === me).sort();
  const [pick, setPick] = useState<string[]>(mine);
  const [to, setTo] = useState('');
  const team = refs.waiters.filter(p => p.id !== me && p.status !== 'suspended');
  const who = refs.person(to);
  const give = () => {
    if (!to || !pick.length || !who) return;
    store.update(handOver(pick, to, me, who.short));
    toast(plural(pick.length, 'table confiée', 'tables confiées') + ' à ' + who.short);
    onClose();
  };
  return (
    <Sheet title="Passer mes tables" sub="Fin de service : un collègue reprend vos tables, sans passer par le manager." onClose={onClose} width="wide"
      foot={<><span className="split-sum muted">{pick.length ? plural(pick.length, 'table', 'tables') + ' · ' + money(pick.reduce((a, k) => a + (st.orders[k] ? billTotal(st.orders[k]) : 0), 0)) : 'Aucune table choisie'}</span>
        <Btn variant="primary" size="lg" icon="handshake" disabled={!to || !pick.length} onClick={give}>{who ? 'Confier à ' + who.short : 'Choisissez un collègue'}</Btn></>}>
      <div className="split-head"><b>À qui ?</b></div>
      <div className="hand-team">
        {team.map(p => (
          <button key={p.id} type="button" className={cx('hand-who', to === p.id && 'on')} onClick={() => setTo(p.id)}>
            <Avatar ini={p.ini} /><span className="grow"><b>{p.short}</b><small className="faint">{plural(Object.values(st.orders).filter(x => x.w === p.id).length, 'table en cours', 'tables en cours')}</small></span>
            {to === p.id && <Icon name="check_circle" fill />}
          </button>
        ))}
        {!team.length && <p className="faint">Aucun autre serveur n’a accès à la tablette.</p>}
      </div>
      <div className="split-head"><b>Tables</b><button type="button" className="link-btn" onClick={() => setPick(pick.length === mine.length ? [] : mine)}>{pick.length === mine.length ? 'Tout retirer' : 'Tout prendre'}</button></div>
      <div className="chips">
        {mine.map(k => <Chip key={k} on={pick.includes(k)} onClick={() => setPick(pick.includes(k) ? pick.filter(x => x !== k) : pick.concat(k))} sub={money(billTotal(st.orders[k]))}>{orderTitle(k, st.orders[k])}</Chip>)}
        {!mine.length && <p className="faint">Vous n’avez aucune table en cours.</p>}
      </div>
      <p className="faint">Les additions déjà demandées passent avec la table : le collègue les remet à la caisse.</p>
    </Sheet>
  );
}
