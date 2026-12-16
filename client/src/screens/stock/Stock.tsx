// Stock: articles per place, every movement, transfers from the store to the bar and kitchen, and the nightly count.
// The same screen is a page of the back-office and the storekeeper's own screen (/stock).
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { getStore } from '../../lib/store';
import { dateFr, fmt, hm, money, normalize, plural } from '../../lib/format';
import { toast } from '../../lib/toast';
import {
  BUYS, GLASS_UNITS, LOCS, MT, STOCK_CATS, UNITS, WHY, catName, emptyEntry, entryKind, entryValue, isLow, locName, num, packText, qtyText, r3, toBuy, toMove, totalQty, unitPl,
  newRid, stockPost, useMoves, useStock, type Article, type Entry, type Loc, type Transfer,
} from '../../lib/stock';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import { SUPPLY_TABS, SupplyPage, supplyActions, useSuppliers } from './Supply';
import './stock.css';

export type StockTab = 'arts' | 'moves' | 'transfers' | 'count' | 'po' | 'sup' | 'dep';
export const STOCK_TABS: [StockTab, string, string][] = [['arts', 'inventory_2', 'Articles'], ['moves', 'swap_vert', 'Mouvements'], ['transfers', 'move_up', 'Transferts'], ['count', 'fact_check', 'Inventaire'], ...SUPPLY_TABS];

const me = () => getStore().me!;
const canAdjust = () => { const u = me(); return u.access.includes('admin') || (u.access.includes('stock') && u.perms.includes('stockAdj')); };

/** when something happened: 21:04, Hier 21:04, 3 déc. */
function when(t: number): string {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const k = d0.getTime();
  return t >= k ? hm(t) : t >= k - 86400000 ? 'Hier ' + hm(t) : dateFr(t, { day: 'numeric', month: 'short' }) + ' ' + hm(t);
}

/** how many need attention: articles to buy (whole stock under the buy threshold) and transfers waiting */
export function stockBadges(d: ReturnType<typeof useStock>['data']): { low: number; transfers: number } {
  if (!d) return { low: 0, transfers: 0 };
  return { low: d.arts.filter(a => a.active && toBuy(a)).length, transfers: d.transfers.filter(t => t.status !== 'received').length };
}

export function Stock({ tab: ctl, onTab, tabs = true }: { tab?: StockTab; onTab?: (t: StockTab) => void; tabs?: boolean }) {
  const { data, error } = useStock();
  const [own, setOwn] = useState<StockTab>('arts');
  const tab = ctl || own, setTab = onTab || setOwn;
  const [sheet, setSheet] = useState<{ k: 'art'; id: string | null } | { k: 'move'; dir: 'in' | 'out' } | { k: 'tr' } | null>(null);
  if (!data) return error ? <div className="card"><Empty icon="cloud_off" title="Stock indisponible">{error}</Empty></div> : <div className="stk-loading"><div className="spinner" /></div>;
  const b = stockBadges(data);
  const actions: Record<StockTab, ReactNode> = {
    arts: <Btn variant="primary" size="md" icon="add" onClick={() => setSheet({ k: 'art', id: null })}>Nouvel article</Btn>,
    moves: <>
      {canAdjust() && <Btn variant="outline" size="md" icon="remove_circle" onClick={() => setSheet({ k: 'move', dir: 'out' })}>Déclarer une sortie</Btn>}
      <Btn variant="primary" size="md" icon="add_circle" onClick={() => setSheet({ k: 'move', dir: 'in' })}>Enregistrer une entrée</Btn>
    </>,
    transfers: <Btn variant="primary" size="md" icon="add" onClick={() => setSheet({ k: 'tr' })}>Nouveau transfert</Btn>,
    count: null,
    ...supplyActions(),
  };
  return (
    <div className="stk">
      <div className="stk-bar">
        {tabs && (
          <div className="seg stk-tabs" role="tablist">
            {STOCK_TABS.map(([id, icon, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={cx(tab === id && 'on')} onClick={() => setTab(id)}>
                <Icon name={icon} fill={tab === id} />{label}
                {id === 'transfers' && b.transfers > 0 && <span className="stk-badge">{b.transfers}</span>}
                {id === 'arts' && b.low > 0 && <span className="stk-badge bad">{b.low}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="grow" />
        <div className="row-gap">{actions[tab]}</div>
      </div>
      {tab === 'arts' && <Articles onOpen={id => setSheet({ k: 'art', id })} onNew={() => setSheet({ k: 'art', id: null })} />}
      {tab === 'moves' && <Moves />}
      {tab === 'transfers' && <Transfers onNew={() => setSheet({ k: 'tr' })} />}
      {tab === 'count' && <Count />}
      {(tab === 'po' || tab === 'sup' || tab === 'dep') && <SupplyPage tab={tab} />}
      {sheet?.k === 'art' && <ArticleSheet id={sheet.id} onClose={() => setSheet(null)} />}
      {sheet?.k === 'move' && <MoveSheet dir={sheet.dir} onClose={() => setSheet(null)} />}
      {sheet?.k === 'tr' && <TransferSheet onClose={() => setSheet(null)} onDone={() => { setSheet(null); setTab('transfers'); }} />}
    </div>
  );
}

// ---------- articles ----------
function Articles({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const data = useStock().data!;
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const act = data.arts.filter(a => a.active);
  const nLow = act.filter(toBuy).length;
  const nMove = act.filter(toMove).length;
  const nq = normalize(q.trim());
  const list = act.filter(a => (cat === 'all' || (cat === 'low' ? toBuy(a) : cat === 'move' ? toMove(a) : a.cat === cat)) && (!nq || normalize(a.name).includes(nq) || normalize(a.sup || '').includes(nq)))
    .sort((x, y) => STOCK_CATS.findIndex(c => c[0] === x.cat) - STOCK_CATS.findIndex(c => c[0] === y.cat) || x.name.localeCompare(y.name, 'fr'));
  const value = act.reduce((t, a) => t + totalQty(a) * a.cost, 0);
  const lastBar = data.counts.find(c => c.loc === 'bar');
  const byLoc = LOCS.map(([l, n]) => [n, act.reduce((t, a) => t + (a.qty[l] || 0) * a.cost, 0)] as const);

  return (
    <>
      <div className="stk-kpis">
        <div className="card stk-kpi">
          <span className="stk-kpi-label"><span className="stk-kpi-ic"><Icon name="account_balance_wallet" /></span>Valeur du stock</span>
          <b className="tnum">{money(value)}</b>
          <span className="muted small">{byLoc.map(([n, v]) => n + ' ' + fmt(v)).join(' · ')}</span>
        </div>
        <button type="button" className={cx('card stk-kpi link', nLow > 0 && 'alert')} onClick={() => setCat(nLow ? 'low' : 'all')} disabled={!nLow}>
          <span className="stk-kpi-label"><span className={cx('stk-kpi-ic', nLow > 0 && 'bad')}><Icon name={nLow ? 'warning' : 'check_circle'} /></span>À acheter</span>
          <b className="tnum">{nLow}</b>
          <span className="muted small">{nLow ? (nLow > 1 ? 'articles à acheter' : 'article à acheter') + ' · tout le stock compté · voir la liste' : 'rien à acheter'}</span>
        </button>
        <div className="card stk-kpi">
          <span className="stk-kpi-label"><span className="stk-kpi-ic"><Icon name="fact_check" /></span>Dernier inventaire du bar</span>
          <b className={cx('tnum', lastBar && lastBar.value < 0 && 'bad-ink')}>{lastBar ? money(lastBar.value) : '—'}</b>
          <span className="muted small">{lastBar ? when(lastBar.at) + ' · ' + lastBar.who + ' · ' + plural(lastBar.gaps, 'écart', 'écarts') : 'pas encore fait'}</span>
        </div>
      </div>
      {act.length ? (
        <div className="card stk-table">
          <div className="stk-tools">
            <div className="stk-search"><Icon name="search" /><TextInput size="sm" value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher un article ou un fournisseur" /></div>
            <div className="chips">
              <Chip size="sm" on={cat === 'all'} onClick={() => setCat('all')}>Tous · {act.length}</Chip>
              {nLow > 0 && <Chip size="sm" className={cx(cat !== 'low' && 'chip-bad')} on={cat === 'low'} onClick={() => setCat('low')}>À acheter · {nLow}</Chip>}
              {nMove > 0 && <Chip size="sm" on={cat === 'move'} onClick={() => setCat('move')}>À transférer · {nMove}</Chip>}
              {STOCK_CATS.map(([id, name]) => { const n = act.filter(a => a.cat === id).length; return n ? <Chip key={id} size="sm" on={cat === id} onClick={() => setCat(id)}>{name} · {n}</Chip> : null; })}
            </div>
          </div>
          <div className="stk-row th art"><span>Article</span><span>Conditionnement</span>{LOCS.map(([l, n]) => <span key={l} className="num">{n}</span>)}<span className="num">Coût</span><span className="num">Valeur</span></div>
          {list.map(a => (
            <button key={a.id} type="button" className="stk-row art" onClick={() => onOpen(a.id)}>
              <span className="stk-name"><b className="ellipsis">{a.name}</b><span className="faint small ellipsis">{[catName(a.cat), a.sup, a.track === 'i' && 'compté à l’inventaire'].filter(Boolean).join(' · ')}</span></span>
              <span className="muted small">{packText(a)}</span>
              {LOCS.map(([l]) => {
                const v = a.qty[l] || 0, low = l === 'mag' ? toBuy(a) : isLow(a, l), none = !v && !a.min[l];
                return <span key={l} className={cx('num tnum stk-q', low && 'low', v < 0 && 'neg', none && 'none')}>{none ? '—' : qtyText(a, v)}</span>;
              })}
              <span className="num tnum muted">{a.cost ? fmt(a.cost) : '—'}</span>
              <span className="num tnum"><b>{a.cost ? money(totalQty(a) * a.cost) : '—'}</b></span>
            </button>
          ))}
          {!list.length && <Empty small icon="search_off">Aucun article ne correspond.</Empty>}
        </div>
      ) : (
        <div className="card">
          <Empty icon="inventory_2" title="Aucun article en stock" action={<Btn variant="primary" size="md" icon="add" onClick={onNew}>Créer le premier article</Btn>}>
            Créez ce que vous achetez et rangez (bières, spiritueux, poulets, riz…) avec la quantité de départ au magasin, au bar et en cuisine. Reliez-les ensuite à la carte dans Carte & prix : chaque vente sort alors du stock toute seule.
          </Empty>
        </div>
      )}
    </>
  );
}

// ---------- quantity entry ----------
function QtyEntry({ a, value, onChange, counting, size, autoFocus }: { a: Pick<Article, 'unit' | 'buy' | 'use'>; value: Entry; onChange: (e: Entry) => void; counting?: boolean; size?: 'sm'; autoFocus?: boolean }) {
  const k = entryKind(a, counting);
  const clean = (s: string) => s.replace(/[^\d.,]/g, '');
  const l1 = k === 'pack' ? unitPl(a.buy!.unit, 2) : k === 'cl' ? unitPl(a.unit, 2) : unitPl(a.unit, 2);
  return (
    <div className={cx('qty-entry', size)}>
      <div className="input-suffix"><TextInput size={size} inputMode="decimal" value={value.a} onChange={e => onChange({ ...value, a: clean(e.target.value) })} placeholder="0" autoFocus={autoFocus} aria-label={l1} /><span>{l1}</span></div>
      {k !== 'one' && <div className="input-suffix"><TextInput size={size} inputMode="decimal" value={value.b} onChange={e => onChange({ ...value, b: clean(e.target.value) })} placeholder="0" aria-label={k === 'pack' ? a.unit : 'cl'} /><span>{k === 'pack' ? a.unit : 'cl'}</span></div>}
    </div>
  );
}

export function ArtSelect({ value, onChange, loc, size, label }: { value: string; onChange: (id: string) => void; loc?: Loc; size?: 'sm'; label?: string }) {
  const data = useStock().data!;
  const act = data.arts.filter(a => a.active || a.id === value);
  return (
    <select className={cx('input select', size)} value={value} onChange={e => onChange(e.target.value)} aria-label={label}>
      <option value="">Choisir un article</option>
      {STOCK_CATS.map(([id, name]) => {
        const xs = act.filter(a => a.cat === id).sort((x, y) => x.name.localeCompare(y.name, 'fr'));
        return xs.length ? <optgroup key={id} label={name}>{xs.map(a => <option key={a.id} value={a.id}>{a.name + (loc ? ' · ' + qtyText(a, a.qty[loc] || 0) : '')}</option>)}</optgroup> : null;
      })}
    </select>
  );
}

// ---------- movements ----------
const GROUPS: [string, string][] = [['all', 'Tous'], ['vente', 'Ventes'], ['in', 'Entrées'], ['tr', 'Transferts'], ['loss', 'Pertes et repas'], ['inv', 'Inventaires']];

function Moves() {
  const data = useStock().data!;
  const [group, setGroup] = useState('all');
  const [loc, setLoc] = useState<'all' | Loc>('all');
  const { moves } = useMoves({ group, loc, limit: 300 });
  const art = (id: string) => data.arts.find(a => a.id === id);
  return (
    <div className="card stk-table">
      <div className="stk-tools">
        <div className="chips">{GROUPS.map(([id, l]) => <Chip key={id} size="sm" on={group === id} onClick={() => setGroup(id)}>{l}</Chip>)}</div>
        <div className="grow" />
        <Seg value={loc} onChange={setLoc} options={[['all', 'Partout'], ...LOCS] as [('all' | Loc), string][]} />
      </div>
      <div className="stk-row th mv"><span>Quand</span><span>Type</span><span>Article</span><span>Lieu</span><span className="num">Quantité</span><span className="num">Valeur</span><span>Par</span><span>Référence</span></div>
      {moves === null && <div className="stk-loading"><div className="spinner" /></div>}
      {moves?.map(m => {
        const a = art(m.art), T = MT[m.type] || [m.type, 'gray'];
        return (
          <div key={m.id} className="stk-row mv">
            <span className="tnum muted">{when(m.at)}</span>
            <span><span className={cx('pill', T[1])}>{T[0]}</span></span>
            <span className="ellipsis"><b>{a?.name || m.art}</b></span>
            <span className="muted">{locName(m.loc)}</span>
            <span className={cx('num tnum', m.qty < 0 ? 'bad-ink' : 'ok-ink')}><b>{(m.qty > 0 ? '+' : '') + (a ? qtyText(a, m.qty) : fmt(m.qty))}</b></span>
            <span className="num tnum muted">{money(m.qty * m.cost)}</span>
            <span className="muted ellipsis">{m.by}</span>
            <span className="muted small ellipsis" title={m.ref}>{m.ref}</span>
          </div>
        );
      })}
      {moves && !moves.length && <Empty small icon="swap_vert" title="Aucun mouvement">Les réceptions, ventes, transferts, pertes et inventaires apparaissent ici, datés et signés.</Empty>}
    </div>
  );
}

// ---------- transfers ----------
const TRS: Record<Transfer['status'], [string, string]> = { requested: ['À envoyer', 'warn'], sent: ['Envoyé · en route', 'bar'], received: ['Reçu', 'ok'] };

function Transfers({ onNew }: { onNew: () => void }) {
  const data = useStock().data!;
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const rids = useRef<Record<string, string>>({});
  const art = (id: string) => data.arts.find(a => a.id === id);
  const typed = (k: string) => (edit[k] !== undefined && edit[k].trim() !== '' ? r3(Math.max(0, num(edit[k]))) : null);
  /** what leaves the store: what was typed, else what was asked, as far as the store has it */
  const sentOf = (t: Transfer, aid: string, ask: number) => typed(t.id + 's' + aid) ?? Math.max(0, Math.min(ask, art(aid)?.qty.mag || 0));
  const recvOf = (t: Transfer, aid: string, sent: number) => Math.min(sent, typed(t.id + 'r' + aid) ?? sent);
  if (!data.transfers.length) return (
    <div className="card"><Empty icon="move_up" title="Aucun transfert" action={<Btn variant="primary" size="md" icon="add" onClick={onNew}>Préparer un transfert</Btn>}>
      Les boissons et ingrédients passent du magasin au bar ou à la cuisine par un transfert : le magasin l’envoie, puis le bar ou la cuisine confirme ce qu’il a reçu. Les écarts sont enregistrés.
    </Empty></div>
  );
  const run = async (t: Transfer, what: 'send' | 'receive' | 'cancel') => {
    setBusy(t.id + what);
    // every line goes with the quantity on screen, typed or not
    const vals: Record<string, number> = {};
    for (const l of t.lines) vals[l.art] = what === 'send' ? sentOf(t, l.art, l.ask) : recvOf(t, l.art, l.sent || 0);
    const k = t.id + ':' + what, rid = (rids.current[k] ||= newRid());
    const r = await stockPost('/transfers/' + encodeURIComponent(t.id) + '/' + what, what === 'send' ? { sent: vals } : what === 'receive' ? { recv: vals } : {}, rid);
    setBusy('');
    if (!r.ok) return toast(r.error, true);
    delete rids.current[k];
    toast(what === 'send' ? t.id + ' envoyé · ' + (t.to === 'bar' ? 'le bar' : 'la cuisine') + ' doit confirmer la réception'
      : what === 'receive' ? t.id + ' reçu' + (r.data.gaps ? ' · ' + plural(r.data.gaps, 'écart enregistré', 'écarts enregistrés') : ' · tout est arrivé') : t.id + ' annulé');
  };
  return (
    <div className="stk-trs">
      {data.transfers.map(t => {
        const [pl, pc] = TRS[t.status];
        let short = 0;
        const meta = ['Magasin → ' + locName(t.to), 'préparé par ' + t.by + ' ' + when(t.at), t.sentAt && 'envoyé par ' + t.sentBy + ' ' + when(t.sentAt), t.recvAt && 'reçu par ' + t.recvBy + ' ' + when(t.recvAt)].filter(Boolean).join(' · ');
        return (
          <div key={t.id} className="card stk-tr">
            <div className="card-head">
              <div className="grow stk-tr-head"><h3 className="mono">{t.id}</h3><span className={cx('pill', pc)}>{pl}</span><span className="muted small">{meta}</span></div>
            </div>
            <div className="stk-row th tr"><span>Article</span><span className="num">Demandé</span><span className="num">Envoyé</span><span className="num">Reçu</span></div>
            {t.lines.map(l => {
              const a = art(l.art) || { name: l.art, unit: 'btl', buy: null, use: null, qty: { mag: 0, bar: 0, cui: 0 } } as unknown as Article;
              const sv = t.status === 'requested' ? sentOf(t, l.art, l.ask) : l.sent ?? 0;
              const rv = t.status === 'sent' ? recvOf(t, l.art, l.sent || 0) : l.recv;
              if (t.status === 'requested' && sv < l.ask) short += 1;
              const k = (x: string) => t.id + x + l.art;
              const set = (x: string, v: string) => setEdit(e => ({ ...e, [k(x)]: v }));
              return (
                <div key={l.art} className="stk-row tr">
                  <span className="stk-name"><b className="ellipsis">{a.name}</b><span className="faint small">Magasin {qtyText(a, a.qty.mag || 0)} · {locName(t.to)} {qtyText(a, a.qty[t.to] || 0)}</span></span>
                  <span className="num tnum">{qtyText(a, l.ask)}</span>
                  <span className="num">{t.status === 'requested'
                    ? <Mini a={a} value={edit[k('s')] ?? String(sv).replace('.', ',')} onChange={v => set('s', v)} hint={qtyText(a, sv)} />
                    : <span className="tnum">{qtyText(a, sv)}</span>}</span>
                  <span className="num">{t.status === 'sent'
                    ? <Mini a={a} value={edit[k('r')] ?? String(rv).replace('.', ',')} onChange={v => set('r', v)} hint={qtyText(a, rv!)} max={l.sent || 0} warn={rv! < (l.sent || 0)} />
                    : <span className={cx('tnum', rv != null && rv < (l.sent || 0) && 'bad-ink')}>{rv == null ? '—' : qtyText(a, rv)}</span>}</span>
                </div>
              );
            })}
            {t.status !== 'received' && (
              <div className="stk-tr-foot">
                {t.status === 'requested' && short > 0 && <span className="stk-note"><Icon name="info" />{plural(short, 'article ne part', 'articles ne partent')} pas en entier : le magasin n’en a pas assez. Ajustez ou commandez au fournisseur.</span>}
                {t.status === 'sent' && <span className="muted small grow">À la livraison, {t.to === 'bar' ? 'le bar' : 'la cuisine'} compte ce qui est arrivé. Les écarts sont enregistrés.</span>}
                <div className="grow" />
                {t.status === 'requested' && <Btn variant="danger-ghost" size="md" disabled={!!busy} onClick={() => void run(t, 'cancel')}>Annuler</Btn>}
                {t.status === 'requested' && <Btn variant="primary" size="md" icon="local_shipping" disabled={!!busy} onClick={() => void run(t, 'send')}>Envoyer {t.to === 'bar' ? 'au bar' : 'à la cuisine'}</Btn>}
                {t.status === 'sent' && <Btn variant="ok" size="md" icon="inventory" disabled={!!busy} onClick={() => void run(t, 'receive')}>Confirmer la réception</Btn>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** a quantity in stock units: typed (decimals allowed), or stepped by one unit */
function Mini({ a, value, onChange, hint, max, warn }: { a: Article; value: string; onChange: (v: string) => void; hint: string; max?: number; warn?: boolean }) {
  const v = num(value), clamp = (x: number) => String(r3(Math.max(0, max === undefined ? x : Math.min(max, x)))).replace('.', ',');
  return (
    <span className="stk-mini-wrap">
      <span className={cx('stk-mini', warn && 'warn')}>
        <button type="button" onClick={() => onChange(clamp(v - 1))} disabled={v <= 0} aria-label="Moins"><Icon name="remove" /></button>
        <input className="tnum" inputMode="decimal" value={value} aria-label={'Quantité en ' + unitPl(a.unit, 2)}
          onChange={e => onChange(e.target.value.replace(/[^\d.,]/g, ''))} onBlur={() => onChange(clamp(v))} />
        <span className="stk-mini-u">{a.unit}</span>
        <button type="button" onClick={() => onChange(clamp(v + 1))} disabled={max !== undefined && v >= max} aria-label="Plus"><Icon name="add" /></button>
      </span>
      <span className="faint small">{hint}</span>
    </span>
  );
}

// ---------- count ----------
function Count() {
  const data = useStock().data!;
  const [loc, setLoc] = useState<Loc>('bar');
  const [all, setAll] = useState(false);
  const [ent, setEnt] = useState<Record<string, Entry>>({});
  const [busy, setBusy] = useState(false);
  const rids = useRef<Partial<Record<Loc, string>>>({});
  const allowed = canAdjust();
  const arts = data.arts.filter(a => a.active && (all || (a.qty[loc] || 0) !== 0 || (a.min[loc] || 0) > 0))
    .sort((x, y) => STOCK_CATS.findIndex(c => c[0] === x.cat) - STOCK_CATS.findIndex(c => c[0] === y.cat) || x.name.localeCompare(y.name, 'fr'));
  const hidden = data.arts.filter(a => a.active).length - arts.length;
  const key = (id: string) => loc + ':' + id;
  let n = 0, gv = 0;
  const rows = arts.map(a => {
    const c = entryValue(a, ent[key(a.id)], true), theo = a.qty[loc] || 0, g = c == null ? null : r3(c - theo);
    if (c != null) { n += 1; gv += g! * a.cost; }
    return { a, c, theo, g };
  });
  const last = data.counts.find(c => c.loc === loc);
  const done = n === rows.length && rows.length > 0;
  const validate = async () => {
    if (!done) return toast('Comptez tous les articles avant de valider', true);
    setBusy(true);
    const counted: Record<string, number> = {};
    for (const r of rows) counted[r.a.id] = r.c!;
    const r = await stockPost('/counts', { loc, counted }, (rids.current[loc] ||= newRid()));
    setBusy(false);
    if (!r.ok) return toast(r.error, true);
    delete rids.current[loc];
    setEnt(e => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith(loc + ':'))));
    toast(r.data.id + ' validé · ' + plural(r.data.gaps, 'écart', 'écarts') + ' · ' + money(r.data.value));
  };
  return (
    <div className="stk-count">
      <div className="card stk-table">
        <div className="card-head stk-count-head">
          <div className="grow">
            <h3>Inventaire · {locName(loc)}{loc === 'bar' ? ' · chaque soir à la fermeture' : ''}</h3>
            <span className="muted small">{last ? 'Dernier : ' + last.id + ', ' + when(last.at) + ' par ' + last.who + ' · ' + plural(last.gaps, 'écart', 'écarts') + ' · ' + money(last.value) : 'Aucun inventaire validé ici.'}</span>
          </div>
          <Seg value={loc} onChange={l => setLoc(l)} options={[['bar', 'Bar'], ['cui', 'Cuisine'], ['mag', 'Magasin']]} />
        </div>
        <div className="stk-row th cnt"><span>Article</span><span className="num">Théorique</span><span>Compté</span><span className="num">Écart</span><span className="num">Valeur</span></div>
        {rows.map(({ a, c, theo, g }) => (
          <div key={a.id} className={cx('stk-row cnt', c != null && 'done')}>
            <span className="stk-name"><b className="ellipsis">{a.name}</b><span className="faint small">{catName(a.cat)}</span></span>
            <span className="num tnum muted">{qtyText(a, theo)}</span>
            <span><QtyEntry a={a} counting size="sm" value={ent[key(a.id)] || emptyEntry} onChange={e => setEnt(x => ({ ...x, [key(a.id)]: e }))} /></span>
            <span className={cx('num tnum', g == null || Math.abs(g) < 1e-6 ? 'faint' : g < 0 ? 'bad-ink' : 'ok-ink')}>{g == null ? '—' : Math.abs(g) < 1e-6 ? 'juste' : (g > 0 ? '+' : '') + qtyText(a, g)}</span>
            <span className={cx('num tnum', g != null && g < 0 ? 'bad-ink' : 'muted')}>{g == null || Math.abs(g) < 1e-6 ? '' : money(g * a.cost)}</span>
          </div>
        ))}
        {!rows.length && <Empty small icon="fact_check" title={'Rien à compter ' + (loc === 'bar' ? 'au bar' : loc === 'cui' ? 'en cuisine' : 'au magasin')}>Seuls les articles présents ici ou avec un seuil minimum sont listés.</Empty>}
        {hidden > 0 && <button type="button" className="stk-more" onClick={() => setAll(!all)}><Icon name={all ? 'expand_less' : 'expand_more'} />{all ? 'Ne montrer que les articles présents ici' : 'Compter aussi les ' + plural(hidden, 'autre article', 'autres articles')}</button>}
      </div>
      <div className="card stk-count-side">
        <span className="section-label">Avancement</span>
        <b className="tnum stk-count-prog">{n} / {rows.length}</b>
        <span className="muted small">articles comptés</span>
        <div className="stk-count-bar"><i style={{ width: (rows.length ? (n / rows.length) * 100 : 0) + '%' }} /></div>
        <div className="kv"><span className="muted">Écart en valeur</span><b className={cx('tnum', gv < 0 ? 'bad-ink' : gv > 0 ? 'ok-ink' : '')}>{n ? money(gv) : '—'}</b></div>
        {allowed
          ? <Btn variant="primary" size="lg" block disabled={!done || busy} onClick={() => void validate()}>{done ? 'Valider l’inventaire' : 'Encore ' + (rows.length - n) + ' à compter'}</Btn>
          : <span className="stk-note"><Icon name="lock" />Il faut le droit « Ajuster le stock » pour valider.</span>}
        <span className="faint small">En validant, chaque écart devient un mouvement « Inventaire » et le stock prend les quantités comptées.</span>
        {data.counts.length > 0 && <>
          <span className="section-label stk-hist-label">Derniers inventaires</span>
          {data.counts.slice(0, 6).map(c => (
            <div key={c.id} className="stk-hist">
              <span className="grow"><b className="mono">{c.id}</b> · {locName(c.loc)}<span className="faint small">{when(c.at)} · {c.who} · {plural(c.gaps, 'écart', 'écarts')}</span></span>
              <b className={cx('tnum', c.value < 0 && 'bad-ink')}>{money(c.value)}</b>
            </div>
          ))}
        </>}
      </div>
    </div>
  );
}

// ---------- sheets ----------
function ArticleSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const data = useStock().data!;
  const a0 = id ? data.arts.find(a => a.id === id) || null : null;
  const S = (x: number | undefined) => (x ? String(x).replace('.', ',') : '');
  const [name, setName] = useState(a0?.name || '');
  const [cat, setCat] = useState(a0?.cat || 'bieres');
  const [sup, setSup] = useState(a0?.sup || '');
  const [unit, setUnit] = useState(a0?.unit || 'btl');
  const [buyU, setBuyU] = useState(a0 ? a0.buy?.unit || '' : 'casier');
  const [buyN, setBuyN] = useState(a0?.buy ? String(a0.buy.n) : '12');
  const [glass, setGlass] = useState(!!a0?.use);
  const [cl, setCl] = useState(a0?.use ? String(a0.use.n) : '70');
  const [cost, setCost] = useState(a0?.cost ? String(a0.cost) : '');
  const [min, setMin] = useState<Record<Loc, string>>({ mag: S(a0?.min.mag), bar: S(a0?.min.bar), cui: S(a0?.min.cui) });
  const [track, setTrack] = useState<'v' | 'i'>(a0?.track || 'v');
  const [dep, setDep] = useState(a0?.dep ? String(a0.dep.n) : '');
  const [init, setInit] = useState<Record<Loc, Entry>>({ mag: emptyEntry, bar: emptyEntry, cui: emptyEntry });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const rid = useRef(newRid());
  const { moves } = useMoves({ art: id || '', limit: 8 }, !id);
  const known = useSuppliers();
  const sups = useMemo(() => [...new Set(data.arts.map(a => a.sup).concat((known?.suppliers || []).filter(x => x.active).map(x => x.name)).filter(Boolean))].sort(), [data.arts, known]);
  const canGlass = GLASS_UNITS.includes(unit);
  const draft = { unit, buy: buyU ? { unit: buyU, n: Math.max(1, Math.round(num(buyN))) } : null, use: glass && canGlass ? { unit: 'cl' as const, n: num(cl) || 70 } : null };
  const up = unitPl(unit, 2);
  const c = num(cost);
  const costHint = draft.buy && draft.buy.n > 1 && c ? 'soit ' + money(c * draft.buy.n) + ' le ' + draft.buy.unit : draft.use && c ? 'soit ' + money(c / draft.use.n * 4) + ' le verre de 4 cl' : '';
  const clear = () => setErr('');

  const save = async () => {
    if (!name.trim()) return setErr('Indiquez le nom de l’article.');
    if (buyU && num(buyN) < 1) return setErr('Indiquez combien de ' + up + ' contient un ' + buyU + '.');
    const body: Record<string, unknown> = { id: id || undefined, name: name.trim(), cat, sup: sup.trim(), unit, buy: draft.buy, use: draft.use, cost: Math.round(c), track, min: { mag: num(min.mag), bar: num(min.bar), cui: num(min.cui) }, dep: draft.buy && num(dep) > 0 ? { n: Math.round(num(dep)) } : null };
    if (!id) body.init = Object.fromEntries(LOCS.map(([l]) => [l, entryValue(draft, init[l]) || 0]));
    setBusy(true);
    const r = await stockPost('/articles', body, rid.current + ':save');
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    toast(id ? name.trim() + ' mis à jour' : name.trim() + ' ajouté au stock · à relier à la carte dans Carte & prix');
    onClose();
  };
  const archive = async () => {
    if (!id) return;
    setBusy(true);
    const r = await stockPost('/articles/' + encodeURIComponent(id) + '/archive', {}, rid.current + ':archive');
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    toast(name + ' retiré de la liste'); onClose();
  };

  return (
    <Sheet title={id ? a0?.name || 'Article' : 'Nouvel article de stock'} sub={a0 ? 'En stock : ' + LOCS.map(([l, n]) => n + ' ' + qtyText(a0, a0.qty[l] || 0)).join(' · ') : 'Ce que vous achetez et rangez'} onClose={onClose} width="wide"
      foot={<>
        {id && (confirmDel
          ? <Btn variant="danger" size="lg" icon="delete" disabled={busy} onClick={() => void archive()}>Confirmer le retrait</Btn>
          : <Btn variant="danger-ghost" size="lg" icon="delete" onClick={() => setConfirmDel(true)}>Retirer du stock</Btn>)}
        <div className="grow" />
        <Btn variant="outline" size="lg" onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" size="lg" disabled={busy} onClick={() => void save()}>{id ? 'Enregistrer' : 'Créer l’article'}</Btn>
      </>}>
      <div className="grid-2">
        <Field label="Nom de l’article"><TextInput value={name} onChange={e => { setName(e.target.value); clear(); }} placeholder="ex. Pils 65 cl" autoFocus={!id} /></Field>
        <Field label="Fournisseur habituel">
          <TextInput value={sup} onChange={e => setSup(e.target.value)} placeholder="ex. Brasserie BB Lomé" list="stk-sups" />
          <datalist id="stk-sups">{sups.map(s => <option key={s} value={s} />)}</datalist>
        </Field>
      </div>
      <Field label="Catégorie"><div className="chips">{STOCK_CATS.map(([cid, n]) => <Chip key={cid} size="sm" on={cat === cid} onClick={() => setCat(cid)}>{n}</Chip>)}</div></Field>
      <div className="grid-2">
        <Field label="Unité de stock · ce qu’on compte"><div className="chips">{UNITS.map(u => <Chip key={u} size="sm" on={unit === u} onClick={() => { setUnit(u); if (!GLASS_UNITS.includes(u)) setGlass(false); clear(); }}>{u}</Chip>)}</div></Field>
        <Field label="Acheté par · conditionnement">
          <div className="chips">{BUYS.map(([u, l]) => <Chip key={u} size="sm" on={buyU === u} onClick={() => { setBuyU(u); clear(); }}>{l}</Chip>)}</div>
        </Field>
      </div>
      {buyU && (
        <div className="stk-inline">
          <span className="muted">1 {buyU} contient</span>
          <div className="input-suffix stk-n"><TextInput size="sm" inputMode="numeric" value={buyN} onChange={e => { setBuyN(e.target.value.replace(/\D/g, '')); clear(); }} /><span>{up}</span></div>
          {buyU === 'casier' && <div className="chips">{[['12', '65 cl'], ['20', '50 cl'], ['24', '33 cl']].map(([n, l]) => <Chip key={n} size="sm" on={buyN === n} onClick={() => setBuyN(n)}>{n} · {l}</Chip>)}</div>}
        </div>
      )}
      {buyU && (
        <div className="stk-inline">
          <span className="muted">Consigne par {buyU}</span>
          <div className="input-suffix stk-n"><TextInput size="sm" inputMode="numeric" value={dep} onChange={e => setDep(e.target.value.replace(/\D/g, ''))} placeholder="aucune" /><span>F</span></div>
          <span className="faint small">Les {buyU}s consignés sont suivis dans Consignes : dus au fournisseur, rendus vides.</span>
        </div>
      )}
      {canGlass && (
        <div className="stk-inline">
          <button type="button" className={cx('stk-check', glass && 'on')} onClick={() => setGlass(!glass)} aria-pressed={glass}><Icon name={glass ? 'check_box' : 'check_box_outline_blank'} fill={glass} />Servi au verre, mesuré en cl</button>
          {glass && <><span className="muted">contenance</span><div className="input-suffix stk-n"><TextInput size="sm" inputMode="numeric" value={cl} onChange={e => setCl(e.target.value.replace(/[^\d]/g, ''))} /><span>cl</span></div></>}
        </div>
      )}
      <div className="grid-2">
        <Field label={'Coût d’achat par ' + unit + ' (facultatif)'} hint={costHint || ' '}>
          <div className="input-suffix"><TextInput inputMode="numeric" value={cost} onChange={e => { setCost(e.target.value.replace(/[^\d]/g, '')); clear(); }} placeholder="ex. 650" /><span>F</span></div>
        </Field>
        <Field label="Suivi" hint={track === 'v' ? 'Sort du stock à chaque vente, d’après la fiche technique du plat' : 'Sort par transfert ; vérifié par le comptage (riz, huile, épices…)'}>
          <div className="chips"><Chip size="sm" on={track === 'v'} onClick={() => setTrack('v')}>Déduit à chaque vente</Chip><Chip size="sm" on={track === 'i'} onClick={() => setTrack('i')}>Compté à l’inventaire</Chip></div>
        </Field>
      </div>
      <Field label={'Seuils minimum (' + up + ')'} hint="Achat : alerte quand tout le stock (magasin + bar + cuisine) passe en dessous. Bar et cuisine : demande de transfert en dessous.">
        <div className="grid-3">{LOCS.map(([l, n]) => (
          <div key={l} className="stk-loc-in"><span className="faint small">{l === 'mag' ? 'Achat · tout le stock' : n}</span><TextInput size="sm" inputMode="decimal" value={min[l]} onChange={e => setMin(m => ({ ...m, [l]: e.target.value.replace(/[^\d.,]/g, '') }))} placeholder="0" /></div>
        ))}</div>
      </Field>
      {!id && (
        <Field label="Stock de départ" hint="Ce qu’il y a aujourd’hui à chaque endroit. Enregistré comme mouvement « Stock de départ ».">
          <div className="grid-3">{LOCS.map(([l, n]) => (
            <div key={l} className="stk-loc-in"><span className="faint small">{n}</span><QtyEntry a={draft} size="sm" value={init[l]} onChange={e => setInit(x => ({ ...x, [l]: e }))} /></div>
          ))}</div>
        </Field>
      )}
      {id && (
        <div className="stk-art-hist">
          <span className="section-label">Derniers mouvements</span>
          {moves?.map(m => (
            <div key={m.id} className="stk-hist">
              <span className="grow"><b>{(MT[m.type] || [m.type])[0]}</b> · {locName(m.loc)}{m.ref ? ' · ' + m.ref : ''}<span className="faint small">{when(m.at)} · {m.by}</span></span>
              <b className={cx('tnum', m.qty < 0 ? 'bad-ink' : 'ok-ink')}>{(m.qty > 0 ? '+' : '') + (a0 ? qtyText(a0, m.qty) : m.qty)}</b>
            </div>
          ))}
          {moves && !moves.length && <span className="faint small">Aucun mouvement récent.</span>}
        </div>
      )}
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}

function MoveSheet({ dir: dir0, onClose }: { dir: 'in' | 'out'; onClose: () => void }) {
  const data = useStock().data!;
  const adjust = canAdjust();
  const [dir, setDir] = useState<'in' | 'out'>(adjust ? dir0 : 'in');
  const [why, setWhy] = useState(WHY[dir0][0][0]);
  const [loc, setLoc] = useState<Loc>(dir0 === 'in' ? 'mag' : 'bar');
  const [artId, setArtId] = useState('');
  const [e, setE] = useState<Entry>(emptyEntry);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const rid = useRef(newRid());
  const a = data.arts.find(x => x.id === artId);
  const save = async () => {
    if (!a) return setErr('Choisissez l’article.');
    const q = entryValue(a, e);
    if (!q || q <= 0) return setErr('Indiquez la quantité.');
    setBusy(true);
    const r = await stockPost('/moves', { dir, why, loc, art: a.id, qty: q, note: note.trim() }, rid.current);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    toast((dir === 'out' ? 'Sortie enregistrée · ' : 'Entrée enregistrée · ') + WHY[dir].find(w => w[0] === why)![1] + ' · ' + (dir === 'out' ? '−' : '+') + qtyText(a, q) + ' ' + a.name);
    onClose();
  };
  return (
    <Sheet title={dir === 'out' ? 'Déclarer une sortie' : 'Enregistrer une entrée'} onClose={onClose}
      foot={<><div className="grow" /><Btn variant="outline" size="lg" onClick={onClose}>Annuler</Btn><Btn variant={dir === 'out' ? 'danger' : 'primary'} size="lg" disabled={busy} onClick={() => void save()}>{dir === 'out' ? 'Enregistrer la sortie' : 'Enregistrer l’entrée'}</Btn></>}>
      {adjust && <Seg block value={dir} onChange={d => { setDir(d); setWhy(WHY[d][0][0]); setErr(''); }} options={[['in', <><Icon name="add_circle" />Entrée</>], ['out', <><Icon name="remove_circle" />Sortie</>]]} />}
      <Field label="Motif"><div className="chips">{WHY[dir].map(([w, l]) => <Chip key={w} size="sm" on={why === w} onClick={() => setWhy(w)}>{l}</Chip>)}</div></Field>
      <Field label="Emplacement"><Seg block value={loc} onChange={setLoc} options={LOCS} /></Field>
      <Field label="Article"><ArtSelect value={artId} loc={loc} onChange={id => { setArtId(id); setE(emptyEntry); setErr(''); }} /></Field>
      {a && <Field label={'Quantité · en stock ici : ' + qtyText(a, a.qty[loc] || 0)}><QtyEntry a={a} value={e} onChange={x => { setE(x); setErr(''); }} autoFocus /></Field>}
      <Field label="Note (facultatif)"><TextInput value={note} onChange={x => setNote(x.target.value)} placeholder={dir === 'out' ? 'ex. bouteille tombée au service' : 'ex. Brasserie BB, bon de livraison 4471'} /></Field>
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}

function TransferSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const data = useStock().data!;
  const [to, setTo] = useState<'bar' | 'cui'>('bar');
  const [artId, setArtId] = useState('');
  const [e, setE] = useState<Entry>(emptyEntry);
  const [lines, setLines] = useState<{ art: string; qty: number }[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const rid = useRef(newRid());
  const art = (id: string) => data.arts.find(x => x.id === id);
  const a = art(artId);
  const add = () => {
    const q = a ? entryValue(a, e) : 0;
    if (!a || !q || q <= 0) return setErr('Choisissez un article et une quantité.');
    setLines(ls => ls.filter(l => l.art !== a.id).concat([{ art: a.id, qty: q }]));
    setArtId(''); setE(emptyEntry); setErr('');
  };
  const save = async () => {
    if (!lines.length) return setErr('Ajoutez au moins un article.');
    setBusy(true);
    const r = await stockPost('/transfers', { to, lines }, rid.current);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    toast(r.data.id + ' prêt à envoyer');
    onDone();
  };
  return (
    <Sheet title="Nouveau transfert" sub="Du magasin vers le bar ou la cuisine" onClose={onClose}
      foot={<><div className="grow" /><Btn variant="outline" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" disabled={busy || !lines.length} onClick={() => void save()}>Créer le transfert</Btn></>}>
      <Field label="Du magasin vers"><Seg block value={to} onChange={setTo} options={[['bar', <><Icon name="local_bar" />Bar</>], ['cui', <><Icon name="skillet" />Cuisine</>]]} /></Field>
      <Field label="Article"><ArtSelect value={artId} loc="mag" onChange={id => { setArtId(id); setE(emptyEntry); setErr(''); }} /></Field>
      {a && (
        <div className="stk-inline">
          <QtyEntry a={a} value={e} onChange={setE} autoFocus />
          <Btn variant="soft" size="md" icon="add" onClick={add}>Ajouter</Btn>
        </div>
      )}
      <div className="stk-tr-lines">
        {lines.map(l => { const x = art(l.art)!; return (
          <div key={l.art} className="stk-hist">
            <span className="grow"><b>{x.name}</b><span className="faint small">Magasin {qtyText(x, x.qty.mag || 0)}</span></span>
            <b className="tnum">{qtyText(x, l.qty)}</b>
            <button type="button" className="icon-btn plain" aria-label="Retirer" onClick={() => setLines(ls => ls.filter(y => y.art !== l.art))}><Icon name="delete" /></button>
          </div>
        ); })}
        {!lines.length && <span className="faint small">Ajoutez les articles à envoyer.</span>}
      </div>
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}
