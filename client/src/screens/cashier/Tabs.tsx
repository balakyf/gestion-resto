// Ardoises (tabs): a bill put on a client's or a staff member's tab, the balances, and a debt settled at the till
// in cash, by mobile money or by card. Staff tabs are also kept back from pay by the back-office payroll.
import { useMemo, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { dateFr, fmt, hm, money, normalize } from '../../lib/format';
import { printHtml } from '../../lib/print';
import { telText, useApi } from '../../lib/people';
import type { PayMethod, Settings, TabOwner, TabPay } from '../../lib/types';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import { totalOf, type Bill } from './bills';

type Balance = { id: string; balance: number; last: number; settled?: number };
type Entry = { kind: 'charge' | 'payment' | 'deduction' | 'cancel'; amount: number; at: number; method: string; ref: string; who: string; note: string; ticket?: number; src?: string };

export const MOMO_OPS = ['Mixx by Yas', 'Moov Money'];
const KIND_LABEL: Record<Entry['kind'], string> = { charge: 'Consommation', payment: 'Règlement', deduction: 'Retenue sur la paie', cancel: 'Ticket annulé' };
const METHOD: Record<string, string> = { cash: 'espèces', momo: 'mobile money', card: 'carte', payroll: 'paie' };

/** every client of the directory and every active member of staff, with what they owe */
/** forBill: only accounts a bill may go on (active staff); otherwise also suspended staff who still owe or are owed */
function useAccounts(forBill: boolean) {
  const st = useAppState();
  // payroll deductions come through the 'people' signal
  const { data, error, reload } = useApi<{ tabs: Balance[] }>('/api/tabs', ['tabs', 'people']);
  const bal = useMemo(() => new Map((data?.tabs || []).map(t => [t.id, t])), [data]);
  const clients = useMemo(() => (st.clients || []).map(c => ({ id: 'client:' + c.id, name: c.name, info: c.tel ? telText(c.tel) : 'Client', kind: 'client' as const, b: bal.get('client:' + c.id) })), [st.clients, bal]);
  const staff = useMemo(() => (st.staff || [])
    .filter(p => p.status !== 'suspended' || (!forBill && !!bal.get('staff:' + p.id)?.balance))
    .map(p => ({ id: 'staff:' + p.id, name: p.name, info: (p.role || 'Personnel') + (p.status === 'suspended' ? ' · suspendu' : ' · retenue sur la paie'), kind: 'staff' as const, b: bal.get('staff:' + p.id) })), [st.staff, bal, forBill]);
  return { clients, staff, loaded: !!data, error, reload };
}

const sortByDebt = <T extends { name: string; b?: Balance }>(a: T, b: T) => (b.b?.balance || 0) - (a.b?.balance || 0) || a.name.localeCompare(b.name, 'fr');

export function TabsSheet({ bill, onClose, onPick, onOpen, onNewClient }: {
  bill?: Bill | null; onClose: () => void; onPick: (o: TabOwner) => void; onOpen: (id: string) => void; onNewClient: () => void;
}) {
  const { clients, staff, loaded, error } = useAccounts(!!bill);
  const [kind, setKind] = useState<'client' | 'staff'>('client');
  const [q, setQ] = useState('');
  const list = (kind === 'client' ? clients : staff).filter(a => !q.trim() || normalize(a.name + ' ' + a.info).includes(normalize(q.trim())));
  const rows = bill ? list.sort((a, b) => a.name.localeCompare(b.name, 'fr')) : list.sort(sortByDebt);
  const owed = (kind === 'client' ? clients : staff).reduce((a, x) => a + Math.max(0, x.b?.balance || 0), 0);
  return (
    <Sheet title={bill ? 'Mettre sur l’ardoise · ' + money(totalOf(bill)) : 'Ardoises'}
      sub={bill ? 'Choisissez le client ou le membre du personnel.' : 'Soldes en cours. Les règlements se font à la caisse.'}
      onClose={onClose} width="wide" className="cash-tabs-sheet">
      <Seg block value={kind} onChange={k => { setKind(k); setQ(''); }} options={[['client', 'Clients'], ['staff', 'Personnel']]} />
      <div className="cash-tabs-tools">
        <TextInput value={q} onChange={e => setQ(e.target.value)} placeholder={kind === 'client' ? 'Rechercher un client' : 'Rechercher une personne'} />
        {kind === 'client' && <Btn variant="outline" size="md" icon="person_add" onClick={onNewClient}>Nouveau client</Btn>}
      </div>
      {!bill && loaded && <div className="cash-tabs-owed"><span>Total dû · {kind === 'client' ? 'clients' : 'personnel'}</span><b className="tnum">{money(owed)}</b></div>}
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="cash-tabs-list scroll">
        {rows.length ? rows.map(a => {
          const bal = a.b?.balance || 0;
          return (
            <button key={a.id} type="button" className="cash-tab-row" onClick={() => (bill ? onPick({ id: a.id, name: a.name, kind: a.kind }) : onOpen(a.id))}>
              <span className="grow"><b className="ellipsis">{a.name}</b><span className="muted ellipsis">{a.info}</span></span>
              <span className={cx('amt tnum', !bal && 'faint')}>{loaded ? money(bal) : '…'}</span>
              {bill ? <span className="pick">Choisir</span> : <Icon name="chevron_right" className="faint" />}
            </button>
          );
        }) : (
          <Empty small icon={kind === 'client' ? 'group' : 'badge'} title={q ? 'Aucun résultat' : kind === 'client' ? 'Aucun client' : 'Aucun membre du personnel'}>
            {kind === 'client' ? 'Ajoutez le client avec « Nouveau client ».' : 'Les comptes du personnel se créent dans le back-office.'}
          </Empty>
        )}
      </div>
    </Sheet>
  );
}

/** a receipt for a debt settled at the till */
export function printTabPay(t: TabPay, st: Settings, balance: number | null): void {
  const esc = (x: unknown) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const row = (a: string, b: string, cls = '') => '<div class="r ' + cls + '"><span>' + esc(a) + '</span><span>' + esc(b) + '</span></div>';
  const d = new Date(t.at || Date.now());
  printHtml('<div class="c big">' + esc((st.name || 'Au Village').toUpperCase()) + '</div><div class="c b">RÈGLEMENT D’ARDOISE</div><hr>'
    + row(d.toLocaleDateString('fr-FR') + ' ' + hm(d), t.who || '') + '<div>' + esc(t.name) + '</div><hr>'
    + row('Montant réglé', fmt(t.amount) + ' F', 'b big') + row('Mode', ({ cash: 'Espèces', momo: 'Mobile money', card: 'Carte' } as Record<string, string>)[t.method] + (t.op ? ' · ' + t.op : ''))
    + (t.ref ? row('Référence', t.ref) : '') + (balance != null ? row('Reste dû', fmt(balance) + ' F', 'b') : '') + '<hr><div class="c">Merci</div>');
}

export function TabSheet({ id, open, onClose, onBack }: { id: string; open: boolean; onClose: () => void; onBack: () => void }) {
  const st = useAppState(), store = getStore(), me = store.me!;
  const { data, error } = useApi<{ id: string; balance: number; entries: Entry[] }>('/api/tabs/' + encodeURIComponent(id), ['tabs', 'people']);
  const owner = id.startsWith('staff:') ? (st.staff || []).find(p => 'staff:' + p.id === id) : (st.clients || []).find(c => 'client:' + c.id === id);
  const name = owner?.name || '';
  const bal = data?.balance ?? 0;
  const [amount, setAmount] = useState(''), [method, setMethod] = useState<PayMethod>('cash');
  const [op, setOp] = useState(MOMO_OPS[0]), [ref, setRef] = useState(''), [err, setErr] = useState('');
  const n = parseInt(amount || '0', 10) || 0;

  const settle = () => {
    if (!open) return setErr('Ouvrez la caisse avant d’encaisser.');
    if (!n) return setErr('Indiquez le montant réglé.');
    if (n > bal) return setErr('L’ardoise n’est que de ' + money(bal) + '.');
    if (method === 'momo' && !ref.trim()) return setErr('Indiquez la référence de la transaction mobile money.');
    const tid = 'tp-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const t: TabPay = { id: tid, tab: id, name, amount: n, method, ref: ref.trim(), ...(method === 'momo' ? { op } : {}), who: me.short, at: Date.now(), ...(store.state.shift?.id ? { shiftId: store.state.shift.id } : {}) };
    store.update(d => {
      d.tabpays = (d.tabpays || []).concat([t]);
      return { kind: 'tab', text: 'Règlement d’ardoise · ' + name + ' · ' + money(n) + ' · ' + METHOD[method] };
    }, {
      onDone: data => {
        const a = data.assigned && data.assigned['tabpay:' + tid];
        toast(money(n) + ' réglés sur l’ardoise de ' + name);
        setTimeout(() => printTabPay({ ...t, ...(a || {}), ref: t.ref, op: t.op }, st.settings || {}, a ? a.balance : null), 30);
      },
    });
    setAmount(''); setRef(''); setErr('');
  };

  return (
    <Sheet title={name || 'Ardoise'} sub={id.startsWith('staff:') ? 'Personnel · le solde est retenu sur la paie s’il n’est pas réglé' : 'Client'} onClose={onClose} width="xwide"
      headExtra={<Btn variant="ghost" size="md" icon="arrow_back" onClick={onBack}>Ardoises</Btn>}>
      <div className="cash-tab">
        <div className="cash-tab-hist">
          <div className="cash-tab-bal"><span>Reste dû</span><b className="tnum">{data ? money(bal) : '…'}</b></div>
          {error && <ErrorLine>{error}</ErrorLine>}
          <div className="scroll">
            {data && (data.entries.length ? data.entries.map((e, i) => (
              <div key={i} className={cx('cash-tab-entry', e.kind)}>
                <span className="grow">
                  <b>{KIND_LABEL[e.kind]}{e.ticket ? ' · ticket n° ' + e.ticket : ''}{e.method && e.kind === 'payment' ? ' · ' + (METHOD[e.method] || e.method) : ''}</b>
                  <span className="muted">{dateFr(e.at, { day: '2-digit', month: 'short' })} {hm(e.at)}{e.who ? ' · ' + e.who : ''}{e.ref ? ' · réf. ' + e.ref : ''}{e.src ? ' · ' + e.src : ''}</span>
                </span>
                <span className="amt tnum">{(e.kind === 'charge' ? '+' : '−') + money(e.amount)}</span>
              </div>
            )) : <Empty small icon="receipt_long" title="Aucune opération">Les additions mises sur cette ardoise s’affichent ici.</Empty>)}
          </div>
        </div>
        <div className="cash-tab-pay">
          <b className="cash-moves-h">Encaisser un règlement</b>
          <Field label="Montant">
            <TextInput className="cash-float" value={amount} inputMode="numeric" placeholder="0 F" onChange={e => { setAmount(e.target.value.replace(/\D/g, '').slice(0, 9)); setErr(''); }} />
            <div className="chips">
              <Chip size="sm" disabled={!bal} onClick={() => { setAmount(String(bal)); setErr(''); }}>Tout · {fmt(bal)}</Chip>
              {[5000, 10000].filter(v => v < bal).map(v => <Chip key={v} size="sm" onClick={() => { setAmount(String(v)); setErr(''); }}>{fmt(v)}</Chip>)}
            </div>
          </Field>
          <Field label="Mode de paiement">
            <Seg block value={method} onChange={m => { setMethod(m); setErr(''); }} options={[['cash', 'Espèces'], ['momo', 'Mobile money'], ['card', 'Carte']]} />
          </Field>
          {method === 'momo' && <div className="chips">{MOMO_OPS.map(o => <Chip key={o} size="sm" on={op === o} onClick={() => setOp(o)}>{o}</Chip>)}</div>}
          {method !== 'cash' && <TextInput value={ref} maxLength={60} onChange={e => { setRef(e.target.value); setErr(''); }} placeholder={method === 'momo' ? 'Référence de la transaction' : 'N° du reçu carte (facultatif)'} />}
          {err && <ErrorLine>{err}</ErrorLine>}
          <Btn variant="primary" size="lg" block icon="payments" onClick={settle} disabled={!data || !bal}>{n ? 'Encaisser ' + money(n) : 'Encaisser le règlement'}</Btn>
          {!open && <span className="faint small">La caisse est fermée : ouvrez-la pour encaisser.</span>}
        </div>
      </div>
    </Sheet>
  );
}

/** the client a bill is for (visits and spending in the back-office), chosen at the till */
export function ClientPickSheet({ current, onClose, onPick, onNew }: { current: string | null; onClose: () => void; onPick: (id: string | null) => void; onNew: () => void }) {
  const st = useAppState();
  const [q, setQ] = useState('');
  const nq = normalize(q.trim());
  const list = (st.clients || []).filter(c => !nq || normalize(c.name).includes(nq) || c.tel.includes(nq.replace(/\s/g, ''))).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return (
    <Sheet title="Client de l’addition" sub="Facultatif : ses visites et ses dépenses se comptent dans le back-office." onClose={onClose} width="wide" className="cash-tabs-sheet">
      <div className="cash-tabs-tools">
        <TextInput value={q} onChange={e => setQ(e.target.value)} placeholder="Rechercher un nom ou un numéro" autoFocus />
        <Btn variant="outline" size="md" icon="person_add" onClick={onNew}>Nouveau client</Btn>
      </div>
      <div className="cash-tabs-list scroll">
        {current && <button type="button" className="cash-tab-row" onClick={() => onPick(null)}><span className="grow"><b>Aucun client</b><span className="muted">Retirer le client de cette addition</span></span><Icon name="close" className="faint" /></button>}
        {list.length ? list.map(c => (
          <button key={c.id} type="button" className={cx('cash-tab-row', c.id === current && 'on')} onClick={() => onPick(c.id)}>
            <span className="grow"><b className="ellipsis">{c.name}</b><span className="muted ellipsis">{c.tel ? telText(c.tel) : 'Client'}</span></span>
            {c.id === current ? <Icon name="check" /> : <span className="pick">Choisir</span>}
          </button>
        )) : <Empty small icon="group" title={q ? 'Aucun résultat' : 'Aucun client'}>Ajoutez le client avec « Nouveau client ».</Empty>}
      </div>
    </Sheet>
  );
}
