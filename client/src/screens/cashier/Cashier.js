import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Cashier: bills waiting by waiter, cash payment with change, ticket or VAT invoice, discounts and
// cancellations signed by the manager, till opening and closing with a count by note and coin.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getStore, logout } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ago, fmt, hm, money, plural } from '../../lib/format';
import { vatOf } from '../../lib/money';
import { billLabel, printReceipt, printZ, receipt, subTotal } from '../../lib/print';
import { allBills, billOf, totalOf } from './bills';
import { Avatar, Btn, Clock, Empty, Icon, Seg, cx } from '../../ui/ui';
import { CancelSheet, CloseSheet, ClosedSheet, DiscountSheet, OpenSheet, ReceiptSheet } from './Sheets';
import './cashier.css';
const MODE = { print: 'imprimée', tablet: 'montrée sur tablette', counter: 'au comptoir' };
export default function Cashier() {
    const st = useAppState();
    const refs = useRefs();
    const now = useNow(15000);
    const store = getStore();
    const me = store.me;
    const [sel, setSel] = useState(null);
    const [tab, setTab] = useState('pending');
    const [recv, setRecv] = useState('');
    const [doc, setDoc] = useState('ticket');
    const [invName, setInvName] = useState('');
    const [invNif, setInvNif] = useState('');
    const [sheet, setSheet] = useState(null);
    const bills = useMemo(() => allBills(st, refs.zoneOfTable), [st, refs]);
    const pend = bills.filter(b => b.status === 'pending');
    const paid = bills.filter(b => b.status !== 'pending').sort((a, b) => (b.paidAt || 0) - (a.paidAt || 0));
    const cur = bills.find(b => b.id === sel) || null;
    const shift = st.shift, open = !!(shift && !shift.closed);
    const cashIn = paid.filter(b => b.status === 'paid').reduce((a, b) => a + totalOf(b), 0);
    const expected = (open ? shift.float : 0) + cashIn;
    const withWaiters = pend.filter(b => b.w).reduce((a, b) => a + totalOf(b), 0);
    const settings = st.settings || {};
    const person = refs.person;
    const select = (id) => { setSel(id); setRecv(''); setDoc('ticket'); setInvName(''); setInvNif(''); };
    const receiptOf = useCallback((b) => receipt({ ...b, total: totalOf(b) }, settings, person(b.w)?.short || '', me.short), [settings, person, me.short]);
    const printBill = (id, copy = false) => {
        const b = allBills(store.state, refs.zoneOfTable).find(x => x.id === id);
        if (b && b.status !== 'pending')
            printReceipt(receiptOf(b), copy);
    };
    // ---- keypad ----
    const key = (k) => setRecv(r => (k === 'back' ? r.slice(0, -1) : k === 'clear' ? '' : r.length < 8 ? (r + k).replace(/^0+/, '') : r));
    const addNote = (n) => setRecv(r => String((parseInt(r || '0', 10) || 0) + n));
    const pay = () => {
        const b = cur;
        if (!b || b.status !== 'pending')
            return;
        const tot = totalOf(b), got = parseInt(recv || '0', 10) || 0;
        if (!open)
            return toast('Ouvrez la caisse avant d’encaisser', true);
        if (got < tot)
            return toast('Montant reçu insuffisant', true);
        if (doc === 'invoice' && !invName.trim())
            return toast('Indiquez le nom du client pour la facture', true);
        const pid = b.id + '-' + Date.now().toString(36), p = person(b.w);
        store.update(d => {
            const o = d.orders[b.id];
            if (!o || !o.bill)
                return;
            // billed from the order as it is when the payment leaves, not as it was on screen
            const nb = billOf(b.id, o, refs.zoneOfTable), t = totalOf(nb);
            delete d.orders[b.id];
            d.paid = (d.paid || []).concat([{
                    id: pid, src: b.src, zone: b.zone, w: b.w || null, g: b.g, at: b.at, mode: b.mode, lines: nb.lines, discount: nb.discount, status: 'paid',
                    paidAt: Date.now(), recv: got, total: t, change: got - t, doc, invName: doc === 'invoice' ? invName.trim() : '', invNif: doc === 'invoice' ? invNif.trim() : '',
                }]);
            return { kind: 'pay', tid: b.src, text: 'Encaissé · ' + billLabel(b.src) + ' · ' + money(t) + (p ? ' · apporté par ' + p.short : '') };
        }, {
            onDone: () => setTimeout(() => printBill(pid), 30),
            onError: () => { setSheet(s => (s && s.k === 'receipt' && s.id === pid ? null : s)); setSel(b.id); },
        });
        setSel(pid);
        setRecv('');
        setSheet({ k: 'receipt', id: pid });
    };
    // a physical keyboard works too: digits, backspace, Enter to cash in
    useEffect(() => {
        if (!cur || cur.status !== 'pending' || sheet)
            return;
        const h = (e) => {
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) || e.ctrlKey || e.metaKey || e.altKey)
                return;
            if (/^\d$/.test(e.key)) {
                key(e.key);
                e.preventDefault();
            }
            else if (e.key === 'Backspace') {
                key('back');
                e.preventDefault();
            }
            else if (e.key === 'Delete') {
                key('clear');
                e.preventDefault();
            }
            else if (e.key === 'Enter') {
                pay();
                e.preventDefault();
            }
        };
        window.addEventListener('keydown', h);
        return () => window.removeEventListener('keydown', h);
    });
    // a bill that was paid or cancelled elsewhere: keep the selection on what exists
    useEffect(() => { if (sel && !cur && !(sheet && sheet.k === 'receipt'))
        setSel(null); }, [sel, cur, sheet]);
    const groups = useMemo(() => {
        const ws = [];
        for (const b of pend) {
            const k = b.w || '';
            if (!ws.includes(k))
                ws.push(k);
        }
        return ws.map(w => {
            const bs = pend.filter(b => (b.w || '') === w), p = w ? person(w) : null, t = bs.reduce((a, b) => a + totalOf(b), 0);
            return { w, name: p ? p.name : w || 'Comptoir', ini: p ? p.ini : w ? w.slice(0, 2).toUpperCase() : 'C', sub: w ? plural(bs.length, 'addition', 'additions') + ' · ' + money(t) + ' à remettre' : 'Payé directement à la caisse', bills: bs };
        });
    }, [pend, person]);
    const shiftLine = open ? 'Ouverte à ' + hm(shift.openedAt || now) + ' · fond de caisse ' + fmt(shift.float) + ' F'
        : 'Caisse fermée' + (shift && shift.closed && shift.closedAt ? ' · clôturée à ' + hm(shift.closedAt) : '');
    return (_jsxs("div", { className: cx('cash', cur && 'has-cur'), children: [_jsxs("header", { className: "cash-head", children: [_jsx("span", { className: "cash-mark", children: _jsx(Icon, { name: "point_of_sale" }) }), _jsxs("div", { className: "cash-title", children: [_jsx("h1", { children: "Caisse" }), _jsx("span", { className: cx(!open && 'closed'), children: shiftLine })] }), _jsxs("div", { className: "cash-kpis", children: [_jsxs("span", { children: [_jsx("small", { children: "Encaiss\u00E9 (esp\u00E8ces)" }), _jsx("b", { className: "tnum", children: money(cashIn) })] }), _jsxs("span", { children: [_jsx("small", { children: "Attendu dans le tiroir" }), _jsx("b", { className: "tnum", children: money(expected) })] }), _jsxs("span", { children: [_jsx("small", { children: "Chez les serveurs" }), _jsx("b", { className: "tnum bill-ink", children: money(withWaiters) })] })] }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: open ? 'outline' : 'primary', size: "md", icon: open ? 'lock_clock' : 'lock_open', className: "cash-shift-btn", onClick: () => setSheet(open ? { k: 'close' } : { k: 'open' }), children: _jsx("span", { className: "lbl", children: open ? 'Clôturer la caisse' : 'Ouvrir la caisse' }) }), _jsxs("div", { className: "cash-me", children: [_jsx(Avatar, { ini: me.ini }), _jsxs("span", { className: "cash-me-text", children: [_jsx("b", { children: me.name }), _jsx("span", { className: "faint", children: me.role || 'Caisse' })] }), _jsx("button", { type: "button", className: "icon-btn", title: "Se d\u00E9connecter", "aria-label": "Se d\u00E9connecter", onClick: () => void logout(), children: _jsx(Icon, { name: "logout" }) })] }), _jsx(Clock, { now: now, className: "cash-clock" })] }), _jsxs("div", { className: "cash-body", children: [_jsxs("aside", { className: "cash-list", children: [_jsx("div", { className: "cash-tabs", children: _jsx(Seg, { block: true, value: tab, onChange: setTab, options: [['pending', 'À encaisser · ' + pend.length], ['paid', 'Encaissées · ' + paid.length]] }) }), _jsxs("div", { className: "cash-list-body scroll", children: [tab === 'pending' && (pend.length ? groups.map(g => (_jsxs("div", { className: "cash-group", children: [_jsxs("div", { className: "cash-group-head", children: [_jsx(Avatar, { ini: g.ini, size: "sm" }), _jsxs("span", { className: "grow", children: [_jsx("b", { className: "ellipsis", children: g.name }), _jsx("span", { className: "muted", children: g.sub })] })] }), g.bills.map(b => (_jsxs("button", { type: "button", className: cx('cash-row', b.id === sel && 'on'), onClick: () => select(b.id), children: [_jsx("span", { className: "lab", children: b.src }), _jsxs("span", { className: "grow", children: [_jsx("b", { className: "ellipsis", children: b.src.indexOf('A-') === 0 || b.src.indexOf('L-') === 0 ? b.zone : 'Table ' + b.src + (b.zone ? ' · ' + b.zone : '') }), _jsxs("span", { className: cx('muted ellipsis', b.outdated > 0 && 'warn-ink'), children: ["Il y a ", ago(b.at, now), " \u00B7 ", MODE[b.mode] || '', b.outdated ? ' · modifiée, à réimprimer' : ''] })] }), _jsx("span", { className: "amt tnum", children: money(totalOf(b)) })] }, b.id)))] }, g.w))) : _jsx(Empty, { icon: "receipt_long", children: "Aucune addition en attente." })), tab === 'paid' && (paid.length ? paid.map(b => {
                                        const p = person(b.w), canc = b.status === 'cancelled';
                                        return (_jsxs("button", { type: "button", className: cx('cash-row paid', b.id === sel && 'on', canc && 'cancelled'), onClick: () => select(b.id), children: [_jsx("span", { className: "time tnum", children: b.paidAt ? hm(b.paidAt) : '—' }), _jsxs("span", { className: "grow", children: [_jsxs("b", { className: "ellipsis", children: [billLabel(b.src), " \u00B7 ", p ? p.short : 'Comptoir'] }), _jsxs("span", { className: "muted ellipsis", children: [b.ticket ? 'Ticket n° ' + b.ticket : 'Ticket en cours d’envoi', canc ? ' · annulé' : b.doc === 'invoice' ? ' · facture TVA' : ''] })] }), _jsx(Icon, { name: canc ? 'block' : b.doc === 'invoice' ? 'description' : 'receipt', className: "faint" }), _jsx("span", { className: "amt tnum", children: money(totalOf(b)) })] }, b.id));
                                    }) : _jsx(Empty, { icon: "receipt", children: "Aucun ticket encaiss\u00E9 sur cette caisse." }))] })] }), cur ? (_jsxs(_Fragment, { children: [_jsx(BillPanel, { b: cur, onBack: () => select(null), onDiscount: () => setSheet({ k: 'discount' }), onReprint: () => { setSheet({ k: 'receipt', id: cur.id, reprint: true }); printBill(cur.id, true); }, onCancel: () => setSheet({ k: 'cancel', id: cur.id }) }), _jsx(PayPanel, { b: cur, recv: recv, doc: doc, invName: invName, invNif: invNif, open: open, onKey: key, onNote: addNote, onExact: () => setRecv(String(totalOf(cur))), onDoc: setDoc, onInvName: setInvName, onInvNif: setInvNif, onPay: pay })] })) : (_jsxs("section", { className: "cash-none", children: [_jsxs("div", { children: [_jsx(Icon, { name: "touch_app" }), pend.length ? 'Choisissez une addition à gauche.' : open ? 'Les additions demandées par les serveurs arrivent ici.' : 'Ouvrez la caisse pour commencer le service.'] }), !open && _jsx(Btn, { variant: "primary", size: "lg", icon: "lock_open", onClick: () => setSheet({ k: 'open' }), children: "Ouvrir la caisse" })] }))] }), sheet?.k === 'receipt' && (() => {
                const b = bills.find(x => x.id === sheet.id);
                return b ? _jsx(ReceiptSheet, { b: b, r: receiptOf(b), reprint: !!sheet.reprint, waiter: person(b.w)?.short || '', onClose: () => setSheet(null) }) : null;
            })(), sheet?.k === 'discount' && cur && cur.status === 'pending' && _jsx(DiscountSheet, { b: cur, onClose: () => setSheet(null), onDone: () => setRecv('') }), sheet?.k === 'cancel' && (() => {
                const b = bills.find(x => x.id === sheet.id);
                return b && b.status === 'paid' ? _jsx(CancelSheet, { b: b, onClose: () => setSheet(null) }) : null;
            })(), sheet?.k === 'open' && _jsx(OpenSheet, { onClose: () => setSheet(null), onOpened: () => { setSheet(null); select(null); setTab('pending'); } }), sheet?.k === 'close' && open && (_jsx(CloseSheet, { shift: shift, expected: expected, pending: pend.filter(b => b.w), onClose: () => setSheet(null), onClosed: (counted, exp) => setSheet({ k: 'closed', counted, exp }), onZ: z => printZ(z, settings, paid.filter(b => b.status === 'paid').length, paid.filter(b => b.status === 'cancelled').length) })), sheet?.k === 'closed' && _jsx(ClosedSheet, { counted: sheet.counted, exp: sheet.exp, closedAt: shift?.closedAt, onClose: () => setSheet(null), onReopen: () => setSheet({ k: 'open' }) })] }));
}
function BillPanel({ b, onBack, onDiscount, onReprint, onCancel }) {
    const refs = useRefs();
    const tot = totalOf(b), p = refs.person(b.w), take = b.src.indexOf('A-') === 0 || b.src.indexOf('L-') === 0;
    const pend = b.status === 'pending', canc = b.status === 'cancelled';
    const meta = [take ? b.zone.replace(/^(À emporter|Livraison) · /, 'Client : ') : b.zone, plural(b.g, 'couvert', 'couverts'), p ? 'Serveur : ' + p.short : 'Comptoir', 'demandée à ' + hm(b.at)].filter(Boolean).join(' · ');
    return (_jsxs("section", { className: "cash-bill", children: [_jsxs("button", { type: "button", className: "cash-back", onClick: onBack, children: [_jsx(Icon, { name: "arrow_back" }), "Additions"] }), _jsxs("div", { className: "cash-paper", children: [_jsxs("div", { className: "cash-bill-head", children: [_jsxs("div", { className: "grow", children: [_jsx("h2", { children: billLabel(b.src) }), _jsx("span", { className: "muted", children: meta })] }), _jsx("span", { className: cx('pill', pend ? (b.outdated ? 'warn' : 'bill') : canc ? 'bad' : 'ok'), children: pend ? (b.outdated ? 'Modifiée · à réimprimer' : 'À encaisser') : canc ? 'Ticket annulé' : 'Encaissée à ' + hm(b.paidAt || Date.now()) })] }), _jsxs("div", { className: "cash-lines", children: [_jsxs("div", { className: "cash-line th", children: [_jsx("span", { children: "Qt\u00E9" }), _jsx("span", { children: "Article" }), _jsx("span", { children: "P.U." }), _jsx("span", { children: "Total" })] }), b.lines.map((l, i) => (_jsxs("div", { className: "cash-line", children: [_jsx("span", { className: "tnum q", children: l.qty }), _jsxs("span", { className: "nm", children: [_jsx("b", { children: l.name }), l.detail && _jsx("small", { children: l.detail })] }), _jsx("span", { className: "tnum muted", children: fmt(l.unit) }), _jsx("span", { className: "tnum", children: fmt(l.qty * l.unit) })] }, i)))] }), _jsxs("div", { className: "cash-sums", children: [_jsxs("div", { className: "kv", children: [_jsx("span", { children: "Sous-total" }), _jsx("span", { className: "tnum", children: money(subTotal(b)) })] }), b.discount && _jsxs("div", { className: "kv disc", children: [_jsxs("span", { children: ["Remise ", b.discount.label, " \u00B7 ", b.discount.reason, " \u00B7 accord\u00E9e par ", b.discount.by] }), _jsxs("span", { className: "tnum", children: ["\u2212", money(b.discount.amount)] })] }), _jsxs("div", { className: "kv total", children: [_jsx("span", { children: "Total" }), _jsx("span", { className: "tnum", children: money(tot) })] }), _jsxs("span", { className: "faint", children: ["dont TVA 18 % : ", money(vatOf(tot))] })] })] }), _jsxs("div", { className: "cash-bill-actions", children: [pend && !b.discount && _jsx(Btn, { variant: "outline", size: "md", icon: "sell", onClick: onDiscount, children: "Remise \u00B7 manager" }), !pend && _jsx(Btn, { variant: "outline", size: "md", icon: "print", onClick: onReprint, disabled: !b.ticket, children: "R\u00E9imprimer" }), !pend && !canc && !!b.ticket && _jsx(Btn, { variant: "danger-outline", size: "md", icon: "block", onClick: onCancel, children: "Annuler le ticket \u00B7 manager" })] })] }));
}
function paidInfo(b) {
    if (b.status === 'cancelled')
        return 'Annulé par ' + (b.cancelledBy || 'le manager') + ' · ' + (b.cancelReason || '') + ' · ticket n° ' + b.ticket;
    if (!b.ticket)
        return 'Envoi à la caisse en cours…';
    return 'Reçu ' + money(b.recv || 0) + ' · rendu ' + money(b.change || 0) + ' · ticket n° ' + b.ticket + (b.doc === 'invoice' ? ' · facture TVA' + (b.invName ? ' au nom de ' + b.invName : '') : '');
}
function PayPanel({ b, recv, doc, invName, invNif, open, onKey, onNote, onExact, onDoc, onInvName, onInvNif, onPay }) {
    if (b.status !== 'pending') {
        const canc = b.status === 'cancelled';
        return (_jsxs("aside", { className: "cash-pay done", children: [_jsx("span", { className: cx('cash-done-icon', canc ? 'bad' : 'ok'), children: _jsx(Icon, { name: canc ? 'block' : 'check' }) }), _jsx("b", { children: canc ? 'Ticket annulé' : 'Encaissée à ' + hm(b.paidAt || Date.now()) }), _jsx("span", { className: "muted", children: paidInfo(b) })] }));
    }
    const tot = totalOf(b), got = parseInt(recv || '0', 10) || 0, ok = got >= tot, empty = !got;
    return (_jsxs("aside", { className: "cash-pay", children: [_jsxs("div", { className: "cash-methods", children: [_jsxs("span", { className: "on", children: [_jsx(Icon, { name: "payments" }), "Esp\u00E8ces"] }), _jsxs("span", { children: ["Mobile money", _jsx("small", { children: "bient\u00F4t" })] }), _jsxs("span", { children: ["Carte", _jsx("small", { children: "bient\u00F4t" })] })] }), _jsxs("div", { className: "cash-recv", children: [_jsxs("div", { className: "kv", children: [_jsx("span", { className: "muted", children: "Montant re\u00E7u" }), _jsxs("span", { className: "muted tnum", children: ["\u00C0 payer : ", money(tot)] })] }), _jsxs("div", { className: "cash-recv-val", children: [_jsxs("span", { className: "tnum", children: [got ? fmt(got) : '0', _jsx("small", { children: "F" })] }), !empty && _jsx("button", { type: "button", className: "icon-btn plain", "aria-label": "Effacer", onClick: () => onKey('clear'), children: _jsx(Icon, { name: "close" }) })] })] }), _jsxs("div", { className: "cash-quick", children: [_jsx("button", { type: "button", onClick: onExact, children: "Montant exact" }), [500, 1000, 2000, 5000, 10000].map(n => _jsxs("button", { type: "button", onClick: () => onNote(n), children: ["+", fmt(n, ' ')] }, n))] }), _jsxs("div", { className: "cash-keys", children: [['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0'].map(k => _jsx("button", { type: "button", onClick: () => onKey(k), children: k }, k)), _jsx("button", { type: "button", "aria-label": "Effacer un chiffre", onClick: () => onKey('back'), children: _jsx(Icon, { name: "backspace" }) })] }), _jsxs("div", { className: cx('cash-change', empty ? 'empty' : ok ? 'ok' : 'bad'), children: [_jsx("span", { children: empty || ok ? 'Monnaie à rendre' : 'Reste à payer' }), _jsx("b", { className: "tnum", children: empty ? '—' : money(Math.abs(got - tot)) })] }), _jsxs("div", { className: "seg block cash-doc", children: [_jsxs("button", { type: "button", className: cx(doc === 'ticket' && 'on'), onClick: () => onDoc('ticket'), children: [_jsx(Icon, { name: "receipt" }), "Ticket de caisse"] }), _jsxs("button", { type: "button", className: cx(doc === 'invoice' && 'on'), onClick: () => onDoc('invoice'), children: [_jsx(Icon, { name: "description" }), "Facture TVA"] })] }), doc === 'invoice' && (_jsxs("div", { className: "cash-inv", children: [_jsx("input", { className: "input sm", value: invName, onChange: e => onInvName(e.target.value), placeholder: "Nom ou raison sociale" }), _jsx("input", { className: "input sm", value: invNif, onChange: e => onInvNif(e.target.value), placeholder: "NIF (facultatif)" })] })), _jsx("div", { className: "grow" }), _jsx("button", { type: "button", className: cx('cash-go', ok && 'ready'), onClick: onPay, title: open ? undefined : 'Ouvrez la caisse avant d’encaisser', children: ok ? 'Encaisser ' + money(tot) : 'Saisissez le montant reçu' })] }));
}
