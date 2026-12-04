import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useRef, useState } from 'react';
import { login } from '../../lib/store';
import { useNow } from '../../lib/hooks';
import { dateFr, hm } from '../../lib/format';
import { Btn, ErrorLine, PasswordInput } from '../../ui/ui';
import './tablet.css';
const recentUsers = () => { try {
    return JSON.parse(localStorage.getItem('av-recent') || '[]');
}
catch {
    return [];
} };
/** The tablet's own sign-in: the session stays open until the waiter taps Verrouiller. */
export function TabletLogin() {
    const now = useNow(10000);
    const [lu, setLu] = useState(''), [lp, setLp] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
    const pass = useRef(null);
    const recent = recentUsers();
    const go = async () => {
        if (!lu.trim())
            return setErr('Saisissez votre identifiant.');
        if (!lp)
            return setErr('Saisissez votre mot de passe.');
        if (busy)
            return;
        setBusy(true);
        const r = await login(lu.trim().toLowerCase(), lp);
        if (r.ok) {
            location.reload();
            return;
        }
        setBusy(false);
        setErr(r.error);
        setLp('');
    };
    const key = (e) => { if (e.key === 'Enter')
        void go(); };
    return (_jsxs("div", { className: "tl", children: [_jsxs("section", { className: "tl-hero", children: [_jsxs("div", { className: "tl-brand", children: [_jsx("span", { className: "tl-mark", children: "AV" }), _jsxs("div", { children: [_jsx("b", { children: "Au Village" }), _jsx("small", { children: "Restaurant \u00B7 Bar \u00B7 Lounge" })] })] }), _jsxs("div", { className: "tl-time", children: [_jsx("span", { className: "tl-date", children: dateFr(now, { weekday: 'long', day: 'numeric', month: 'long' }) }), _jsx("span", { className: "tl-clock tnum", children: hm(now) })] }), _jsx("span", { className: "tl-forgot", children: "Mot de passe oubli\u00E9 ? Adressez-vous au manager." })] }), _jsxs("section", { className: "tl-form", children: [_jsxs("div", { className: "tl-head", children: [_jsx("h1", { children: "Connexion" }), _jsx("p", { children: "Chaque commande est enregistr\u00E9e \u00E0 votre nom." })] }), recent.length > 0 && (_jsxs("div", { className: "tl-recent", children: [_jsx("span", { className: "tl-label", children: "R\u00E9cemment sur cette tablette" }), _jsx("div", { className: "tl-recent-row", children: recent.slice(0, 4).map(p => (_jsxs("button", { type: "button", className: lu.trim().toLowerCase() === p.user ? 'on' : '', onClick: () => { setLu(p.user); setErr(''); setTimeout(() => pass.current?.focus(), 0); }, children: [_jsx("span", { className: "avatar", children: p.ini }), _jsx("span", { children: p.short })] }, p.user))) })] })), _jsxs("div", { className: "tl-fields", children: [_jsxs("label", { className: "field", children: ["Identifiant", _jsx("input", { className: "input lg", value: lu, onChange: e => { setLu(e.target.value); setErr(''); }, onKeyDown: key, placeholder: "ex. kossi.a", autoComplete: "off", autoCapitalize: "none", spellCheck: false })] }), _jsxs("label", { className: "field", children: ["Mot de passe", _jsx(PasswordInput, { inputRef: pass, value: lp, onChange: v => { setLp(v); setErr(''); }, onKeyDown: key, placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022", autoComplete: "current-password" })] }), _jsx(ErrorLine, { children: err }), _jsx(Btn, { variant: "primary", size: "xl", block: true, onClick: go, disabled: busy, children: busy ? 'Connexion…' : 'Se connecter' })] })] })] }));
}
