import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// The tablet's dialogs.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ago, fmt, hm, money, plural } from '../../lib/format';
import { billTotal, billedLines, hasVariant, unitFor } from '../../lib/money';
import { NOTES, orderTitle } from '../../lib/refs';
import { Avatar, Btn, Chip, ErrorLine, Field, Icon, Sheet, Stepper, TextInput, cx } from '../../ui/ui';
import { alertDone, askBill, createTakeaway, nextOrderId, openTable, removeLine, requestCancel, setGuests, setLineNote } from './actions';
export function GuestsSheet({ tid, mode, me, onClose, onPicked }) {
    const st = useAppState(), refs = useRefs(), store = getStore();
    const o = st.orders[tid], t = refs.tables.find(x => x.id === tid);
    const cur = mode === 'edit' && o ? o.g : 0;
    const pick = (n) => {
        if (mode === 'edit')
            store.update(setGuests(tid, n));
        else {
            if (st.orders[tid]) {
                toast('Table ' + tid + ' vient d’être prise sur une autre tablette', true);
                onClose();
                return;
            }
            store.update(openTable(tid, me, n));
        }
        onPicked();
    };
    return (_jsx(Sheet, { title: 'Table ' + tid + ' · ' + refs.zoneOfTable(tid), sub: mode === 'edit' ? 'Modifier le nombre de couverts' : (t ? t.seats + ' places · ' : '') + 'combien de personnes ?', onClose: onClose, width: "narrow", children: _jsx("div", { className: "guest-grid", children: Array.from({ length: 12 }, (_, i) => i + 1).map(n => _jsx(Chip, { on: n === cur, onClick: () => pick(n), children: String(n) }, n)) }) }));
}
export function InfoSheet({ tid, onClose }) {
    const st = useAppState(), refs = useRefs(), now = useNow();
    const o = st.orders[tid];
    if (!o)
        return null;
    const w = refs.person(o.w);
    return (_jsxs(Sheet, { title: 'Table ' + tid + ' · ' + refs.zoneOfTable(tid), onClose: onClose, width: "narrow", foot: _jsx(Btn, { variant: "soft", size: "lg", onClick: onClose, children: "Fermer" }), children: [_jsxs("div", { className: "info-waiter", children: [_jsx(Avatar, { ini: w?.ini || '?' }), _jsxs("div", { className: "grow", children: [_jsx("b", { children: w?.name || 'Sans serveur' }), _jsxs("small", { className: "muted", children: [plural(o.g, 'couvert', 'couverts'), " \u00B7 ouverte \u00E0 ", hm(o.at), " \u00B7 ", ago(o.at, now)] })] }), _jsx("b", { className: "tnum", children: money(billTotal(o)) })] }), o.bill && _jsxs("span", { className: "pill bill", style: { alignSelf: 'flex-start' }, children: [_jsx(Icon, { name: "receipt_long", size: 16 }), "Addition demand\u00E9e"] }), _jsx("div", { className: "info-lines", children: o.lines.filter(l => l.status !== 'draft').map(l => _jsxs("div", { className: "kv", children: [_jsxs("span", { children: [l.qty, " \u00D7 ", l.name] }), _jsx("span", { className: "tnum muted", children: fmt(l.qty * l.unit) })] }, l.uid)) }), _jsxs("p", { className: "faint info-rule", children: [_jsx(Icon, { name: "lock", size: 18 }), "Seuls ", w?.short || 'ce serveur', " et le manager peuvent modifier cette table."] })] }));
}
export function NewTakeawaySheet({ me, onClose, onCreated }) {
    const store = getStore();
    const [name, setName] = useState(''), [tel, setTel] = useState(''), [when, setWhen] = useState('Dès que possible'), [err, setErr] = useState('');
    const n = Date.now(), r = (m) => hm(Math.ceil((n + m * 60000) / 300000) * 300000);
    const whens = ['Dès que possible', r(30), r(45), r(60)];
    const create = () => {
        if (!name.trim())
            return setErr('Indiquez le nom du client.');
        const id = nextOrderId(store.state, 'take');
        store.update(createTakeaway(id, me, { name: name.trim(), tel: tel.trim(), when: when === 'Dès que possible' ? 'dès que possible' : 'à ' + when }));
        toast('Commande à emporter ' + id + ' créée');
        onCreated(id);
    };
    return (_jsxs(Sheet, { title: "Nouvelle commande \u00E0 emporter", sub: "Le client paie \u00E0 la caisse au moment du retrait.", onClose: onClose, foot: _jsxs(_Fragment, { children: [_jsx(Btn, { variant: "soft", size: "lg", onClick: onClose, children: "Annuler" }), _jsx(Btn, { variant: "primary", size: "lg", icon: "add_circle", onClick: create, children: "Cr\u00E9er et prendre la commande" })] }), children: [_jsxs("div", { className: "form-2", children: [_jsx(Field, { label: "Nom du client", children: _jsx(TextInput, { value: name, onChange: e => { setName(e.target.value); setErr(''); }, placeholder: "Nom", autoFocus: true }) }), _jsx(Field, { label: "T\u00E9l\u00E9phone (facultatif)", children: _jsx(TextInput, { value: tel, onChange: e => setTel(e.target.value), placeholder: "T\u00E9l\u00E9phone", inputMode: "tel" }) })] }), _jsx(Field, { label: "Retrait", children: _jsx("div", { className: "chips", children: whens.map(w => _jsx(Chip, { on: when === w, onClick: () => setWhen(w), children: w }, w)) }) }), _jsx(ErrorLine, { children: err })] }));
}
export function UnavailSheet({ id, me, onClose, onOpen }) {
    const st = useAppState(), refs = useRefs(), store = getStore();
    const x = (st.inbox || []).find(y => y.id === id);
    if (!x)
        return null;
    const o = st.orders[x.table], bar = x.station === 'bar', short = refs.person(me)?.short || '';
    const done = (open) => { store.update(alertDone(x.id, short, x.table)); if (open)
        onOpen(x.table);
    else
        onClose(); };
    return (_jsxs(Sheet, { title: 'Indisponible · ' + orderTitle(x.table, o), sub: 'Signalé par ' + (x.by || '') + (bar ? ' au bar' : ' en cuisine') + ' à ' + hm(x.at), onClose: onClose, foot: _jsxs(_Fragment, { children: [_jsx(Btn, { variant: "soft", size: "lg", onClick: () => done(false), children: "Client pr\u00E9venu" }), o && o.w === me && _jsx(Btn, { variant: "primary", size: "lg", icon: "restaurant_menu", onClick: () => done(true), children: "Proposer autre chose" })] }), children: [_jsx("div", { className: "unav-lines", children: x.lines.map((l, i) => _jsxs("div", { className: "unav-line", children: [_jsx(Icon, { name: "block", size: 20 }), _jsxs("div", { children: [_jsxs("b", { children: [l.qty, " \u00D7 ", l.name] }), l.detail && _jsx("small", { className: "muted", children: l.detail })] })] }, i)) }), _jsxs("p", { className: "muted", children: ["L\u2019article est retir\u00E9 de l\u2019addition et de la carte jusqu\u2019\u00E0 ce que ", bar ? 'le bar' : 'la cuisine', " le remette en vente. Pr\u00E9venez le client et proposez-lui autre chose."] })] }));
}
export function OptionsSheet({ item: it, onClose, onAdd }) {
    const refs = useRefs();
    const dest = refs.destOf(it.cat);
    const [sel, setSel] = useState({});
    const [notes, setNotes] = useState([]);
    const [text, setText] = useState('');
    const [qty, setQty] = useState(1);
    const pick = (gi, ci) => {
        const g = it.groups[gi], cur = sel[gi] || [];
        setSel({ ...sel, [gi]: g.multi ? (cur.includes(ci) ? cur.filter(x => x !== ci) : cur.concat(ci)) : (cur.includes(ci) && !g.req ? [] : [ci]) });
    };
    const missing = it.groups.filter((g, gi) => g.req && !(sel[gi] || []).length).map(g => g.label.toLowerCase());
    const r = unitFor(it, sel);
    const add = () => {
        if (missing.length)
            return;
        onAdd(qty, r.detail, r.unit, notes.concat(text.trim() ? [text.trim()] : []).join(', '));
    };
    return (_jsxs(Sheet, { title: it.name, sub: _jsxs("span", { className: "opt-sub", children: [_jsx("span", { className: "tnum", children: (hasVariant(it) ? 'dès ' : '') + money(it.price) }), _jsxs("span", { className: cx('pill', dest === 'cuisine' ? 'cui' : 'bar'), children: [_jsx(Icon, { name: dest === 'cuisine' ? 'skillet' : 'local_bar', size: 16 }), dest === 'cuisine' ? 'Part en cuisine' : 'Part au bar'] })] }), onClose: onClose, width: "wide", headExtra: it.photo ? _jsx("span", { className: "opt-photo", style: { backgroundImage: `url("${it.photo}")` } }) : undefined, foot: _jsxs(_Fragment, { children: [_jsx(Stepper, { value: qty, onMinus: () => setQty(Math.max(1, qty - 1)), onPlus: () => setQty(qty + 1), label: "Quantit\u00E9" }), _jsx(Btn, { variant: missing.length ? 'soft' : 'primary', size: "xl", onClick: add, disabled: missing.length > 0, children: missing.length ? 'Choisir : ' + missing.join(', ') : 'Ajouter · ' + money(r.unit * qty) })] }), children: [it.groups.map((g, gi) => {
                const picked = sel[gi] || [];
                return (_jsxs("div", { className: "opt-group", children: [_jsxs("div", { className: "opt-head", children: [_jsx("b", { children: g.label }), _jsx("span", { className: cx(g.req && !picked.length ? 'req' : 'faint'), children: g.multi ? 'Plusieurs choix possibles' : g.req ? 'Obligatoire' : 'Facultatif' })] }), _jsx("div", { className: "chips", children: g.choices.map((c, ci) => _jsx(Chip, { on: picked.includes(ci), onClick: () => pick(gi, ci), sub: g.variant ? money(c[1]) : c[1] ? '+' + fmt(c[1]) : '', children: c[0] }, ci)) })] }, gi));
            }), _jsxs("div", { className: "opt-group", children: [_jsxs("div", { className: "opt-head", children: [_jsx("b", { children: "Note" }), _jsx("span", { className: "faint", children: "Facultatif" })] }), _jsx("div", { className: "chips", children: NOTES[dest].map(n => _jsx(Chip, { size: "sm", on: notes.includes(n), onClick: () => setNotes(notes.includes(n) ? notes.filter(x => x !== n) : notes.concat(n)), children: n }, n)) }), _jsx(TextInput, { size: "sm", value: text, onChange: e => setText(e.target.value), placeholder: "Autre pr\u00E9cision pour la cuisine ou le bar" })] })] }));
}
export function LineSheet({ tid, uid, onClose }) {
    const st = useAppState(), store = getStore();
    const l = st.orders[tid]?.lines.find(x => x.uid === uid);
    const [text, setText] = useState(l?.note || '');
    if (!l || l.status !== 'draft')
        return null;
    const parts = text.split(',').map(x => x.trim()).filter(Boolean);
    const toggle = (n) => { const i = parts.indexOf(n); const p = parts.slice(); if (i >= 0)
        p.splice(i, 1);
    else
        p.push(n); setText(p.join(', ')); };
    return (_jsxs(Sheet, { title: l.name, sub: l.detail || undefined, onClose: onClose, foot: _jsxs(_Fragment, { children: [_jsx(Btn, { variant: "danger-outline", size: "lg", icon: "delete", onClick: () => { store.update(removeLine(tid, uid)); onClose(); }, children: "Retirer" }), _jsx(Btn, { variant: "primary", size: "lg", onClick: () => { store.update(setLineNote(tid, uid, text.trim())); onClose(); }, children: "Enregistrer" })] }), children: [_jsxs("div", { className: "kv", children: [_jsx("span", { className: "muted", children: "Quantit\u00E9" }), _jsx(Stepper, { value: l.qty, min: 0, onMinus: () => store.update(st2 => { const x = st2.orders[tid]?.lines.find(y => y.uid === uid); if (x && x.status === 'draft') {
                            x.qty -= 1;
                            if (x.qty <= 0)
                                st2.orders[tid].lines = st2.orders[tid].lines.filter(y => y.uid !== uid);
                        } }), onPlus: () => store.update(st2 => { const x = st2.orders[tid]?.lines.find(y => y.uid === uid); if (x && x.status === 'draft')
                            x.qty += 1; }), label: "Quantit\u00E9" })] }), _jsxs(Field, { label: "Note", children: [_jsx("div", { className: "chips", children: NOTES[l.dest].map(n => _jsx(Chip, { size: "sm", on: parts.includes(n), onClick: () => toggle(n), children: n }, n)) }), _jsx(TextInput, { size: "sm", value: text, onChange: e => setText(e.target.value), placeholder: "Pr\u00E9cision pour la cuisine ou le bar" })] })] }));
}
const REASONS = ['Erreur de saisie', 'Le client a changé d’avis', 'Article indisponible', 'Attente trop longue'];
export function CancelSheet({ tid, uid, onClose }) {
    const st = useAppState(), store = getStore();
    const [reason, setReason] = useState('');
    const l = st.orders[tid]?.lines.find(x => x.uid === uid);
    if (!l)
        return null;
    const pending = l.status === 'cancelReq', open = !pending && l.status !== 'cancelled';
    const send = () => { if (!reason)
        return; store.update(requestCancel(tid, uid, reason)); toast('Demande d’annulation envoyée au manager'); onClose(); };
    return (_jsxs(Sheet, { title: l.qty + ' × ' + l.name, sub: l.detail || undefined, onClose: onClose, width: "narrow", foot: open ? _jsx(Btn, { variant: "danger", size: "lg", icon: "admin_panel_settings", disabled: !reason, onClick: send, children: "Demander au manager" }) : _jsx(Btn, { variant: "soft", size: "lg", onClick: onClose, children: "Fermer" }), children: [_jsxs("p", { className: "muted", children: [_jsx(Icon, { name: "lock", size: 18, style: { verticalAlign: '-4px', marginRight: 6 } }), "Cet article est d\u00E9j\u00E0 parti en cuisine ou au bar. Seul le manager peut l\u2019annuler."] }), pending && _jsxs("div", { className: "note-box warn", children: [_jsx(Icon, { name: "hourglass_top", size: 19 }), "Annulation demand\u00E9e \u00B7 ", l.reason, " \u00B7 en attente du manager."] }), l.status === 'cancelled' && _jsxs("div", { className: "note-box bad", children: [_jsx(Icon, { name: "block", size: 19 }), "Article annul\u00E9", l.reason ? ' · ' + l.reason : '', "."] }), open && _jsx(Field, { label: "Motif", children: _jsx("div", { className: "chips", children: REASONS.map(r => _jsx(Chip, { on: reason === r, onClick: () => setReason(r), children: r }, r)) }) })] }));
}
export function BillSheet({ tid, onClose, onPrinted, onShow }) {
    const st = useAppState(), store = getStore();
    const o = st.orders[tid];
    if (!o)
        return null;
    const title = orderTitle(tid, o);
    const nD = o.lines.filter(l => l.status === 'draft').reduce((a, l) => a + l.qty, 0);
    const pend = o.lines.filter(l => l.status === 'sent' || l.status === 'prep').length;
    const n = billedLines(o).reduce((a, l) => a + l.qty, 0);
    const print = () => { if (nD)
        return; store.update(askBill(tid, 'print')); toast('Addition · ' + title + ' imprimée à la caisse'); onPrinted(); };
    return (_jsxs(Sheet, { title: 'Addition · ' + title, onClose: onClose, children: [_jsxs("div", { className: "bill-sum", children: [_jsxs("span", { className: "muted", children: [plural(n, 'article', 'articles'), " \u00B7 ", plural(o.g, 'couvert', 'couverts')] }), _jsx("span", { className: "bill-total tnum", children: money(billTotal(o)) })] }), nD > 0 && _jsxs("div", { className: "note-box bad", children: [_jsx(Icon, { name: "error", size: 19 }), nD > 1 ? nD + ' articles ne sont pas encore envoyés.' : '1 article n’est pas encore envoyé.', " Envoyez-les ou retirez-les avant de demander l\u2019addition."] }), !nD && pend > 0 && _jsxs("div", { className: "note-box warn", children: [_jsx(Icon, { name: "schedule", size: 19 }), pend > 1 ? pend + ' articles sont' : '1 article est', " encore en pr\u00E9paration. Ils figurent d\u00E9j\u00E0 sur l\u2019addition."] }), _jsxs("div", { className: cx('bill-choices', nD > 0 && 'blocked'), children: [_jsxs("button", { type: "button", className: "bill-choice", onClick: print, disabled: nD > 0, children: [_jsx(Icon, { name: "print", size: 30 }), _jsx("b", { children: "Imprimer \u00E0 la caisse" }), _jsx("small", { className: "muted", children: "Le ticket sort \u00E0 l\u2019imprimante de la caisse." })] }), _jsxs("button", { type: "button", className: "bill-choice", onClick: () => { if (!nD)
                            onShow(); }, disabled: nD > 0, children: [_jsx(Icon, { name: "tablet", size: 30 }), _jsx("b", { children: "Afficher sur la tablette" }), _jsx("small", { className: "muted", children: "Montrez l\u2019addition au client \u00E0 table." })] })] }), _jsx("p", { className: "faint", children: "Paiement en esp\u00E8ces. L\u2019addition reste \u00E0 votre nom jusqu\u2019\u00E0 l\u2019encaissement en caisse." })] }));
}
