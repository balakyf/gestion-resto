import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Team and accounts: who can sign in, on which screens, with which rights. Temporary codes are shown once.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useRefs } from '../../lib/hooks';
import { dateFr, fmt, initials, normalize, shortName } from '../../lib/format';
import { toast } from '../../lib/toast';
import { ACCESS, PERMS, ROLES, SHOWN_ACCESS, SHOWN_PERMS } from '../../lib/refs';
import { Avatar, Btn, Chip, Empty, ErrorLine, Field, Icon, Sheet, TextInput, cx } from '../../ui/ui';
import { genPin, genPw } from './actions';
export function Staff() {
    const refs = useRefs();
    const [open, setOpen] = useState(null);
    const team = refs.team.slice().sort((a, b) => (a.status === 'suspended' ? 1 : 0) - (b.status === 'suspended' ? 1 : 0) || a.name.localeCompare(b.name, 'fr'));
    return (_jsxs("div", { className: "staff", children: [_jsxs("div", { className: "staff-bar", children: [_jsxs("span", { className: "muted", children: [team.filter(p => p.status !== 'suspended').length, " comptes actifs", team.some(p => p.status === 'suspended') ? ' · ' + team.filter(p => p.status === 'suspended').length + ' suspendu(s)' : ''] }), _jsx(Btn, { variant: "primary", size: "md", icon: "person_add", onClick: () => setOpen({ id: null }), children: "Nouveau membre" })] }), _jsxs("div", { className: "card staff-list", children: [_jsxs("div", { className: "staff-row th", children: [_jsx("span", { children: "Nom" }), _jsx("span", { children: "Poste" }), _jsx("span", { children: "\u00C9crans" }), _jsx("span", { children: "T\u00E9l\u00E9phone" }), _jsx("span", { children: "Statut" })] }), team.map(p => {
                        const acc = (p.access || []).filter(a => SHOWN_ACCESS.includes(a)), susp = p.status === 'suspended';
                        return (_jsxs("button", { type: "button", className: cx('staff-row', susp && 'susp'), onClick: () => setOpen({ id: p.id }), children: [_jsxs("span", { className: "staff-name", children: [_jsx(Avatar, { ini: p.ini, size: "sm" }), _jsxs("span", { className: "grow", children: [_jsx("b", { className: "ellipsis", children: p.name }), _jsx("span", { className: "faint small", children: p.user })] })] }), _jsxs("span", { className: "staff-role", children: [p.role, _jsx("span", { className: "faint small", children: p.since ? 'depuis ' + dateFr(new Date(p.since), { month: 'short', year: 'numeric' }) : '' })] }), _jsx("span", { className: "staff-acc", children: acc.length === SHOWN_ACCESS.length ? _jsx("span", { className: "pill gray", children: "Tous les \u00E9crans" }) : acc.length ? acc.map(a => _jsx("span", { className: "pill gray", children: ACCESS[a] }, a)) : _jsx("span", { className: "faint small", children: "Aucun \u00E9cran" }) }), _jsx("span", { className: "staff-tel tnum muted", children: p.tel || '—' }), _jsx("span", { children: _jsx("span", { className: cx('pill', susp ? 'bad' : 'ok'), children: susp ? 'Suspendu' : 'Actif' }) })] }, p.id));
                    }), !team.length && _jsx(Empty, { icon: "badge", children: "Aucun membre pour l\u2019instant." })] }), open && _jsx(MemberSheet, { id: open.id, onClose: () => setOpen(null) })] }));
}
const BASE = { 'Gérant': 0, 'Responsable cuisine': 120000, 'Responsable bar': 110000, 'Caissière': 90000, 'Caissier': 90000, 'Magasinier': 85000, 'Cuisinier': 80000, 'Aide-cuisinière': 55000, 'Livreur': 55000 };
function userFor(name, team, selfId) {
    const p = normalize(name).replace(/[^a-z ]/g, '').trim().split(/\s+/);
    if (!p[0])
        return '';
    const base = p[0] + (p[1] ? '.' + p[1][0] : '');
    let u = base, n = 2;
    while (team.some(x => x.user === u && x.id !== selfId)) {
        u = base + n;
        n += 1;
    }
    return u;
}
function MemberSheet({ id, onClose }) {
    const st = useAppState();
    const store = getStore(), me = store.me;
    const team = st.staff || [];
    const p = id ? team.find(x => x.id === id) || null : null;
    const [name, setName] = useState(p?.name || '');
    const [tel, setTel] = useState(p?.tel || '');
    const [role, setRole] = useState(p?.role || 'Serveuse');
    const [base, setBase] = useState(p ? String(p.base || '') : '65000');
    const [since, setSince] = useState(p?.since || new Date().toISOString().slice(0, 10));
    const [access, setAccess] = useState(p ? (p.access || []).slice() : ROLES['Serveuse'][0].slice());
    const [perms, setPerms] = useState(p ? (p.perms || []).slice() : []);
    const [user, setUser] = useState(p?.user || '');
    const [userTouched, setUserTouched] = useState(!!p);
    const [codes, setCodes] = useState(() => ({ pw: genPw(), pin: genPin() }));
    const [done, setDone] = useState(null);
    const [err, setErr] = useState('');
    const [newId, setNewId] = useState(null);
    const self = !!p && p.id === me.id;
    const susp = p?.status === 'suspended';
    const clear = () => setErr('');
    const save = () => {
        const n = name.trim().replace(/\s+/g, ' ');
        if (n.split(' ').length < 2)
            return setErr('Indiquez le prénom et le nom.');
        const u = (user || userFor(n, team, id)).trim().toLowerCase();
        if (!/^[a-z0-9.]{3,}$/.test(u))
            return setErr('Identifiant : lettres, chiffres et points, 3 caractères minimum.');
        if (team.some(x => x.user === u && x.id !== id))
            return setErr('Cet identifiant est déjà utilisé.');
        if (!access.some(a => SHOWN_ACCESS.includes(a)) && role !== 'Livreur')
            return setErr('Choisissez au moins un écran, ou le poste Livreur.');
        if (self && !access.includes('admin'))
            return setErr('Vous ne pouvez pas retirer votre propre accès au back-office.');
        const rec = { name: n, short: shortName(n), ini: initials(n), tel: tel.trim(), role, base: parseInt(String(base).replace(/\D/g, '') || '0', 10), since, access: access.slice(), perms: perms.slice(), user: u };
        if (p) {
            store.update(d => { const m = d.staff.find(x => x.id === p.id); if (m)
                Object.assign(m, rec); return { kind: 'staff', text: 'Compte modifié · ' + n }; });
            toast('Compte de ' + n + ' mis à jour');
            return onClose();
        }
        const nid = 'm' + Date.now().toString(36);
        store.update(d => {
            d.staff = (d.staff || []).concat([{ id: nid, status: 'active', pw: codes.pw, pin: codes.pin, ...rec }]);
            return { kind: 'staff', text: 'Compte créé · ' + n + ' (' + role + ')' };
        }, { onError: msg => { setDone(null); setErr('Compte non créé : ' + msg); } });
        setNewId(nid);
        setDone({ text: 'Compte créé pour ' + n, pw: codes.pw, pin: codes.pin, name: n, user: u });
    };
    const reset = () => {
        if (!p)
            return;
        const pw = genPw(), pin = genPin();
        store.update(d => { const m = d.staff.find(x => x.id === p.id); if (m) {
            m.pw = pw;
            m.pin = pin;
        } return { kind: 'staff', text: 'Mot de passe réinitialisé · ' + p.name }; }, { onError: msg => { setDone(null); setErr('Codes non changés : ' + msg); } });
        setDone({ text: 'Nouveaux codes pour ' + p.name, pw, pin, name: p.name, user: p.user });
    };
    const toggleSuspend = () => {
        if (!p || self)
            return;
        const s = !susp;
        store.update(d => { const m = d.staff.find(x => x.id === p.id); if (m)
            m.status = s ? 'suspended' : 'active'; return { kind: 'staff', text: (s ? 'Compte suspendu · ' : 'Compte réactivé · ') + p.name }; });
        toast(s ? p.name + ' ne peut plus se connecter' : 'Compte de ' + p.name + ' réactivé');
        onClose();
    };
    if (done) {
        return (_jsxs(Sheet, { title: "Codes de connexion", sub: done.text, onClose: onClose, width: "narrow", foot: _jsx(Btn, { variant: "primary", size: "lg", block: true, onClick: onClose, children: "Termin\u00E9" }), children: [_jsxs("div", { className: "codes", children: [_jsxs("div", { children: [_jsx("span", { children: "Identifiant" }), _jsx("span", { className: "mono", children: done.user })] }), _jsxs("div", { children: [_jsx("span", { children: "Mot de passe provisoire" }), _jsx("span", { className: "mono", children: done.pw })] }), _jsxs("div", { children: [_jsx("span", { children: "Code PIN" }), _jsx("span", { className: "mono", children: done.pin })] })] }), _jsxs("p", { className: "muted small", children: [_jsx(Icon, { name: "info", size: 16 }), " Notez ces codes et remettez-les \u00E0 ", done.name.split(' ')[0], " : ils ne s\u2019afficheront plus. ", newId ? 'Le compte est utilisable tout de suite.' : 'Les anciens codes ne marchent plus et ses écrans ouverts sont déconnectés.'] })] }));
    }
    return (_jsxs(Sheet, { title: p ? 'Modifier · ' + p.name : 'Nouveau membre de l’équipe', onClose: onClose, width: "wide", foot: _jsxs(_Fragment, { children: [p && !self && _jsx(Btn, { variant: susp ? 'outline' : 'danger-outline', size: "lg", icon: susp ? 'how_to_reg' : 'block', onClick: toggleSuspend, children: susp ? 'Réactiver le compte' : 'Suspendre le compte' }), p && _jsx(Btn, { variant: "outline", size: "lg", icon: "key", onClick: reset, children: "Nouveaux codes" }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "primary", size: "lg", onClick: save, children: p ? 'Enregistrer' : 'Créer le compte' })] }), children: [_jsxs("div", { className: "grid-2", children: [_jsx(Field, { label: "Pr\u00E9nom et nom", children: _jsx(TextInput, { value: name, autoFocus: !p, placeholder: "ex. Ablavi Mensah", onChange: e => { const v = e.target.value; setName(v); if (!userTouched)
                                setUser(userFor(v, team, id)); clear(); } }) }), _jsx(Field, { label: "T\u00E9l\u00E9phone", children: _jsx(TextInput, { value: tel, inputMode: "tel", placeholder: "ex. 90 00 00 00", onChange: e => { setTel(e.target.value); clear(); } }) })] }), _jsx(Field, { label: "Poste", children: _jsx("div", { className: "chips", children: Object.keys(ROLES).map(r => (_jsx(Chip, { size: "sm", on: role === r, onClick: () => { setRole(r); setAccess(self ? Array.from(new Set(ROLES[r][0].concat('admin'))) : ROLES[r][0].slice()); setPerms(ROLES[r][1].slice()); if (!p)
                            setBase(String(BASE[r] ?? 65000)); clear(); }, children: r }, r))) }) }), _jsx(Field, { label: "\u00C9crans autoris\u00E9s", children: _jsx("div", { className: "chips", children: SHOWN_ACCESS.map(a => {
                        const on = access.includes(a);
                        return _jsxs(Chip, { size: "sm", on: on, onClick: () => { setAccess(on ? access.filter(x => x !== a) : access.concat(a)); clear(); }, children: [_jsx(Icon, { name: on ? 'check' : 'add', size: 18 }), ACCESS[a]] }, a);
                    }) }) }), _jsx(Field, { label: "Droits", children: _jsx("div", { className: "perm-list", children: SHOWN_PERMS.map(k => {
                        const on = perms.includes(k);
                        return (_jsxs("button", { type: "button", className: cx('perm', on && 'on'), "aria-pressed": on, onClick: () => { setPerms(on ? perms.filter(x => x !== k) : perms.concat(k)); clear(); }, children: [_jsx(Icon, { name: on ? 'check_box' : 'check_box_outline_blank', fill: on }), PERMS[k]] }, k));
                    }) }) }), _jsxs("div", { className: "grid-3", children: [_jsx(Field, { label: "Identifiant", hint: "Pour se connecter", children: _jsx(TextInput, { value: user, autoCapitalize: "none", onChange: e => { setUser(e.target.value.toLowerCase().replace(/\s/g, '')); setUserTouched(true); clear(); }, placeholder: "prenom.n" }) }), _jsx(Field, { label: "Salaire de base", hint: "Par mois", children: _jsxs("div", { className: "input-suffix", children: [_jsx(TextInput, { value: base, inputMode: "numeric", onChange: e => { setBase(e.target.value.replace(/[^\d]/g, '')); clear(); }, placeholder: "0" }), _jsx("span", { children: "F" })] }) }), _jsx(Field, { label: "Arriv\u00E9 le", children: _jsx(TextInput, { type: "date", value: since, onChange: e => { setSince(e.target.value); clear(); } }) })] }), !p && (_jsxs("div", { className: "codes-preview", children: [_jsxs("span", { className: "grow", children: [_jsx("b", { children: "Codes provisoires" }), _jsxs("span", { className: "muted small", children: ["Mot de passe ", _jsx("span", { className: "mono", children: codes.pw }), " \u00B7 PIN ", _jsx("span", { className: "mono", children: codes.pin }), " \u00B7 affich\u00E9s une seule fois apr\u00E8s la cr\u00E9ation"] })] }), _jsx(Btn, { variant: "ghost", size: "sm", icon: "refresh", onClick: () => setCodes({ pw: genPw(), pin: genPin() }), children: "Autres codes" })] })), p && base && _jsxs("span", { className: "faint small", children: ["Salaire de base : ", fmt(parseInt(base, 10) || 0), " F par mois."] }), err && _jsx(ErrorLine, { children: err })] }));
}
