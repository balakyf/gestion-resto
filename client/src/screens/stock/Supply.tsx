// Purchases, suppliers and deposits: tabs of the stock pages. Orders go to a supplier, are received into the store
// with the quantities checked, become what is owed with a due date, and are paid. Crates on deposit are followed.
import { useMemo, useState, type ReactNode } from 'react';
import { getStore } from '../../lib/store';
import { dateFr, fmt, money, plural } from '../../lib/format';
import { toast } from '../../lib/toast';
import { useStock, num, unitPl, type Article } from '../../lib/stock';
import { dayShort, postApi, today, useApi, useRid } from '../../lib/people';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import '../manager/people.css';

export const SUPPLY_TABS: ['po' | 'sup' | 'dep', string, string][] = [['po', 'local_shipping', 'Achats'], ['sup', 'storefront', 'Fournisseurs'], ['dep', 'recycling', 'Consignes']];
/** these tabs carry their own buttons */
export const supplyActions = (): Record<'po' | 'sup' | 'dep', ReactNode> => ({ po: null, sup: null, dep: null });

/** what is owed (balance, overdue, due date, crates' value) only comes to managers */
type Supplier = { id: string; name: string; what: string; tel: string; days: number; note: string; active: boolean; balance: number; overdue: number; nextDue: string | null; crates: number; cratesValue: number };
type PoLine = { art: string; name: string; unit: string; qty: number; cost: number; recv: number };
type Po = { id: string; sup: string; status: 'sent' | 'partial' | 'received' | 'cancelled'; at: number; by: string; note: string; expected: string; lines: PoLine[]; amount: number; owed: number; left: number; paid: boolean; closed?: boolean };
type Overview = { today: string; suppliers: Supplier[]; pos: Po[]; debts?: boolean };
/** a unit price from a pack price, kept precise enough that the pack invoices back to the same amount */
const unitCost = (price: number, k: number) => Math.round(price / k * 10000) / 10000;

const isAdmin = () => !!getStore().me?.access.includes('admin');
const terms = (d: number) => (d ? 'Paiement à ' + d + ' jours' : 'Paiement à la livraison');
/** how a quantity of stock units reads in the article's packs: 60 btl → « 5 casiers » */
const packQty = (a: Pick<Article, 'buy' | 'unit'> | undefined, q: number, unit = 'btl') => {
  if (a?.buy && a.buy.n > 1) { const p = q / a.buy.n; return (Number.isInteger(p) ? p : Math.round(p * 10) / 10).toString().replace('.', ',') + ' ' + unitPl(a.buy.unit, p); }
  return fmt(q) + ' ' + unitPl(a?.unit || unit, q);
};

export function useSuppliers(): Overview | null {
  return useApi<Overview>('/api/suppliers', ['suppliers', 'stock']).data;
}

export function SupplyPage({ tab }: { tab: 'po' | 'sup' | 'dep' }) {
  const { data, error, reload } = useApi<Overview>('/api/suppliers', ['suppliers', 'stock']);
  if (!data) return error ? <div className="card"><Empty icon="cloud_off" title="Données indisponibles">{error}</Empty></div> : <div className="stk-loading"><div className="spinner" /></div>;
  if (tab === 'po') return <Purchases data={data} reload={reload} />;
  if (tab === 'sup') return <Suppliers data={data} reload={reload} />;
  return <Deposits data={data} />;
}

// ---------- purchase orders ----------
const PS: Record<Po['status'], [string, string]> = { sent: ['Envoyé', 'bar'], partial: ['Reçu en partie', 'warn'], received: ['Reçu · à payer', 'bad'], cancelled: ['Annulé', 'gray'] };

function Purchases({ data, reload }: { data: Overview; reload: () => void }) {
  const arts = useStock().data?.arts || [];
  const [sheet, setSheet] = useState<{ k: 'new' } | { k: 'recv'; po: Po } | null>(null);
  const supName = (id: string) => data.suppliers.find(s => s.id === id)?.name || id;
  const open = data.pos.filter(p => p.status === 'sent' || p.status === 'partial');
  const act = async (po: Po, what: 'cancel' | 'close') => {
    const r = await postApi('/api/purchases/' + po.id + '/' + what, {});
    if (!r.ok) return toast(r.error, true);
    toast(what === 'cancel' ? po.id + ' annulé' : po.id + ' clôturé : le reste ne viendra pas'); reload();
  };
  return (
    <>
      <div className="ppl-bar">
        <span className="muted">{plural(open.length, 'commande en cours', 'commandes en cours')}</span>
        <div className="grow" />
        <Btn variant="primary" size="md" icon="add" disabled={!data.suppliers.some(s => s.active)} onClick={() => setSheet({ k: 'new' })}>Nouveau bon de commande</Btn>
      </div>
      <div className="card stk-table">
        <div className="stk-row th po"><span>N°</span><span>Fournisseur</span><span>Date</span><span>Livraison</span><span className="num">Montant</span><span>Statut</span><span /></div>
        {data.pos.map(p => {
          const st: [string, string] = p.status === 'received' && p.paid ? ['Payé', 'ok'] : p.status === 'received' && !data.debts ? ['Reçu', 'ok'] : PS[p.status];
          return (
            <div key={p.id} className="stk-row po">
              <span className="mono">{p.id}</span>
              <span className="stk-name"><b className="ellipsis">{supName(p.sup)}</b><span className="faint small ellipsis">{p.lines.map(l => l.name).join(', ')}</span></span>
              <span className="muted">{dateFr(p.at, { day: 'numeric', month: 'short' })}</span>
              <span className="muted">{p.expected ? dayShort(p.expected) : '—'}</span>
              <span className="num tnum"><b>{money(p.amount)}</b></span>
              <span><span className={cx('pill', st[1])}>{st[0]}</span></span>
              <span className="po-acts">
                {(p.status === 'sent' || p.status === 'partial') && <Btn variant="primary" size="sm" icon="inventory" onClick={() => setSheet({ k: 'recv', po: p })}>Réceptionner</Btn>}
                {p.status === 'partial' && <Btn variant="ghost" size="sm" onClick={() => void act(p, 'close')}>Clôturer</Btn>}
                {p.status === 'sent' && <Btn variant="danger-ghost" size="sm" onClick={() => void act(p, 'cancel')}>Annuler</Btn>}
              </span>
            </div>
          );
        })}
        {!data.pos.length && <Empty icon="local_shipping" title="Aucun bon de commande">{data.suppliers.length ? 'Créez un bon de commande : la réception fait entrer la marchandise au magasin et inscrit ce qui est dû au fournisseur.' : 'Ajoutez d’abord vos fournisseurs dans l’onglet Fournisseurs.'}</Empty>}
      </div>
      {sheet?.k === 'new' && <NewPoSheet data={data} arts={arts} onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
      {sheet?.k === 'recv' && <ReceiveSheet po={sheet.po} supName={supName(sheet.po.sup)} arts={arts} onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
    </>
  );
}

type Draft = { art: string; n: string; price: string };
/** quantity typed in packs when the article is bought by the pack; price per pack */
const perPack = (a: Article | undefined) => (a?.buy && a.buy.n > 1 ? a.buy.n : 1);

function NewPoSheet({ data, arts, onClose, onDone }: { data: Overview; arts: Article[]; onClose: () => void; onDone: () => void }) {
  const sups = data.suppliers.filter(s => s.active);
  const [sup, setSup] = useState(sups[0]?.id || '');
  const [lines, setLines] = useState<Draft[]>([]);
  const [expected, setExpected] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const active = arts.filter(a => a.active);
  const supRec = sups.find(s => s.id === sup);
  const theirs = active.filter(a => supRec && a.sup && a.sup.trim().toLowerCase() === supRec.name.trim().toLowerCase());
  const low = theirs.filter(a => (a.min.mag || 0) > 0 && (a.qty.mag || 0) < a.min.mag);
  const art = (id: string) => active.find(a => a.id === id);
  const add = (a: Article, n = 1) => setLines(l => (l.some(x => x.art === a.id) ? l : l.concat({ art: a.id, n: String(n), price: String(Math.round(a.cost * perPack(a))) })));
  const suggest = () => {
    for (const a of low) add(a, Math.max(1, Math.ceil((a.min.mag * 2 - (a.qty.mag || 0)) / perPack(a))));
  };
  const total = lines.reduce((t, l) => t + num(l.n) * num(l.price), 0);
  const save = async () => {
    if (!sup) return setErr('Choisissez le fournisseur.');
    const body = lines.filter(l => num(l.n) > 0).map(l => { const a = art(l.art), k = perPack(a); return { art: l.art, qty: num(l.n) * k, cost: unitCost(num(l.price), k) }; });
    if (!body.length) return setErr('Ajoutez au moins un article.');
    const r = await postApi('/api/purchases', { sup, lines: body, expected, note }, rid);
    if (!r.ok) return setErr(r.error);
    toast(r.data.id + ' enregistré pour ' + supRec?.name); onDone();
  };
  return (
    <Sheet title="Nouveau bon de commande" onClose={onClose} width="xwide"
      foot={<><span className="grow">Total estimé <b className="tnum">{money(total)}</b></span><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer le bon</Btn></>}>
      <Field label="Fournisseur"><div className="chips">{sups.map(s => <Chip key={s.id} size="sm" on={sup === s.id} onClick={() => { setSup(s.id); setLines([]); }}>{s.name}</Chip>)}</div></Field>
      {low.length > 0 && <div className="stk-note"><Icon name="lightbulb" /><span className="grow">{plural(low.length, 'article', 'articles')} de ce fournisseur sous le seuil au magasin.</span><Btn variant="outline" size="sm" onClick={suggest}>Proposer les quantités</Btn></div>}
      <div className="card stk-table">
        <div className="stk-row th pol"><span>Article</span><span>Quantité</span><span>Prix</span><span className="num">Total</span><span /></div>
        {lines.map((l, i) => {
          const a = art(l.art), k = perPack(a);
          const set = (p: Partial<Draft>) => setLines(x => x.map((y, j) => (j === i ? { ...y, ...p } : y)));
          return (
            <div key={l.art} className="stk-row pol">
              <span className="stk-name"><b className="ellipsis">{a?.name || l.art}</b><span className="faint small">Magasin {a ? packQty(a, a.qty.mag || 0) : '—'}</span></span>
              <span className="input-suffix"><TextInput size="sm" inputMode="decimal" value={l.n} onChange={e => set({ n: e.target.value.replace(/[^\d,.]/g, '') })} /><span>{k > 1 ? a!.buy!.unit + 's' : a?.unit}</span></span>
              <span className="input-suffix"><TextInput size="sm" inputMode="numeric" value={l.price} onChange={e => set({ price: e.target.value.replace(/\D/g, '') })} /><span>F</span></span>
              <span className="num tnum">{money(num(l.n) * num(l.price))}</span>
              <button type="button" className="icon-btn" aria-label="Retirer" onClick={() => setLines(x => x.filter((_, j) => j !== i))}><Icon name="close" /></button>
            </div>
          );
        })}
        <div className="stk-tools">
          <select className="input select sm" value="" onChange={e => { const a = art(e.target.value); if (a) add(a); }}>
            <option value="">+ Ajouter un article…</option>
            {theirs.length > 0 && <optgroup label={'Habituellement chez ' + supRec?.name}>{theirs.map(a => <option key={a.id} value={a.id} disabled={lines.some(l => l.art === a.id)}>{a.name}</option>)}</optgroup>}
            <optgroup label="Tous les articles">{active.filter(a => !theirs.includes(a)).map(a => <option key={a.id} value={a.id} disabled={lines.some(l => l.art === a.id)}>{a.name}</option>)}</optgroup>
          </select>
          <span className="faint small">Prix par casier, carton… quand l’article s’achète ainsi.</span>
        </div>
      </div>
      <div className="ppl-2">
        <Field label="Livraison prévue"><TextInput type="date" value={expected} min={today()} onChange={e => setExpected(e.target.value)} /></Field>
        <Field label="Note"><TextInput value={note} onChange={e => setNote(e.target.value)} maxLength={300} /></Field>
      </div>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

function ReceiveSheet({ po, supName, arts, onClose, onDone }: { po: Po; supName: string; arts: Article[]; onClose: () => void; onDone: () => void }) {
  const art = (id: string) => arts.find(a => a.id === id);
  // `n0`: the default shown, the rest of the order; left untouched, exactly that rest is received
  const [rows, setRows] = useState(() => po.lines.map(l => { const k = perPack(art(l.art)); const left = Math.max(0, l.qty - l.recv); const n = String(Math.round(left / k * 100) / 100); return { art: l.art, n, n0: n, left, price: String(Math.round(l.cost * k)), empties: '' }; }));
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(r => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  let total = 0, deposit = 0;
  const qtyOf = (r: (typeof rows)[number], k: number) => (r.n === r.n0 ? r.left : Math.round(num(r.n) * k * 1000) / 1000);
  rows.forEach((r, i) => {
    const a = art(r.art), k = perPack(a), l = po.lines[i];
    total += num(r.n) * num(r.price);
    // crates counted on the order's running total, as the server does
    const packs = (q: number) => Math.round(q / (a?.buy?.n || 1));
    if (a?.dep) deposit += (packs(l.recv + qtyOf(r, k)) - packs(l.recv) - num(r.empties)) * a.dep.n;
  });
  const save = async () => {
    const lines: Record<string, number> = {}, cost: Record<string, number> = {}, empties: Record<string, number> = {};
    po.lines.forEach((l, i) => {
      const a = art(l.art), k = perPack(a), r = rows[i];
      lines[l.art] = qtyOf(r, k);
      const c = unitCost(num(r.price), k);
      if (c !== l.cost) cost[l.art] = c;
      if (num(r.empties) > 0) empties[l.art] = Math.round(num(r.empties));
    });
    const r = await postApi('/api/purchases/' + po.id + '/receive', { lines, cost, empties }, rid);
    if (!r.ok) return setErr(r.error);
    toast('Réception ' + po.id + ' enregistrée · stock magasin mis à jour'); onDone();
  };
  return (
    <Sheet title={'Réception ' + po.id} sub={supName + ' · contrôlez chaque quantité livrée'} onClose={onClose} width="xwide"
      foot={<><span className="grow">Marchandise <b className="tnum">{money(total)}</b>{deposit !== 0 && <> · consignes <b className="tnum">{money(deposit)}</b></>}</span><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer la réception</Btn></>}>
      <div className="card stk-table">
        <div className="stk-row th rcv"><span>Article</span><span>Commandé</span><span>Reçu maintenant</span><span>Prix</span><span>Vides rendus</span></div>
        {po.lines.map((l, i) => {
          const a = art(l.art), k = perPack(a), r = rows[i];
          return (
            <div key={l.art} className="stk-row rcv">
              <span className="stk-name"><b className="ellipsis">{l.name}</b>{l.recv > 0 && <span className="faint small">déjà reçu {packQty(a, l.recv, l.unit)}</span>}</span>
              <span className="tnum muted">{packQty(a, l.qty, l.unit)}</span>
              <span className="input-suffix"><TextInput size="sm" inputMode="decimal" value={r.n} onChange={e => set(i, { n: e.target.value.replace(/[^\d,.]/g, '') })} /><span>{k > 1 ? a!.buy!.unit + 's' : l.unit}</span></span>
              <span className="input-suffix"><TextInput size="sm" inputMode="numeric" value={r.price} onChange={e => set(i, { price: e.target.value.replace(/\D/g, '') })} /><span>F</span></span>
              {a?.dep ? <span className="input-suffix"><TextInput size="sm" inputMode="numeric" value={r.empties} placeholder="0" onChange={e => set(i, { empties: e.target.value.replace(/\D/g, '') })} /><span>{a.buy!.unit}s</span></span> : <span className="faint small">sans consigne</span>}
            </div>
          );
        })}
      </div>
      <p className="faint small">La marchandise entre au magasin. Ce qui est reçu devient dû au fournisseur, à payer selon ses conditions ; les casiers consignés gardés s’ajoutent à la dette et les vides rendus la diminuent. Le coût moyen des articles se met à jour.</p>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

// ---------- suppliers ----------
function Suppliers({ data, reload }: { data: Overview; reload: () => void }) {
  const [open, setOpen] = useState<{ id: string | null } | null>(null);
  const list = data.suppliers.filter(s => s.active || s.balance);
  const owed = list.reduce((t, s) => t + Math.max(0, s.balance), 0), late = list.reduce((t, s) => t + s.overdue, 0);
  return (
    <>
      {data.debts && <div className="stk-kpis">
        <div className="card stk-kpi"><span className="stk-kpi-label"><span className="stk-kpi-ic"><Icon name="account_balance" /></span>Dû aux fournisseurs</span><b className="tnum">{money(owed)}</b><span className="muted small">{plural(list.filter(s => s.balance > 0).length, 'fournisseur', 'fournisseurs')} à payer</span></div>
        <div className={cx('card stk-kpi', late > 0 && 'alert')}><span className="stk-kpi-label"><span className={cx('stk-kpi-ic', late > 0 && 'bad')}><Icon name={late ? 'event_busy' : 'event_available'} /></span>En retard</span><b className="tnum">{money(late)}</b><span className="muted small">{late ? 'échéances dépassées' : 'aucune échéance dépassée'}</span></div>
        <div className="card stk-kpi"><span className="stk-kpi-label"><span className="stk-kpi-ic"><Icon name="recycling" /></span>Consignes chez nous</span><b className="tnum">{money(list.reduce((t, s) => t + s.cratesValue, 0))}</b><span className="muted small">{plural(list.reduce((t, s) => t + s.crates, 0), 'casier à rendre', 'casiers à rendre')}</span></div>
      </div>}
      <div className="ppl-bar"><div className="grow" /><Btn variant="primary" size="md" icon="add_business" onClick={() => setOpen({ id: null })}>Nouveau fournisseur</Btn></div>
      {list.length ? (
        <div className="sup-cards">
          {list.map(s => (
            <button key={s.id} type="button" className={cx('card sup-card', s.overdue > 0 && 'late')} onClick={() => setOpen({ id: s.id })}>
              <h3>{s.name}{!s.active && <span className="pill gray"> retiré</span>}</h3>
              <span className="muted small">{[s.what, terms(s.days)].filter(Boolean).join(' · ')}</span>
              {s.tel && <span className="faint small tnum">{s.tel}</span>}
              {data.debts && <span className="sup-due">
                <span className={cx('small', s.overdue ? 'bad-ink' : 'muted')}>{s.balance > 0 ? (s.overdue ? 'En retard : ' + money(s.overdue) : s.nextDue ? 'Échéance ' + dayShort(s.nextDue) : 'À payer') : s.balance < 0 ? 'En notre faveur' : 'Rien à payer'}</span>
                <b className={cx('tnum', s.balance > 0 && s.overdue > 0 && 'bad-ink')}>{money(s.balance)}</b>
              </span>}
              {s.crates !== 0 && <span className="faint small">{plural(s.crates, 'casier consigné', 'casiers consignés')}{data.debts && ' · ' + money(s.cratesValue)}</span>}
            </button>
          ))}
        </div>
      ) : <div className="card"><Empty icon="storefront" title="Aucun fournisseur" action={<Btn variant="primary" size="md" icon="add_business" onClick={() => setOpen({ id: null })}>Ajouter un fournisseur</Btn>}>Brasserie, distributeur de boissons, marché… Chaque fournisseur a ses conditions de paiement ; ses réceptions, paiements et consignes s’y suivent.</Empty></div>}
      {open && <SupplierSheet sup={open.id ? data.suppliers.find(s => s.id === open.id) || null : null} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
    </>
  );
}

type LedgerEntry = { id: string; at: number; kind: string; amount: number; po: string | null; due: string | null; method: string | null; note: string; who: string; run: number };
const KIND: Record<string, string> = { facture: 'Réception', consigne: 'Consignes', retour: 'Vides rendus', paiement: 'Paiement' };
const METHODS: [string, string][] = [['especes', 'Espèces'], ['banque', 'Banque'], ['momo', 'Mobile money']];

function SupplierSheet({ sup, onClose, onDone }: { sup: Supplier | null; onClose: () => void; onDone: () => void }) {
  const [edit, setEdit] = useState(!sup);
  const [name, setName] = useState(sup?.name || '');
  const [what, setWhat] = useState(sup?.what || '');
  const [tel, setTel] = useState(sup?.tel || '');
  const [days, setDays] = useState(sup ? String(sup.days) : '0');
  const [note, setNote] = useState(sup?.note || '');
  const [pay, setPay] = useState(false);
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const admin = isAdmin();
  // the account (what is owed and paid) is for managers only
  const { data: led } = useApi<{ entries: LedgerEntry[] }>(sup && admin ? '/api/suppliers/' + sup.id + '/ledger' : null, ['suppliers']);
  const save = async () => {
    const r = await postApi('/api/suppliers', { id: sup?.id, name, what, tel, days: Number(days || 0), note }, rid);
    if (!r.ok) return setErr(r.error);
    toast(sup ? 'Fournisseur mis à jour' : name.trim() + ' ajouté'); onDone();
  };
  const archive = async () => {
    const r = await postApi('/api/suppliers/' + sup!.id + '/archive', {});
    if (!r.ok) return setErr(r.error);
    toast(sup!.name + ' retiré des fournisseurs'); onDone();
  };
  if (pay && sup) return <PaySheet sup={sup} onClose={() => setPay(false)} onDone={onDone} />;
  if (edit) {
    return (
      <Sheet title={sup ? 'Modifier · ' + sup.name : 'Nouveau fournisseur'} onClose={onClose}
        foot={<>{sup && sup.active && <Btn variant="danger-outline" size="lg" icon="block" onClick={() => void archive()}>Retirer</Btn>}<div className="grow" /><Btn variant="soft" size="lg" onClick={sup ? () => setEdit(false) : onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer</Btn></>}>
        <div className="ppl-2">
          <Field label="Nom"><TextInput value={name} onChange={e => setName(e.target.value)} placeholder="ex. Brasserie BB Lomé" autoFocus /></Field>
          <Field label="Téléphone"><TextInput inputMode="tel" value={tel} onChange={e => setTel(e.target.value)} /></Field>
        </div>
        <Field label="Ce qu’il livre"><TextInput value={what} onChange={e => setWhat(e.target.value)} placeholder="ex. Bières, Youki" /></Field>
        <Field label="Conditions de paiement" hint={terms(Number(days || 0))}>
          <div className="row-gap">
            {[0, 15, 30].map(d => <Chip key={d} size="sm" on={Number(days) === d} onClick={() => setDays(String(d))}>{d ? d + ' jours' : 'À la livraison'}</Chip>)}
            <div className="input-suffix stk-n"><TextInput size="sm" inputMode="numeric" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} /><span>jours</span></div>
          </div>
        </Field>
        <Field label="Note"><TextInput value={note} onChange={e => setNote(e.target.value)} maxLength={300} /></Field>
        <ErrorLine>{err}</ErrorLine>
      </Sheet>
    );
  }
  const s = sup!;
  return (
    <Sheet title={s.name} sub={[s.what, terms(s.days), s.tel].filter(Boolean).join(' · ')} onClose={onClose} width="wide"
      foot={<><Btn variant="outline" size="lg" icon="edit" onClick={() => setEdit(true)}>Modifier</Btn><div className="grow" />{admin && s.balance > 0 && <Btn variant="primary" size="lg" icon="payments" onClick={() => setPay(true)}>Enregistrer un paiement</Btn>}</>}>
      {admin && <div className="stk-kpis">
        <div className="card stk-kpi"><span className="stk-kpi-label">Solde dû</span><b className="tnum">{money(s.balance)}</b></div>
        <div className={cx('card stk-kpi', s.overdue > 0 && 'alert')}><span className="stk-kpi-label">En retard</span><b className="tnum">{money(s.overdue)}</b><span className="muted small">{s.nextDue ? 'prochaine échéance ' + dayShort(s.nextDue) : '—'}</span></div>
        <div className="card stk-kpi"><span className="stk-kpi-label">Casiers consignés</span><b className="tnum">{s.crates}</b><span className="muted small">{money(s.cratesValue)}</span></div>
      </div>}
      {admin ? <div className="card stk-table">
        <div className="stk-row th led"><span>Date</span><span>Opération</span><span className="num">Montant</span><span className="num">Solde</span><span>Échéance</span></div>
        {(led?.entries || []).map(e => (
          <div key={e.id} className="stk-row led">
            <span className="muted">{dateFr(e.at, { day: 'numeric', month: 'short' })}</span>
            <span className="stk-name"><b>{KIND[e.kind] || e.kind}{e.po ? ' · ' + e.po : ''}</b><span className="faint small">{[e.method && METHODS.find(m => m[0] === e.method)?.[1], e.note, e.who].filter(Boolean).join(' · ')}</span></span>
            <span className={cx('num tnum', e.amount < 0 && 'ok-ink')}>{e.amount < 0 ? '−' + money(-e.amount) : money(e.amount)}</span>
            <span className="num tnum"><b>{money(e.run)}</b></span>
            <span className="muted">{e.due && e.amount > 0 ? dayShort(e.due) : ''}</span>
          </div>
        ))}
        {led && !led.entries.length && <Empty small icon="receipt_long">Aucune opération pour l’instant.</Empty>}
      </div> : <p className="muted small">{plural(s.crates, 'casier consigné', 'casiers consignés')} à rendre. Le compte du fournisseur (dû, échéances, paiements) est réservé aux gérants.</p>}
    </Sheet>
  );
}

function PaySheet({ sup, onClose, onDone }: { sup: Supplier; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(sup.balance));
  const [method, setMethod] = useState('banque');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const save = async () => {
    const r = await postApi('/api/suppliers/' + sup.id + '/pay', { amount: Number(amount || 0), method, note }, rid);
    if (!r.ok) return setErr(r.error);
    toast(r.data.warning || 'Paiement de ' + money(Number(amount)) + ' à ' + sup.name + ' enregistré', !!r.data.warning); onDone();
  };
  return (
    <Sheet title={'Paiement · ' + sup.name} sub={'Solde dû ' + money(sup.balance)} width="narrow" onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer</Btn></>}>
      <Field label="Montant (F)" hint="Les factures les plus anciennes sont soldées en premier."><TextInput inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} /></Field>
      <Field label="Moyen de paiement"><Seg value={method} onChange={setMethod} options={METHODS} /></Field>
      <Field label="Référence"><TextInput value={note} onChange={e => setNote(e.target.value)} placeholder="ex. chèque n°, facture n°" maxLength={200} /></Field>
      <p className="faint small">Le paiement passe aussi dans les dépenses (Fournisseurs).</p>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

// ---------- deposits ----------
type Crates = { sup: string; art: string; name: string; buy: string; n: number; dep: number; value: number };
type ClientDep = { id: string; at: number; cust: string; what: string; n: number; amount: number; who: string };

function Deposits({ data }: { data: Overview }) {
  const { data: d, error, reload } = useApi<{ crates: Crates[]; clients: ClientDep[] }>('/api/deposits', ['suppliers']);
  const arts = useStock().data?.arts || [];
  const [sheet, setSheet] = useState<{ k: 'rendu' | 'ouverture'; sup?: string; art?: string } | { k: 'client' } | null>(null);
  const supName = (id: string) => data.suppliers.find(s => s.id === id)?.name || id;
  const back = async (c: ClientDep) => {
    const r = await postApi('/api/deposits', { kind: 'client_retour', id: c.id });
    if (!r.ok) return toast(r.error, true);
    toast('Consigne rendue à ' + c.cust + ' · ' + money(c.amount)); reload();
  };
  const consigned = arts.filter(a => a.active && a.dep);
  if (!d) return error ? <div className="card"><Empty icon="cloud_off" title="Consignes indisponibles">{error}</Empty></div> : <div className="stk-loading"><div className="spinner" /></div>;
  return (
    <>
      <div className="card stk-table">
        <div className="card-head"><h3>Chez nous · dus aux fournisseurs</h3>
          <span className="row-gap">
            <Btn variant="ghost" size="sm" icon="add" disabled={!consigned.length || !data.suppliers.length} onClick={() => setSheet({ k: 'ouverture' })}>Casiers déjà là au départ</Btn>
            <Btn variant="outline" size="sm" icon="undo" disabled={!d.crates.length} onClick={() => setSheet({ k: 'rendu' })}>Rendre des vides</Btn>
          </span>
        </div>
        <div className="stk-row th dep"><span>Fournisseur</span><span>Article</span><span className="num">À rendre</span><span className="num">Valeur</span><span /></div>
        {d.crates.map(c => (
          <div key={c.sup + c.art} className="stk-row dep">
            <span><b>{supName(c.sup)}</b></span>
            <span className="muted">{c.name} · {fmt(c.dep)} F le {c.buy}</span>
            <span className="num tnum"><b>{plural(c.n, c.buy, c.buy + 's')}</b></span>
            <span className="num tnum">{money(c.value)}</span>
            <span className="num"><Btn variant="ghost" size="sm" onClick={() => setSheet({ k: 'rendu', sup: c.sup, art: c.art })}>Rendre</Btn></span>
          </div>
        ))}
        {!d.crates.length && <Empty small icon="recycling">{consigned.length ? 'Aucun casier consigné à rendre.' : 'Indiquez la consigne par casier dans la fiche des articles concernés (Articles › conditionnement) : les réceptions la suivent ensuite toutes seules.'}</Empty>}
      </div>
      <div className="card stk-table">
        <div className="card-head"><h3>Consignes clients</h3><Btn variant="outline" size="sm" icon="add" onClick={() => setSheet({ k: 'client' })}>Nouvelle consigne client</Btn></div>
        <div className="stk-row th dpc"><span>Date</span><span>Client</span><span>Consigné</span><span className="num">Montant</span><span /></div>
        {d.clients.map(c => (
          <div key={c.id} className="stk-row dpc">
            <span className="muted">{dateFr(c.at, { day: 'numeric', month: 'short' })}</span>
            <span><b>{c.cust}</b></span>
            <span className="muted">{c.n} {c.what}</span>
            <span className="num tnum">{money(c.amount)}</span>
            <span className="num"><Btn variant="ghost" size="sm" icon="assignment_return" onClick={() => void back(c)}>Rendu</Btn></span>
          </div>
        ))}
        {!d.clients.length && <Empty small icon="local_mall">Aucune consigne client en cours. Notez ici les bouteilles ou casiers emportés contre une consigne, pour la rendre au retour des vides.</Empty>}
      </div>
      {sheet && sheet.k !== 'client' && <CrateSheet kind={sheet.k} sup0={sheet.sup} art0={sheet.art} crates={d.crates} suppliers={data.suppliers.filter(s => s.active)} arts={consigned} onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
      {sheet?.k === 'client' && <ClientDepSheet onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
    </>
  );
}

function CrateSheet({ kind, sup0, art0, crates, suppliers, arts, onClose, onDone }: { kind: 'rendu' | 'ouverture'; sup0?: string; art0?: string; crates: Crates[]; suppliers: Supplier[]; arts: Article[]; onClose: () => void; onDone: () => void }) {
  const pairs = kind === 'rendu' ? crates : [];
  const [sup, setSup] = useState(sup0 || (kind === 'rendu' ? pairs[0]?.sup : suppliers[0]?.id) || '');
  const [art, setArt] = useState(art0 || (kind === 'rendu' ? pairs[0]?.art : arts[0]?.id) || '');
  const [n, setN] = useState('');
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const owed = crates.find(c => c.sup === sup && c.art === art);
  const a = arts.find(x => x.id === art);
  const save = async () => {
    const r = await postApi('/api/deposits', { kind, sup, art, n: Number(n || 0) }, rid);
    if (!r.ok) return setErr(r.error);
    toast(kind === 'rendu' ? n + ' vide(s) rendu(s) · la consigne est déduite de la dette' : 'Casiers de départ enregistrés'); onDone();
  };
  const artOpts = useMemo(() => (kind === 'rendu' ? pairs.filter(c => c.sup === sup).map(c => ({ id: c.art, name: c.name })) : arts.map(x => ({ id: x.id, name: x.name }))), [kind, pairs, sup, arts]);
  return (
    <Sheet title={kind === 'rendu' ? 'Rendre des vides au fournisseur' : 'Casiers déjà là au départ'} width="narrow" onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer</Btn></>}>
      <Field label="Fournisseur">
        <select className="input select" value={sup} onChange={e => { setSup(e.target.value); setArt(''); }}>
          <option value="">Choisir…</option>
          {(kind === 'rendu' ? [...new Set(pairs.map(c => c.sup))].map(id => suppliers.find(s => s.id === id) || { id, name: id }) : suppliers).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Article consigné">
        <select className="input select" value={art} onChange={e => setArt(e.target.value)}>
          <option value="">Choisir…</option>
          {artOpts.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </Field>
      <Field label={'Nombre de ' + (a?.buy?.unit || 'casier') + 's'} hint={kind === 'rendu' ? (owed ? owed.n + ' à rendre · ' + fmt(owed.dep) + ' F chacun, déduits de la dette' : '') : 'Vides ou pleins déjà chez nous : à rendre plus tard, consigne déjà payée.'}>
        <TextInput inputMode="numeric" value={n} onChange={e => setN(e.target.value.replace(/\D/g, ''))} />
      </Field>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

function ClientDepSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [cust, setCust] = useState('');
  const [what, setWhat] = useState('bouteilles');
  const [n, setN] = useState('');
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const save = async () => {
    const r = await postApi('/api/deposits', { kind: 'client', cust, what, n: Number(n || 0), amount: Number(amount || 0) }, rid);
    if (!r.ok) return setErr(r.error);
    toast('Consigne de ' + money(Number(amount || 0)) + ' notée pour ' + cust.trim()); onDone();
  };
  return (
    <Sheet title="Nouvelle consigne client" width="narrow" onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer</Btn></>}>
      <Field label="Client"><TextInput value={cust} onChange={e => setCust(e.target.value)} placeholder="Nom et téléphone" autoFocus /></Field>
      <div className="ppl-2">
        <Field label="Nombre"><TextInput inputMode="numeric" value={n} onChange={e => setN(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Quoi"><TextInput value={what} onChange={e => setWhat(e.target.value)} placeholder="bouteilles Pils, casier…" /></Field>
      </div>
      <Field label="Consigne encaissée (F)" hint="Encaissée en espèces hors addition ; rendue au retour des vides."><TextInput inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} /></Field>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}
