import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// The waiter's profile: today's tables and sales, and their password.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { api } from '../../lib/api';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { dateFr, fmt, hm, money, plural } from '../../lib/format';
import { Avatar, Btn, ErrorLine, Field, Icon, PasswordInput, cx } from '../../ui/ui';
import { lock } from './Tablet';
const SL = { sent: 'Envoyé', prep: 'En préparation', ready: 'Prêt', served: 'Servi', cancelReq: 'Annulation demandée' };
export function Profile({ me, since, go }) {
    const st = useAppState(), refs = useRefs(), now = useNow(30000);
    const [tab, setTab] = useState('today');
    const [open, setOpen] = useState(null);
    const p = refs.person(me) || getStore().me;
    const live = Object.keys(st.orders).filter(k => st.orders[k].w === me).map(k => {
        const o = st.orders[k];
        return { key: 'live-' + k, table: k, zone: refs.zoneOfTable(k), g: o.g, at: o.at, live: true, bill: !!o.bill, lines: o.lines.filter(l => l.status !== 'draft') };
    });
    const closed = (st.paid || []).filter(b => b.w === me && b.status === 'paid').map(b => ({
        key: 'p-' + b.id, table: b.src, zone: b.zone || '', g: b.g || 0, at: b.at || b.paidAt, end: b.paidAt, live: false, bill: false, lines: b.lines.map(l => ({ ...l, status: 'served' })),
    }));
    const rows = live.concat(closed).sort((a, b) => b.at - a.at);
    const lineTotal = (l) => (l.status === 'cancelled' ? 0 : l.qty * l.unit);
    const tot = rows.reduce((a, r) => a + r.lines.reduce((b, l) => b + lineTotal(l), 0), 0);
    const cov = rows.reduce((a, r) => a + r.g, 0);
    return (_jsxs("div", { className: "tab-screen", children: [_jsxs("header", { className: "tab-bar", children: [_jsx(Btn, { variant: "soft", icon: "arrow_back", onClick: () => go({ k: 'plan' }), children: "Plan" }), _jsx("h1", { className: "pf-title", children: "Mon profil" }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "outline", icon: "lock", onClick: lock, children: "Verrouiller" })] }), _jsxs("div", { className: "pf", children: [_jsxs("aside", { className: "pf-side", children: [_jsxs("div", { className: "pf-who", children: [_jsx(Avatar, { ini: p.ini, size: "lg" }), _jsxs("div", { children: [_jsx("b", { children: p.name }), _jsxs("span", { className: "muted", children: [p.role || 'Serveur', " \u00B7 ", p.user] }), _jsxs("span", { className: "faint", children: ["Connect\u00E9 depuis ", hm(since)] })] })] }), _jsxs("nav", { className: "pf-tabs", children: [_jsxs("button", { type: "button", className: cx(tab === 'today' && 'on'), onClick: () => setTab('today'), children: [_jsx(Icon, { name: "today" }), "Aujourd\u2019hui"] }), _jsxs("button", { type: "button", className: cx(tab === 'account' && 'on'), onClick: () => setTab('account'), children: [_jsx(Icon, { name: "manage_accounts" }), "Compte"] })] })] }), _jsx("section", { className: "pf-main scroll", children: tab === 'today' ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "pf-head", children: [_jsx("h2", { children: "Aujourd\u2019hui" }), _jsx("span", { className: "muted", children: dateFr(now, { weekday: 'long', day: 'numeric', month: 'long' }) })] }), _jsx("div", { className: "stats", children: [['Tables servies', String(rows.length), ''], ['Couverts', String(cov), ''], ['Ventes', fmt(tot), 'F'], ['Addition moyenne', fmt(rows.length ? tot / rows.length : 0), 'F']].map(([label, value, unit]) => (_jsxs("div", { className: "stat", children: [_jsx("span", { className: "muted", children: label }), _jsxs("b", { className: "tnum", children: [value, unit && _jsxs("small", { children: [" ", unit] })] })] }, label))) }), _jsxs("div", { className: "card pf-list", children: [_jsxs("div", { className: "card-head", children: [_jsx("h3", { children: "Tables du service" }), _jsxs("span", { className: "muted tnum", children: [plural(rows.length, 'table', 'tables'), " \u00B7 ", money(tot)] })] }), rows.map(r => {
                                            const t = r.lines.reduce((b, l) => b + lineTotal(l), 0), n = r.lines.reduce((b, l) => b + (l.status === 'cancelled' ? 0 : l.qty), 0), on = open === r.key;
                                            const pill = r.live ? (r.bill ? ['Addition demandée', 'bill'] : ['En cours', 'ok']) : ['Encaissée', ''];
                                            return (_jsxs("div", { className: "pf-row-wrap", children: [_jsxs("button", { type: "button", className: "pf-row", onClick: () => setOpen(on ? null : r.key), children: [_jsx("span", { className: "mine-id", children: r.table }), _jsxs("span", { className: "grow", children: [_jsxs("b", { children: [hm(r.at), r.end ? ' – ' + hm(r.end) : ' · en cours', r.zone ? ' · ' + r.zone : ''] }), _jsxs("small", { className: "muted", children: [plural(r.g, 'couvert', 'couverts'), " \u00B7 ", plural(n, 'article', 'articles')] })] }), _jsx("span", { className: cx('pill', pill[1]), children: pill[0] }), _jsx("b", { className: "tnum pf-amt", children: money(t) }), _jsx(Icon, { name: on ? 'expand_less' : 'expand_more', className: "faint" })] }), on && (_jsx("div", { className: "pf-lines", children: r.lines.map((l, i) => (_jsxs("div", { className: "kv", children: [_jsxs("span", { className: cx(l.status === 'cancelled' && 'strike'), children: [l.qty, " \u00D7 ", l.name, l.detail && _jsxs("small", { className: "faint", children: [" \u00B7 ", l.detail] })] }), _jsx("span", { className: cx('tnum', l.status === 'cancelled' || l.status === 'cancelReq' ? 'bad-ink' : 'faint'), children: l.status === 'cancelled' ? (l.unavail ? 'Indisponible' : 'Annulé · ' + (l.reason || '')) : r.live ? SL[l.status || ''] || '' : fmt(l.qty * l.unit) })] }, i))) }))] }, r.key));
                                        }), !rows.length && _jsx("p", { className: "empty", children: "Aucune table pour l\u2019instant." })] })] })) : _jsx(Account, {}) })] })] }));
}
function Account() {
    const [pw0, setPw0] = useState(''), [pw1, setPw1] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
    const ok1 = pw1.length >= 8, ok2 = !!pw1 && pw1 === pw2;
    const save = async () => {
        if (!pw0)
            return setErr('Saisissez votre mot de passe actuel.');
        if (pw1.length < 8)
            return setErr('Le nouveau mot de passe doit contenir au moins 8 caractères.');
        if (pw1 !== pw2)
            return setErr('Les deux nouveaux mots de passe ne correspondent pas.');
        if (pw1 === pw0)
            return setErr('Choisissez un mot de passe différent de l’actuel.');
        setBusy(true);
        const r = await api('POST', '/api/auth/password', { old: pw0, password: pw1 });
        setBusy(false);
        if (r.status !== 200)
            return setErr((r.data && r.data.error) || 'Serveur injoignable, réessayez.');
        setPw0('');
        setPw1('');
        setPw2('');
        setErr('');
        toast('Mot de passe modifié');
    };
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "pf-head", children: [_jsx("h2", { children: "Compte" }), _jsx("span", { className: "muted", children: "Identifiant et mot de passe" })] }), _jsxs("div", { className: "card pf-account", children: [_jsx(Field, { label: "Mot de passe actuel", children: _jsx(PasswordInput, { value: pw0, onChange: v => { setPw0(v); setErr(''); }, autoComplete: "current-password" }) }), _jsx(Field, { label: "Nouveau mot de passe", children: _jsx(PasswordInput, { value: pw1, onChange: v => { setPw1(v); setErr(''); }, autoComplete: "new-password" }) }), _jsx(Field, { label: "Confirmer le nouveau mot de passe", children: _jsx(PasswordInput, { value: pw2, onChange: v => { setPw2(v); setErr(''); }, autoComplete: "new-password" }) }), _jsxs("div", { className: "pw-rules", children: [_jsxs("span", { className: cx(ok1 && 'ok'), children: [_jsx(Icon, { name: ok1 ? 'check_circle' : 'radio_button_unchecked', size: 18 }), "8 caract\u00E8res au moins"] }), _jsxs("span", { className: cx(ok2 && 'ok'), children: [_jsx(Icon, { name: ok2 ? 'check_circle' : 'radio_button_unchecked', size: 18 }), "Les deux saisies correspondent"] })] }), _jsx(ErrorLine, { children: err }), _jsx(Btn, { variant: "primary", size: "lg", onClick: save, disabled: busy, children: "Changer le mot de passe" })] })] }));
}
