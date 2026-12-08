// Cashier: bills waiting by waiter, cash payment with change, ticket or VAT invoice, discounts and
// cancellations signed by the manager, till opening and closing with a count by note and coin.
// One person runs the till and the bar: the « Bar » view in the header shows the bar's tickets (the bar screen itself).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getStore, logout } from '../../lib/store';
import { ClockInButton } from './ClockIn';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ago, covers, fmt, hm, money, plural } from '../../lib/format';
import { vatOf } from '../../lib/money';
import { billLabel, printReceipt, printZ, receipt, subTotal } from '../../lib/print';
import { allBills, billOf, methodOf, movesSum, tillMoves, tillSums, tillTabPays, totalOf, type Bill, type CashSheet } from './bills';
import { Avatar, Btn, Chip, Clock, Empty, Icon, Seg, TextInput, cx } from '../../ui/ui';
import { CancelSheet, CloseSheet, ClosedSheet, DiscountSheet, OpenSheet, ReceiptSheet } from './Sheets';
import { MoveCancelSheet, MovesSheet } from './Moves';
import { ClientPickSheet, MOMO_OPS, TabSheet, TabsSheet } from './Tabs';
import { ClientSheet } from '../manager/Clients';
import type { PayMethod, TabOwner } from '../../lib/types';
import { OnlineOrders, OnlineSwitch } from './OnlineOrders';
import { deliveryInfo, markOut } from './online';
import './cashier.css';
import { PrintSheet, useTicketCtx } from '../kitchen/Tools';
import { autoPrintOn, useAutoPrint } from '../../lib/ticketPrint';
import type { Dest } from '../../lib/types';
import { tickets } from '../../lib/tickets';
import Kitchen from '../kitchen/Kitchen';

const MODE: Record<string, string> = { print: 'imprimée', tablet: 'montrée sur tablette', counter: 'au comptoir' };

export default function Cashier() {
  const st = useAppState();
  const refs = useRefs();
  const now = useNow(15000);
  const store = getStore();
  const me = store.me!;
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<'pending' | 'paid'>('pending');
  const [recv, setRecv] = useState('');
  const [doc, setDoc] = useState<'ticket' | 'invoice'>('ticket');
  const [invName, setInvName] = useState('');
  const [invNif, setInvNif] = useState('');
  const [method, setMethod] = useState<PayMethod>('cash');
  const [ref, setRef] = useState('');
  const [op, setOp] = useState(MOMO_OPS[0]);
  /** the directory client this bill is for (optional) */
  const [client, setClient] = useState<string | null>(null);
  /** a client just created from the tabs: its sheet closes after it chose what comes next */
  const clientSaved = useRef(false);
  const [sheet, setSheet] = useState<CashSheet | null>(null);
  // « Caisse » or « Bar »: the bar view stays mounted while hidden, so a new drinks ticket still rings
  const [view, setView] = useState<'till' | 'bar'>(() => { try { return sessionStorage.getItem('av-cash-view') === 'bar' ? 'bar' : 'till'; } catch { return 'till'; } });
  const pickView = (v: 'till' | 'bar') => { setView(v); try { sessionStorage.setItem('av-cash-view', v); } catch { /* private mode */ } };
  // bons de secours: the cashier prints the tickets of a kitchen or bar screen that is down
  const [backup, setBackup] = useState(false);
  const [printing, setPrinting] = useState(() => (['cuisine', 'bar'] as Dest[]).filter(d => autoPrintOn(d, 'caisse')));
  const ticketCtx = useTicketCtx();
  useAutoPrint(st, ['cuisine', 'bar'], d => printing.includes(d), ticketCtx);

  const bills = useMemo(() => allBills(st, refs.zoneOfTable), [st, refs]);
  const pend = bills.filter(b => b.status === 'pending');
  const paid = bills.filter(b => b.status !== 'pending').sort((a, b) => (b.paidAt || 0) - (a.paidAt || 0));
  const cur = bills.find(b => b.id === sel) || null;
  const shift = st.shift, open = !!(shift && !shift.closed);
  const sums = useMemo(() => tillSums(paid, tillTabPays(st)), [paid, st]);
  const cashIn = sums.cash + sums.tabCash;
  const moves = useMemo(() => tillMoves(st), [st]);
  const mv = movesSum(moves);
  const expected = open ? shift!.float + cashIn + mv.in - mv.out : 0;
  const withWaiters = pend.filter(b => b.w).reduce((a, b) => a + totalOf(b), 0);
  const settings = st.settings || {};
  const person = refs.person;

  const bar = useMemo(() => tickets(st, 'bar'), [st]);
  const barNew = bar.filter(t => t.status === 'new'), barOpen = bar.filter(t => t.status !== 'ready').length;
  // a new drinks ticket while the till is shown: a message too, on top of the bar's own sound
  const barSeen = useRef<Set<string> | null>(null);
  const barKey = barNew.map(t => t.id).join(',');
  useEffect(() => {
    const ids = barNew.map(t => t.id);
    if (barSeen.current && view === 'till') {
      const fresh = barNew.filter(t => !barSeen.current!.has(t.id));
      if (fresh.length) toast('Nouveau bon au bar · ' + fresh.map(t => (t.take ? 'Commande ' : 'Table ') + t.tid).join(', '));
    }
    barSeen.current = new Set(ids);
  }, [barKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: string | null) => { setSel(id); setRecv(''); setDoc('ticket'); setInvName(''); setInvNif(''); setMethod('cash'); setRef(''); setOp(MOMO_OPS[0]); setClient(null); };

  const receiptOf = useCallback((b: Bill) => receipt({ ...b, total: totalOf(b) }, settings, person(b.w)?.short || '', me.short), [settings, person, me.short]);
  const printBill = (id: string, copy = false) => {
    const b = allBills(store.state, refs.zoneOfTable).find(x => x.id === id);
    if (b && b.status !== 'pending') printReceipt(receiptOf(b), copy);
  };

  // ---- keypad ----
  const key = (k: string) => setRecv(r => (k === 'back' ? r.slice(0, -1) : k === 'clear' ? '' : r.length < 8 ? (r + k).replace(/^0+/, '') : r));
  const addNote = (n: number) => setRecv(r => String((parseInt(r || '0', 10) || 0) + n));

  const pay = () => {
    const b = cur;
    if (!b || b.status !== 'pending') return;
    const tot = totalOf(b), got = method === 'cash' ? parseInt(recv || '0', 10) || 0 : tot, r = ref.trim();
    if (!open) return toast('Ouvrez la caisse avant d’encaisser', true);
    if (got < tot) return toast('Montant reçu insuffisant', true);
    if (method === 'momo' && !r) return toast('Indiquez la référence de la transaction mobile money', true);
    if (doc === 'invoice' && !invName.trim()) return toast('Indiquez le nom du client pour la facture', true);
    const pid = b.id + '-' + Date.now().toString(36), p = person(b.w);
    store.update(d => {
      const o = d.orders[b.id];
      if (!o || !o.bill) return;
      // billed from the order as it is when the payment leaves, not as it was on screen
      const nb = billOf(b.id, o, refs.zoneOfTable), t = totalOf(nb);
      delete d.orders[b.id];
      d.paid = (d.paid || []).concat([{
        id: pid, src: b.src, zone: b.zone, w: b.w || null, g: b.g, at: b.at, mode: b.mode, lines: nb.lines, discount: nb.discount, status: 'paid',
        // non-cash: the amount the customer was charged, so the server refuses it if the bill changed meanwhile
        ...(method !== 'cash' ? { amount: tot } : {}),
        paidAt: Date.now(), recv: method === 'cash' ? got : t, total: t, change: method === 'cash' ? got - t : 0, doc, invName: doc === 'invoice' ? invName.trim() : '', invNif: doc === 'invoice' ? invNif.trim() : '',
        method, ...(method !== 'cash' ? { ref: r } : {}), ...(method === 'momo' ? { op } : {}), ...(client ? { client } : {}),
      }]);
      return { kind: 'pay', tid: b.src, text: 'Encaissé · ' + billLabel(b.src) + ' · ' + money(t) + (method === 'momo' ? ' · mobile money' : method === 'card' ? ' · carte' : '') + (p ? ' · apporté par ' + p.short : '') };
    }, {
      onDone: () => setTimeout(() => printBill(pid), 30),
      onError: () => { setSheet(s => (s && s.k === 'receipt' && s.id === pid ? null : s)); select(b.id); },
    });
    setSel(pid); setRecv(''); setSheet({ k: 'receipt', id: pid });
  };

  /** the bill goes on a client's or staff member's tab: a sale with nothing received now */
  /** returns false when the bill could not go on the tab (nothing was sent) */
  const putOnTab = (b: Bill, who: TabOwner): boolean => {
    if (!open) { toast('Ouvrez la caisse avant d’encaisser', true); return false; }
    const pid = b.id + '-' + Date.now().toString(36), shown = totalOf(b);
    store.update(d => {
      const o = d.orders[b.id];
      if (!o || !o.bill) return;
      const nb = billOf(b.id, o, refs.zoneOfTable), t = totalOf(nb);
      delete d.orders[b.id];
      d.paid = (d.paid || []).concat([{
        id: pid, src: b.src, zone: b.zone, w: b.w || null, g: b.g, at: b.at, mode: b.mode, lines: nb.lines, discount: nb.discount, status: 'paid',
        amount: shown, paidAt: Date.now(), recv: 0, total: t, change: 0, doc: 'ticket', method: 'tab', onTab: who, ...(who.kind === 'client' ? { client: who.id.slice(7) } : {}),
      }]);
      return { kind: 'tab', tid: b.src, text: 'Ardoise · ' + who.name + ' · ' + billLabel(b.src) + ' · ' + money(t) };
    }, {
      onDone: () => { toast(money(totalOf(b)) + ' mis sur l’ardoise de ' + who.name + (who.kind === 'staff' ? ' · retenue sur la paie si non réglé' : '')); setTimeout(() => printBill(pid), 30); },
      onError: () => { setSheet(s => (s && s.k === 'receipt' && s.id === pid ? null : s)); select(b.id); },
    });
    setSel(pid); setRecv(''); setSheet({ k: 'receipt', id: pid });
    return true;
  };

  // a physical keyboard works too: digits, backspace, Enter to cash in
  useEffect(() => {
    // the keys belong to the bill only while the till is shown, not the bar, and only for a cash payment
    if (!cur || cur.status !== 'pending' || sheet || view !== 'till' || method !== 'cash') return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) { key(e.key); e.preventDefault(); }
      else if (e.key === 'Backspace') { key('back'); e.preventDefault(); }
      else if (e.key === 'Delete') { key('clear'); e.preventDefault(); }
      else if (e.key === 'Enter') { pay(); e.preventDefault(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  // a bill that was paid or cancelled elsewhere: keep the selection on what exists
  useEffect(() => { if (sel && !cur && !(sheet && sheet.k === 'receipt')) setSel(null); }, [sel, cur, sheet]);
  // a sheet about a bill or a cash move that is gone (paid or cancelled on another screen) closes, so the keyboard works again
  const sheetGone = !!sheet && ((sheet.k === 'tabs' && !!sheet.forBill && !bills.some(x => x.id === sheet.forBill && x.status === 'pending'))
    || (sheet.k === 'moveCancel' && !moves.some(x => x.id === sheet.id && x.status === 'ok')));
  useEffect(() => { if (sheetGone) setSheet(null); }, [sheetGone]);

  const groups = useMemo(() => {
    const ws: string[] = [];
    for (const b of pend) { const k = b.w || ''; if (!ws.includes(k)) ws.push(k); }
    return ws.map(w => {
      const bs = pend.filter(b => (b.w || '') === w), p = w ? person(w) : null, t = bs.reduce((a, b) => a + totalOf(b), 0);
      return { w, name: p ? p.name : w || 'Comptoir', ini: p ? p.ini : w ? w.slice(0, 2).toUpperCase() : 'C', sub: w ? plural(bs.length, 'addition', 'additions') + ' · ' + money(t) + ' à remettre' : 'Payé directement à la caisse', bills: bs };
    });
  }, [pend, person]);

  const shiftLine = open ? 'Ouverte à ' + hm(shift!.openedAt || now) + ' · fond de caisse ' + fmt(shift!.float) + ' F'
    : 'Caisse fermée' + (shift && shift.closed && shift.closedAt ? ' · clôturée à ' + hm(shift.closedAt) : '');

  return (
    <div className={cx('cash', cur && 'has-cur')}>
      <header className="cash-head">
        <span className="cash-mark"><Icon name="point_of_sale" /></span>
        <div className="cash-title"><h1>Caisse</h1><span className={cx(!open && 'closed')} title={shiftLine}>{shiftLine}</span></div>
        <div className="seg cash-view" role="tablist" aria-label="Vue">
          <button type="button" role="tab" aria-selected={view === 'till'} className={cx(view === 'till' && 'on')} onClick={() => pickView('till')}>
            <Icon name="point_of_sale" size={20} />Encaisser{pend.length > 0 && <span className="n tnum">{pend.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={view === 'bar'} className={cx(view === 'bar' && 'on')} onClick={() => pickView('bar')}>
            <Icon name="local_bar" size={20} />Bar{barNew.length > 0 ? <span className="n hot tnum">{barNew.length}</span> : barOpen > 0 && <span className="n tnum">{barOpen}</span>}
          </button>
        </div>
        <div className="grow" />
        <Btn variant={printing.length ? 'ok' : 'outline'} size="md" icon="print" className="cash-shift-btn sec" onClick={() => setBackup(true)}
          title="Imprimer les bons de la cuisine ou du bar si leur écran est en panne">
          <span className="lbl">{printing.length ? 'Bons ' + printing.map(d => (d === 'bar' ? 'bar' : 'cuisine')).join(' + ') : 'Bons de secours'}</span>
        </Btn>
        <Btn variant="outline" size="md" icon="menu_book" className="cash-shift-btn" onClick={() => setSheet({ k: 'tabs' })} title="Ardoises"><span className="lbl">Ardoises</span></Btn>
        {open && (
          <Btn variant="outline" size="md" icon="swap_vert" className="cash-shift-btn sec" onClick={() => setSheet({ k: 'moves' })}
            title="Retraits et apports"><span className="lbl">Retrait / apport</span></Btn>
        )}
        <OnlineSwitch short={me.short} />
        <ClockInButton />
        <Btn variant={open ? 'outline' : 'primary'} size="md" icon={open ? 'lock_clock' : 'lock_open'} className="cash-shift-btn"
          onClick={() => setSheet(open ? { k: 'close' } : { k: 'open' })}><span className="lbl">{open ? 'Clôturer la caisse' : 'Ouvrir la caisse'}</span></Btn>
        <div className="cash-me">
          <Avatar ini={me.ini} />
          <span className="cash-me-text"><b>{me.name}</b><span className="faint">{me.role || 'Caisse'}</span></span>
          <button type="button" className="icon-btn" title="Se déconnecter" aria-label="Se déconnecter" onClick={() => void logout()}><Icon name="logout" /></button>
        </div>
        <Clock now={now} className="cash-clock" />
      </header>

      <div className={cx('cash-barview', view !== 'bar' && 'off')}><Kitchen station="bar" embedded /></div>

      {view === 'till' && <div className="cash-body">
        <aside className="cash-list">
          <div className="cash-kpis">
            <span><small>Encaissé (espèces)</small><b className="tnum">{money(cashIn)}</b></span>
            <span><small>Attendu dans le tiroir</small><b className="tnum">{money(expected)}</b></span>
            <span><small>Chez les serveurs</small><b className="tnum bill-ink">{money(withWaiters)}</b></span>
          </div>
          <OnlineOrders me={me.id} short={me.short} />
          <div className="cash-tabs">
            <Seg block value={tab} onChange={setTab} options={[['pending', 'À encaisser · ' + pend.length], ['paid', 'Encaissées · ' + paid.length]]} />
          </div>
          <div className="cash-list-body scroll">
            {tab === 'pending' && (pend.length ? groups.map(g => (
              <div key={g.w} className="cash-group">
                <div className="cash-group-head">
                  <Avatar ini={g.ini} size="sm" />
                  <span className="grow"><b className="ellipsis">{g.name}</b><span className="muted">{g.sub}</span></span>
                </div>
                {g.bills.map(b => (
                  <button key={b.id} type="button" className={cx('cash-row', b.id === sel && 'on')} onClick={() => select(b.id)}>
                    <span className="lab">{b.src}</span>
                    <span className="grow">
                      <b className="ellipsis">{b.src.indexOf('A-') === 0 || b.src.indexOf('L-') === 0 ? b.zone : 'Table ' + b.src + (b.zone ? ' · ' + b.zone : '')}</b>
                      <span className={cx('muted ellipsis', b.outdated > 0 && 'warn-ink')}>Il y a {ago(b.at, now)} · {MODE[b.mode] || ''}{b.outdated ? ' · modifiée, à réimprimer' : ''}</span>
                    </span>
                    <span className="amt tnum">{money(totalOf(b))}</span>
                  </button>
                ))}
              </div>
            )) : <Empty small icon="receipt_long" title="Aucune addition en attente">Elles apparaissent ici dès qu’un serveur les demande.</Empty>)}
            {tab === 'paid' && (paid.length ? paid.map(b => {
              const p = person(b.w), canc = b.status === 'cancelled';
              return (
                <button key={b.id} type="button" className={cx('cash-row paid', b.id === sel && 'on', canc && 'cancelled')} onClick={() => select(b.id)}>
                  <span className="time tnum">{b.paidAt ? hm(b.paidAt) : '—'}</span>
                  <span className="grow">
                    <b className="ellipsis">{billLabel(b.src)} · {p ? p.short : 'Comptoir'}</b>
                    <span className="muted ellipsis">{b.ticket ? 'Ticket n° ' + b.ticket : 'Ticket en cours d’envoi'}{canc ? ' · annulé' : methodOf(b) === 'tab' ? ' · ardoise ' + (b.onTab?.name || '') : methodOf(b) === 'momo' ? ' · mobile money' : methodOf(b) === 'card' ? ' · carte' : b.doc === 'invoice' ? ' · facture TVA' : ''}</span>
                  </span>
                  <Icon name={canc ? 'block' : methodOf(b) === 'tab' ? 'menu_book' : methodOf(b) === 'momo' ? 'smartphone' : methodOf(b) === 'card' ? 'credit_card' : b.doc === 'invoice' ? 'description' : 'receipt'} className="faint" />
                  <span className="amt tnum">{money(totalOf(b))}</span>
                </button>
              );
            }) : <Empty small icon="receipt" title="Aucun ticket encaissé">Les tickets de cette caisse s’affichent ici.</Empty>)}
          </div>
        </aside>

        {cur ? (
          <>
            <BillPanel b={cur} onBack={() => select(null)}
              onDiscount={() => setSheet({ k: 'discount' })}
              onTab={() => setSheet({ k: 'tabs', forBill: cur.id })}
              onReprint={() => { setSheet({ k: 'receipt', id: cur.id, reprint: true }); printBill(cur.id, true); }}
              onCancel={() => setSheet({ k: 'cancel', id: cur.id })} />
            <PayPanel b={cur} recv={recv} doc={doc} invName={invName} invNif={invNif} open={open}
              clientName={client ? (st.clients || []).find(c => c.id === client)?.name || '' : ''} onClient={() => setSheet({ k: 'pickClient' })}
              method={method} payRef={ref} op={op} onMethod={m => { setMethod(m); setRef(''); }} onRef={setRef} onOp={setOp}
              onKey={key} onNote={addNote} onExact={() => setRecv(String(totalOf(cur)))}
              onDoc={setDoc} onInvName={setInvName} onInvNif={setInvNif} onPay={pay} />
          </>
        ) : (
          <section className="cash-none">
            <Empty icon={!open ? 'point_of_sale' : pend.length ? 'touch_app' : 'hourglass_empty'}
              title={!open ? 'La caisse est fermée' : pend.length ? 'Choisissez une addition' : 'Aucune addition pour l’instant'}
              action={!open && <Btn variant="primary" size="lg" icon="lock_open" onClick={() => setSheet({ k: 'open' })}>Ouvrir la caisse</Btn>}>
              {!open ? 'Saisissez le fond de caisse pour commencer le service.' : pend.length ? 'Touchez une addition dans la liste à gauche pour l’encaisser.' : 'Les additions demandées par les serveurs arrivent ici en direct.'}
            </Empty>
          </section>
        )}
      </div>}

      {sheet?.k === 'receipt' && (() => {
        const b = bills.find(x => x.id === sheet.id);
        return b ? <ReceiptSheet b={b} r={receiptOf(b)} reprint={!!sheet.reprint} waiter={person(b.w)?.short || ''} onClose={() => setSheet(null)} /> : null;
      })()}
      {sheet?.k === 'discount' && cur && cur.status === 'pending' && <DiscountSheet b={cur} onClose={() => setSheet(null)} onDone={() => setRecv('')} />}
      {sheet?.k === 'cancel' && (() => {
        const b = bills.find(x => x.id === sheet.id);
        return b && b.status === 'paid' ? <CancelSheet b={b} onClose={() => setSheet(null)} /> : null;
      })()}
      {backup && <PrintSheet stations={['cuisine', 'bar']} where="caisse" onClose={() => setBackup(false)} onChange={() => setPrinting((['cuisine', 'bar'] as Dest[]).filter(d => autoPrintOn(d, 'caisse')))} />}
      {sheet?.k === 'open' && <OpenSheet onClose={() => setSheet(null)} onOpened={() => { setSheet(null); select(null); setTab('pending'); }} />}
      {sheet?.k === 'close' && open && (
        <CloseSheet shift={shift!} expected={expected} sums={sums} movesIn={mv.in} movesOut={mv.out} pending={pend.filter(b => b.w)} onClose={() => setSheet(null)}
          onClosed={(counted, exp) => setSheet({ k: 'closed', counted, exp })}
          onZ={z => printZ(z, settings, paid.filter(b => b.status === 'paid').length, paid.filter(b => b.status === 'cancelled').length, moves, sums)} />
      )}
      {sheet?.k === 'moves' && open && (
        <MovesSheet moves={moves} expected={expected} settings={settings} initial={sheet.kind} onClose={() => setSheet(null)} onCancel={id => setSheet({ k: 'moveCancel', id })} />
      )}
      {sheet?.k === 'moveCancel' && (() => {
        const m = moves.find(x => x.id === sheet.id);
        return m && m.status === 'ok' ? <MoveCancelSheet m={m} onClose={() => setSheet({ k: 'moves' })} /> : null;
      })()}
      {sheet?.k === 'tabs' && (() => {
        const fb = sheet.forBill ? bills.find(x => x.id === sheet.forBill && x.status === 'pending') : null;
        if (sheet.forBill && !fb) return null;
        return <TabsSheet bill={fb} onClose={() => setSheet(null)} onPick={who => { if (fb) putOnTab(fb, who); }}
          onOpen={id => setSheet({ k: 'tab', id })} onNewClient={() => setSheet({ k: 'client', ...(fb ? { forBill: fb.id } : {}) })} />;
      })()}
      {sheet?.k === 'tab' && <TabSheet id={sheet.id} open={open} onClose={() => setSheet(null)} onBack={() => setSheet({ k: 'tabs' })} />}
      {sheet?.k === 'pickClient' && <ClientPickSheet current={client} onClose={() => setSheet(null)} onPick={id => { setClient(id); setSheet(null); }} onNew={() => setSheet({ k: 'client', pick: true })} />}
      {sheet?.k === 'client' && <ClientSheet id={null} onClose={() => { if (clientSaved.current) clientSaved.current = false; else setSheet(sheet.pick ? { k: 'pickClient' } : { k: 'tabs', ...(sheet.forBill ? { forBill: sheet.forBill } : {}) }); }}
        onSaved={c => {
          clientSaved.current = true;
          if (sheet.pick) { setClient(c.id); setSheet(null); return; }
          const fb = sheet.forBill ? bills.find(x => x.id === sheet.forBill && x.status === 'pending') : null;
          // when the bill cannot go on the tab, closing the form goes back to the list
          if (fb) { if (!putOnTab(fb, { id: 'client:' + c.id, name: c.name, kind: 'client' })) clientSaved.current = false; }
          else setSheet({ k: 'tabs' });
        }} />}
      {sheet?.k === 'closed' && <ClosedSheet counted={sheet.counted} exp={sheet.exp} closedAt={shift?.closedAt} onClose={() => setSheet(null)} onReopen={() => setSheet({ k: 'open' })} />}
    </div>
  );
}

function BillPanel({ b, onBack, onDiscount, onTab, onReprint, onCancel }: { b: Bill; onBack: () => void; onDiscount: () => void; onTab: () => void; onReprint: () => void; onCancel: () => void }) {
  const refs = useRefs();
  const st = useAppState();
  // an online delivery: the rider leaving is recorded here, and the customer's page shows « En route »
  const web = b.status === 'pending' ? st.orders[b.id] : undefined;
  const tot = totalOf(b), p = refs.person(b.w), take = b.src.indexOf('A-') === 0 || b.src.indexOf('L-') === 0;
  const pend = b.status === 'pending', canc = b.status === 'cancelled';
  const meta = [take ? b.zone.replace(/^(À emporter|Livraison) · /, 'Client : ') : b.zone, covers(b.g), p ? 'Serveur : ' + p.short : 'Comptoir', 'demandée à ' + hm(b.at)].filter(Boolean).join(' · ');
  return (
    <section className="cash-bill">
      <button type="button" className="cash-back" onClick={onBack}><Icon name="arrow_back" />Additions</button>
      <div className="cash-paper">
        <div className="cash-bill-head">
          <div className="grow"><h2>{billLabel(b.src)}</h2><span className="muted">{meta}</span></div>
          <span className={cx('pill', pend ? (b.outdated ? 'warn' : 'bill') : canc ? 'bad' : 'ok')}>
            {pend ? (b.outdated ? 'Modifiée · à réimprimer' : 'À encaisser') : canc ? 'Ticket annulé' : 'Encaissée à ' + hm(b.paidAt || Date.now())}
          </span>
        </div>
        {(() => {
          const info = deliveryInfo(web);
          return info && (
            <div className="cash-web-cust cash-deliv">
              {info.tel && <a className="cash-web-tel" href={'tel:' + info.tel}><Icon name="call" />{info.tel.replace(/(\d{2})(?=\d)/g, '$1 ')}</a>}
              {info.addr && <span><Icon name="location_on" size={18} />{info.addr}</span>}
              {info.landmark && <span><Icon name="signpost" size={18} />{info.landmark}</span>}
              {info.note && <span className="cash-web-note"><Icon name="sticky_note_2" size={18} />{info.note}</span>}
            </div>
          );
        })()}
        <div className="cash-lines">
          <div className="cash-line th"><span>Qté</span><span>Article</span><span>P.U.</span><span>Total</span></div>
          {b.lines.map((l, i) => (
            <div key={i} className="cash-line">
              <span className="tnum q">{l.qty}</span>
              <span className="nm"><b>{l.name}</b>{l.detail && <small>{l.detail}</small>}</span>
              <span className="tnum muted">{fmt(l.unit)}</span>
              <span className="tnum">{fmt(l.qty * l.unit)}</span>
            </div>
          ))}
        </div>
        <div className="cash-sums">
          <div className="kv"><span>Sous-total</span><span className="tnum">{money(subTotal(b))}</span></div>
          {b.discount && <div className="kv disc"><span>Remise {b.discount.label} · {b.discount.reason} · accordée par {b.discount.by}</span><span className="tnum">−{money(b.discount.amount)}</span></div>}
          <div className="kv total"><span>Total</span><span className="tnum">{money(tot)}</span></div>
          <span className="faint">dont TVA 18 % : {money(vatOf(tot))}</span>
        </div>
      </div>
      <div className="cash-bill-actions">
        {web?.web && !web.out && <Btn variant="primary" size="md" icon="delivery_dining" onClick={() => getStore().update(markOut(b.id))}>Parti en livraison</Btn>}
        {web?.web && !!web.out && <span className="pill ok cash-out-pill"><Icon name="delivery_dining" size={18} />En route depuis {hm(web.out)}</span>}
        {pend && !b.discount && <Btn variant="outline" size="md" icon="sell" onClick={onDiscount}>Remise · manager</Btn>}
        {pend && <Btn variant="outline" size="md" icon="menu_book" onClick={onTab}>Mettre sur l’ardoise</Btn>}
        {!pend && <Btn variant="outline" size="md" icon="print" onClick={onReprint} disabled={!b.ticket}>Réimprimer</Btn>}
        {!pend && !canc && !!b.ticket && <Btn variant="danger-outline" size="md" icon="block" onClick={onCancel}>Annuler le ticket · manager</Btn>}
      </div>
    </section>
  );
}

function paidInfo(b: Bill): string {
  if (b.status === 'cancelled') return 'Annulé par ' + (b.cancelledBy || 'le manager') + ' · ' + (b.cancelReason || '') + ' · ticket n° ' + b.ticket;
  if (!b.ticket) return 'Envoi à la caisse en cours…';
  const inv = b.doc === 'invoice' ? ' · facture TVA' + (b.invName ? ' au nom de ' + b.invName : '') : '';
  if (methodOf(b) === 'tab') return 'Mis sur l’ardoise de ' + (b.onTab?.name || '') + ' · ticket n° ' + b.ticket;
  if (methodOf(b) === 'momo') return 'Payé par mobile money' + (b.op ? ' · ' + b.op : '') + (b.ref ? ' · réf. ' + b.ref : '') + ' · ticket n° ' + b.ticket + inv;
  if (methodOf(b) === 'card') return 'Payé par carte' + (b.ref ? ' · réf. ' + b.ref : '') + ' · ticket n° ' + b.ticket + inv;
  return 'Reçu ' + money(b.recv || 0) + ' · rendu ' + money(b.change || 0) + ' · ticket n° ' + b.ticket + (b.doc === 'invoice' ? ' · facture TVA' + (b.invName ? ' au nom de ' + b.invName : '') : '');
}

function PayPanel({ b, recv, doc, invName, invNif, open, clientName, onClient, method, payRef, op, onMethod, onRef, onOp, onKey, onNote, onExact, onDoc, onInvName, onInvNif, onPay }: {
  b: Bill; recv: string; doc: 'ticket' | 'invoice'; invName: string; invNif: string; open: boolean; clientName: string; onClient: () => void;
  method: PayMethod; payRef: string; op: string; onMethod: (m: PayMethod) => void; onRef: (v: string) => void; onOp: (v: string) => void;
  onKey: (k: string) => void; onNote: (n: number) => void; onExact: () => void; onDoc: (d: 'ticket' | 'invoice') => void;
  onInvName: (v: string) => void; onInvNif: (v: string) => void; onPay: () => void;
}) {
  if (b.status !== 'pending') {
    const canc = b.status === 'cancelled';
    return (
      <aside className="cash-pay done">
        <span className={cx('cash-done-icon', canc ? 'bad' : 'ok')}><Icon name={canc ? 'block' : 'check'} /></span>
        <b>{canc ? 'Ticket annulé' : 'Encaissée à ' + hm(b.paidAt || Date.now())}</b>
        <span className="muted">{paidInfo(b)}</span>
      </aside>
    );
  }
  const tot = totalOf(b), cash = method === 'cash', got = cash ? parseInt(recv || '0', 10) || 0 : tot;
  const ok = cash ? got >= tot : method === 'card' || !!payRef.trim(), empty = cash && !got;
  return (
    <aside className="cash-pay">
      <div className="cash-methods" role="tablist">
        {([['cash', 'payments', 'Espèces'], ['momo', 'smartphone', 'Mobile money'], ['card', 'credit_card', 'Carte']] as [PayMethod, string, string][]).map(([m, ic, l]) => (
          <button key={m} type="button" role="tab" aria-selected={method === m} className={cx(method === m && 'on')} onClick={() => onMethod(m)}><Icon name={ic} />{l}</button>
        ))}
      </div>
      {!cash && (
        <div className="cash-other">
          <div className="cash-recv">
            <div className="kv"><span className="muted">{method === 'momo' ? 'Montant du transfert' : 'Montant à débiter'}</span></div>
            <div className="cash-recv-val"><span className="tnum">{fmt(tot)}<small>F</small></span></div>
          </div>
          {method === 'momo' && <div className="chips">{MOMO_OPS.map(o => <Chip key={o} size="sm" on={op === o} onClick={() => onOp(o)}>{o}</Chip>)}</div>}
          <TextInput value={payRef} maxLength={60} onChange={e => onRef(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') onPay(); }}
            placeholder={method === 'momo' ? 'Référence de la transaction' : 'N° du reçu carte (facultatif)'} />
          <span className="faint small">{method === 'momo' ? 'Vérifiez sur le téléphone de la caisse que le transfert est bien reçu, puis recopiez sa référence.' : 'Validez le paiement sur le terminal de carte, puis encaissez ici.'}</span>
        </div>
      )}
      {cash && <>
      <div className="cash-recv">
        <div className="kv"><span className="muted">Montant reçu</span><span className="muted tnum">À payer : {money(tot)}</span></div>
        <div className="cash-recv-val">
          <span className="tnum">{got ? fmt(got) : '0'}<small>F</small></span>
          {!empty && <button type="button" className="icon-btn plain" aria-label="Effacer" onClick={() => onKey('clear')}><Icon name="close" /></button>}
        </div>
      </div>
      <div className="cash-quick">
        <button type="button" onClick={onExact}>Montant exact</button>
        {[500, 1000, 2000, 5000, 10000].map(n => <button key={n} type="button" onClick={() => onNote(n)}>+{fmt(n, ' ')}</button>)}
      </div>
      <div className="cash-keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0'].map(k => <button key={k} type="button" onClick={() => onKey(k)}>{k}</button>)}
        <button type="button" aria-label="Effacer un chiffre" onClick={() => onKey('back')}><Icon name="backspace" /></button>
      </div>
      <div className={cx('cash-change', empty ? 'blank' : ok ? 'ok' : 'bad')}>
        <span>{empty || ok ? 'Monnaie à rendre' : 'Reste à payer'}</span>
        <b className="tnum">{empty ? '—' : money(Math.abs(got - tot))}</b>
      </div>
      </>}
      <div className="seg block cash-doc">
        <button type="button" className={cx(doc === 'ticket' && 'on')} onClick={() => onDoc('ticket')}><Icon name="receipt" />Ticket de caisse</button>
        <button type="button" className={cx(doc === 'invoice' && 'on')} onClick={() => onDoc('invoice')}><Icon name="description" />Facture TVA</button>
      </div>
      <button type="button" className={cx('cash-client', clientName && 'on')} onClick={onClient}>
        <Icon name="person" /><span className="grow ellipsis">{clientName ? 'Client : ' + clientName : 'Client (facultatif)'}</span><Icon name="chevron_right" className="faint" />
      </button>
      {doc === 'invoice' && (
        <div className="cash-inv">
          <input className="input sm" value={invName} onChange={e => onInvName(e.target.value)} placeholder="Nom ou raison sociale" />
          <input className="input sm" value={invNif} onChange={e => onInvNif(e.target.value)} placeholder="NIF (facultatif)" />
        </div>
      )}
      <div className="grow" />
      <button type="button" className={cx('cash-go', ok && 'ready')} onClick={onPay} title={open ? undefined : 'Ouvrez la caisse avant d’encaisser'}>
        {ok ? 'Encaisser ' + money(tot) + (method === 'momo' ? ' · mobile money' : method === 'card' ? ' · carte' : '') : cash ? 'Saisissez le montant reçu' : 'Saisissez la référence'}
      </button>
    </aside>
  );
}
