import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Cashier dialogs: receipt, discount, ticket cancellation, till opening and closing.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { api } from '../../lib/api';
import { toast } from '../../lib/toast';
import { fmt, hm, money, plural } from '../../lib/format';
import { billLabel, subTotal } from '../../lib/print';
import { Btn, Chip, ErrorLine, Field, Icon, PasswordInput, Sheet, TextInput, cx } from '../../ui/ui';
import { DENOMS, billOf, totalOf } from './bills';
import { useRefs } from '../../lib/hooks';
export function ReceiptSheet({ b, r, reprint, waiter, onClose }) {
    const title = reprint ? 'Ticket réimprimé' : b.ticket ? 'Encaissé · ticket imprimé' : 'Encaissement en cours…';
    const to = waiter ? 'à ' + waiter : 'au client';
    const hint = reprint ? 'Copie du ticket n° ' + b.ticket
        : b.change ? 'Remettez le ticket et ' + fmt(b.change) + ' F de monnaie ' + to : 'Remettez le ticket ' + to + ' · aucune monnaie à rendre';
    return (_jsx(Sheet, { title: billLabel(b.src), sub: b.ticket ? (b.doc === 'invoice' ? 'Facture' : 'Ticket') + ' n° ' + b.ticket : 'Numéro attribué à l’envoi', onClose: onClose, width: "wide", className: "cash-receipt-sheet", children: _jsxs("div", { className: "cash-receipt", children: [_jsxs("div", { className: "paper", children: [_jsxs("div", { className: "c", children: [_jsx("b", { children: r.name }), r.addr && _jsx("span", { children: r.addr }), r.ids && _jsx("span", { children: r.ids })] }), _jsx("hr", {}), _jsxs("div", { className: "r b", children: [_jsx("span", { children: r.doc }), _jsx("span", { children: r.no })] }), _jsxs("div", { className: "r", children: [_jsx("span", { children: r.date }), _jsx("span", { children: r.table })] }), _jsx("div", { children: r.who }), r.inv && _jsxs(_Fragment, { children: [_jsx("div", { children: r.client }), _jsx("div", { children: r.clientNif })] }), _jsx("hr", {}), r.lines.map((l, i) => _jsxs("div", { children: [_jsxs("div", { className: "r", children: [_jsx("span", { children: l.text }), _jsx("span", { children: l.total })] }), l.detail && _jsx("div", { className: "d", children: l.detail })] }, i)), _jsx("hr", {}), _jsxs("div", { className: "r", children: [_jsx("span", { children: "Sous-total" }), _jsx("span", { children: r.sub })] }), r.disc && _jsxs("div", { className: "r", children: [_jsx("span", { children: r.discLabel }), _jsx("span", { children: r.disc })] }), _jsxs("div", { className: "r b big", children: [_jsx("span", { children: "TOTAL TTC" }), _jsx("span", { children: r.total })] }), _jsxs("div", { className: "r", children: [_jsx("span", { children: "Total HT" }), _jsx("span", { children: r.ht })] }), _jsxs("div", { className: "r", children: [_jsx("span", { children: "TVA 18 %" }), _jsx("span", { children: r.vat })] }), _jsxs("div", { className: "r", children: [_jsx("span", { children: "Esp\u00E8ces re\u00E7ues" }), _jsx("span", { children: r.recv })] }), _jsxs("div", { className: "r", children: [_jsx("span", { children: "Monnaie rendue" }), _jsx("span", { children: r.change })] }), _jsx("hr", {}), _jsx("div", { className: "c", children: r.footer })] }), _jsxs("div", { className: "side", children: [_jsx("span", { className: "cash-done-icon ok", children: _jsx(Icon, { name: b.ticket ? 'print' : 'hourglass_top' }) }), _jsx("b", { children: title }), _jsx("span", { className: "muted", children: hint }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "primary", size: "lg", block: true, onClick: onClose, children: "Termin\u00E9" })] })] }) }));
}
const PCTS = [5, 10, 15, 20, 100];
const REASONS = ['Client fidèle', 'Erreur de service', 'Attente trop longue', 'Geste commercial'];
export function DiscountSheet({ b, onClose, onDone }) {
    const store = getStore(), me = store.me, refs = useRefs();
    const self = me.perms.includes('remise');
    const [user, setUser] = useState(''), [pass, setPass] = useState('');
    const [pct, setPct] = useState(null), [reason, setReason] = useState('');
    const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
    const sub = subTotal(b), cut = pct ? Math.round(sub * pct / 100) : 0;
    const apply = async () => {
        if (busy)
            return;
        const u = user.trim().toLowerCase();
        if (!self && (!u || !pass))
            return setErr('Identifiant et mot de passe du manager requis.');
        if (!pct)
            return setErr('Choisissez le montant de la remise.');
        if (!reason)
            return setErr('Choisissez un motif.');
        let by = me.short;
        if (!self) {
            setBusy(true);
            setErr('');
            const r = await api('POST', '/api/auth/verify', { user: u, password: pass, perm: 'remise' });
            setBusy(false);
            if (r.status !== 200)
                return setErr((r.data && r.data.error) || 'Serveur injoignable, réessayez.');
            if (!r.data || !r.data.ok)
                return setErr('Identifiant ou mot de passe incorrect, ou ce compte ne peut pas accorder de remise.');
            by = r.data.name;
        }
        const label = pct === 100 ? 'offert' : pct + ' %';
        let amount = cut;
        // the amount is taken from the bill as it is when the discount leaves, not as it was on screen
        store.update(d => {
            const o = d.orders[b.id];
            if (!o)
                return;
            amount = Math.round(subTotal(billOf(b.id, o, refs.zoneOfTable)) * pct / 100);
            o.discount = { label, amount, reason, by };
            return { kind: 'discount', tid: b.src, text: 'Remise ' + label + ' · ' + b.src + ' · −' + money(amount) + ' · ' + reason + ' · accordée par ' + by };
        }, { ...(self ? {} : { auth: { user: u, password: pass } }), onDone: () => toast('Remise accordée par ' + by + ' · −' + money(amount)) });
        onDone();
        onClose();
    };
    return (_jsxs(Sheet, { title: self ? 'Remise' : 'Remise · validation du manager', sub: billLabel(b.src) + ' · ' + money(sub), onClose: onClose, foot: _jsx(Btn, { variant: "primary", size: "lg", block: true, onClick: apply, disabled: busy, children: busy ? 'Vérification…' : 'Valider la remise' }), children: [!self && (_jsxs("div", { className: "grid-2", children: [_jsx(Field, { label: "Identifiant du manager", children: _jsx(TextInput, { value: user, onChange: e => { setUser(e.target.value); setErr(''); }, placeholder: "Identifiant", autoComplete: "off", autoCapitalize: "none" }) }), _jsx(Field, { label: "Mot de passe", children: _jsx(PasswordInput, { value: pass, onChange: v => { setPass(v); setErr(''); }, placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022", autoComplete: "off" }) })] })), _jsx(Field, { label: "Remise", children: _jsx("div", { className: "chips", children: PCTS.map(p => _jsx(Chip, { on: pct === p, onClick: () => { setPct(p); setErr(''); }, children: p === 100 ? 'Offert (100 %)' : p + ' %' }, p)) }) }), _jsx(Field, { label: "Motif", children: _jsx("div", { className: "chips", children: REASONS.map(r => _jsx(Chip, { on: reason === r, onClick: () => { setReason(r); setErr(''); }, children: r }, r)) }) }), _jsx("div", { className: cx('cash-preview', !!pct && 'on'), children: pct ? 'Remise : −' + money(cut) + ' · nouveau total ' + money(sub - cut) : 'Choisissez un montant' }), err && _jsx(ErrorLine, { children: err })] }));
}
export function CancelSheet({ b, onClose }) {
    const store = getStore(), me = store.me, mgr = me.access.includes('admin');
    const [user, setUser] = useState(''), [pass, setPass] = useState(''), [reason, setReason] = useState(''), [err, setErr] = useState('');
    const go = () => {
        const why = reason.trim(), u = user.trim().toLowerCase();
        if (!mgr && (!u || !pass))
            return setErr('Identifiant et mot de passe du manager requis.');
        if (!why)
            return setErr('Indiquez le motif de l’annulation.');
        store.update(d => {
            const t = (d.paid || []).find(x => x.id === b.id);
            if (!t || t.status === 'cancelled')
                return;
            t.status = 'cancelled';
            t.cancelReason = why;
            // the bill goes back to pay, under the table's name and the cancelled ticket's number
            const rid = b.src + '-R' + b.ticket, now = Date.now(), ls = t.lines || [], fee = ls.find(l => l.id === 'fee');
            if (!d.orders[rid])
                d.orders[rid] = {
                    w: null, g: b.g || 1, at: now, ready: false, bill: { mode: 'print', at: now, reopened: b.ticket }, discount: t.discount || null, fee: fee ? fee.unit : 0,
                    lines: ls.filter(l => l.id !== 'fee').map((l, i) => ({ uid: rid + '-' + i, id: l.id || '', name: l.name, qty: l.qty, status: 'served', detail: l.detail || '', unit: l.unit, note: '', dest: l.dest || 'cuisine', round: 'r' + now, sentAt: now })),
                };
            return { kind: 'cancel', tid: b.src, text: 'Ticket n° ' + b.ticket + ' annulé · ' + billLabel(b.src) + ' · ' + money(totalOf(b)) + ' · ' + why + ' · addition remise à encaisser' };
        }, { ...(mgr ? {} : { auth: { user: u, password: pass } }), onDone: () => toast('Ticket n° ' + b.ticket + ' annulé') });
        onClose();
    };
    return (_jsxs(Sheet, { title: "Annuler un ticket \u00B7 manager", sub: 'Ticket n° ' + b.ticket + ' · ' + billLabel(b.src) + ' · ' + money(totalOf(b)), onClose: onClose, foot: _jsx(Btn, { variant: "danger", size: "lg", block: true, onClick: go, children: "Confirmer l\u2019annulation" }), children: [!mgr && (_jsxs("div", { className: "grid-2", children: [_jsx(TextInput, { value: user, onChange: e => { setUser(e.target.value); setErr(''); }, placeholder: "Identifiant du manager", autoComplete: "off", autoCapitalize: "none" }), _jsx(PasswordInput, { value: pass, onChange: v => { setPass(v); setErr(''); }, placeholder: "Mot de passe du manager", autoComplete: "off" })] })), _jsx(TextInput, { value: reason, onChange: e => { setReason(e.target.value); setErr(''); }, placeholder: "Motif de l\u2019annulation" }), _jsxs("p", { className: "muted small", children: ["Le ticket reste dans l\u2019historique, marqu\u00E9 annul\u00E9, et sort du montant attendu dans le tiroir. L\u2019addition revient \u00E0 encaisser sous le nom ", b.src, "-R", b.ticket, ". Rendez l\u2019argent au client si besoin."] }), err && _jsx(ErrorLine, { children: err })] }));
}
export function OpenSheet({ onClose, onOpened }) {
    const store = getStore();
    const [float, setFloat] = useState(''), [err, setErr] = useState('');
    const go = () => {
        const n = parseInt(float.replace(/\D/g, ''), 10);
        if (!Number.isFinite(n))
            return setErr('Indiquez le fond de caisse (0 s’il est vide).');
        if (store.state.shift && !store.state.shift.closed)
            return onOpened();
        store.update(d => {
            if (d.shift && !d.shift.closed)
                return;
            d.shift = { closed: false, float: n };
            return { kind: 'shift', text: 'Caisse ouverte · fond de caisse ' + money(n) };
        }, { onDone: () => { void store.refetch(); toast('Caisse ouverte · fond de caisse ' + money(n)); } });
        onOpened();
    };
    return (_jsxs(Sheet, { title: "Ouvrir la caisse", sub: "Comptez le fond de caisse mis dans le tiroir.", onClose: onClose, width: "narrow", foot: _jsx(Btn, { variant: "primary", size: "lg", block: true, onClick: go, children: float !== '' ? 'Ouvrir avec ce fond · ' + money(parseInt(float, 10) || 0) : 'Ouvrir avec ce fond' }), children: [_jsx(TextInput, { className: "cash-float", value: float, inputMode: "numeric", placeholder: "Fond de caisse", autoFocus: true, onChange: e => { setFloat(e.target.value.replace(/[^\d]/g, '')); setErr(''); }, onKeyDown: e => { if (e.key === 'Enter')
                    go(); } }), _jsx("div", { className: "chips", children: [0, 10000, 20000, 50000].map(n => _jsx(Chip, { onClick: () => { setFloat(String(n)); setErr(''); }, children: money(n) }, n)) }), err && _jsx(ErrorLine, { children: err })] }));
}
export function CloseSheet({ shift, expected, pending, onClose, onClosed, onZ }) {
    const store = getStore();
    const [counts, setCounts] = useState(() => DENOMS.map(() => 0));
    const counted = DENOMS.reduce((a, [v], i) => a + v * (counts[i] || 0), 0), gap = counted - expected;
    const setC = (i, n) => setCounts(c => c.map((x, j) => (j === i ? Math.max(0, Math.min(99999, n)) : x)));
    const go = () => {
        const detail = DENOMS.map(([value, kind], i) => ({ value, kind, n: counts[i] || 0 }));
        store.update(d => {
            if (!d.shift || d.shift.closed)
                return;
            d.shift = { ...d.shift, closed: true, counted, countedDetail: detail };
            return { kind: 'shift', text: 'Caisse clôturée · compté ' + money(counted) + ' · attendu ' + money(expected) };
        }, {
            onDone: data => {
                const z = data && data.assigned && data.assigned.shift;
                setTimeout(() => onZ(z || store.state.shift), 30);
            },
        });
        onClosed(counted, expected);
    };
    const pendT = pending.reduce((a, x) => a + totalOf(x), 0);
    return (_jsx(Sheet, { title: "Cl\u00F4ture de caisse", sub: 'Ouverte à ' + hm(shift.openedAt || Date.now()) + (shift.openedBy ? ' par ' + shift.openedBy : '') + ' · comptez le tiroir billet par billet', onClose: onClose, width: "xwide", children: _jsxs("div", { className: "cash-count", children: [_jsx("div", { className: "cash-denoms", children: DENOMS.map(([v, kind], i) => (_jsxs("div", { className: "cash-denom", children: [_jsxs("b", { className: "tnum", children: [fmt(v), " F"] }), _jsx("span", { className: "faint", children: kind }), _jsxs("div", { className: "stepper sm", children: [_jsx("button", { type: "button", "aria-label": "remove", onClick: () => setC(i, (counts[i] || 0) - 1), children: _jsx(Icon, { name: "remove" }) }), _jsx("input", { className: "tnum", value: String(counts[i] || 0), inputMode: "numeric", "aria-label": 'Nombre de ' + (kind === 'Billet' ? 'billets' : 'pièces') + ' de ' + v, onFocus: e => e.target.select(), onChange: e => setC(i, parseInt(e.target.value.replace(/\D/g, '') || '0', 10) || 0) }), _jsx("button", { type: "button", "aria-label": "add", onClick: () => setC(i, (counts[i] || 0) + 1), children: _jsx(Icon, { name: "add" }) })] }), _jsx("span", { className: "tnum sub", children: money(v * (counts[i] || 0)) })] }, i))) }), _jsxs("div", { className: "cash-count-sum", children: [_jsxs("div", { className: "kv", children: [_jsx("span", { children: "Fond de caisse" }), _jsx("span", { className: "tnum", children: money(shift.float) })] }), _jsxs("div", { className: "kv", children: [_jsx("span", { children: "Encaissements esp\u00E8ces" }), _jsx("span", { className: "tnum", children: money(expected - shift.float) })] }), _jsxs("div", { className: "kv b", children: [_jsx("span", { children: "Attendu" }), _jsx("span", { className: "tnum", children: money(expected) })] }), _jsxs("div", { className: "kv b", children: [_jsx("span", { children: "Compt\u00E9" }), _jsx("span", { className: "tnum", children: money(counted) })] }), _jsxs("div", { className: cx('cash-gap', gap === 0 ? 'ok' : 'bad'), children: [_jsxs("div", { className: "kv", children: [_jsx("span", { children: "\u00C9cart" }), _jsx("b", { className: "tnum", children: (gap > 0 ? '+' : gap < 0 ? '−' : '') + money(Math.abs(gap)) })] }), _jsx("span", { children: gap === 0 ? 'La caisse est juste.' : 'L’écart sera signalé au manager avec le rapport.' })] }), pending.length > 0 && (_jsxs("div", { className: "cash-warn", children: [_jsx(Icon, { name: "person_alert" }), plural(pending.length, 'addition est', 'additions sont'), " encore chez les serveurs (", money(pendT), "). Elles restent \u00E0 leur nom."] })), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "primary", size: "lg", block: true, icon: "print", onClick: go, children: "Cl\u00F4turer et imprimer le rapport" })] })] }) }));
}
export function ClosedSheet({ counted, exp, closedAt, onClose, onReopen }) {
    const gap = counted - exp;
    return (_jsx(Sheet, { title: "Caisse cl\u00F4tur\u00E9e", sub: 'Clôturée à ' + hm(closedAt || Date.now()) + ' · rapport imprimé', onClose: onClose, width: "narrow", foot: _jsxs(_Fragment, { children: [_jsx(Btn, { variant: "outline", size: "lg", onClick: onClose, children: "Fermer" }), _jsx(Btn, { variant: "primary", size: "lg", className: "grow", onClick: onReopen, children: "Ouvrir une nouvelle caisse" })] }), children: _jsxs("div", { className: "cash-z", children: [_jsxs("div", { className: "kv", children: [_jsx("span", { children: "Attendu" }), _jsx("b", { className: "tnum", children: money(exp) })] }), _jsxs("div", { className: "kv", children: [_jsx("span", { children: "Compt\u00E9" }), _jsx("b", { className: "tnum", children: money(counted) })] }), _jsxs("div", { className: cx('kv', gap === 0 ? 'ok-ink' : 'bad-ink'), children: [_jsx("span", { children: "\u00C9cart" }), _jsx("b", { className: "tnum", children: (gap > 0 ? '+' : gap < 0 ? '−' : '') + money(Math.abs(gap)) })] })] }) }));
}
