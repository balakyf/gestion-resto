import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Sign-in gate, server snapshot, then the screen. Also exposes the store to the end-to-end tests.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { getStore, login, startStore } from '../lib/store';
import { refsOf } from '../lib/refs';
import { toast } from '../lib/toast';
import { useOnline } from '../lib/hooks';
import { Btn, OfflineBanner, PasswordInput, Toaster } from '../ui/ui';
const NEED = { tablette: () => 'tablette', cuisine: s => s, caisse: () => 'caisse', manager: () => 'admin' };
const LABEL = {
    tablette: () => 'la tablette serveur', cuisine: s => (s === 'bar' ? 'l’écran bar' : 'l’écran cuisine'), caisse: () => 'la caisse', manager: () => 'le back-office',
};
const TITLE = {
    tablette: () => 'Tablette', cuisine: s => (s === 'bar' ? 'Bar' : 'Cuisine'), caisse: () => 'Caisse', manager: () => 'Back-office',
};
function expose() {
    // the end-to-end tests and support read the live state through these
    const w = window;
    w.AVBus = {
        read: () => getStore().state, update: (fn, o) => getStore().update(fn, o), me: () => getStore().me,
        pending: () => getStore().pending(), refetch: () => getStore().refetch(), online: () => getStore().online,
    };
    Object.defineProperty(w, 'AV', { configurable: true, get: () => refsOf(getStore().state) });
}
export function Boot({ screen, station, children }) {
    const [phase, setPhase] = useState({ k: 'loading' });
    useEffect(() => { document.title = 'Au Village · ' + TITLE[screen](station); }, [screen, station]);
    const start = useCallback(async () => {
        setPhase({ k: 'loading' });
        const r = await api('GET', '/api/state');
        if (r.status === 401) {
            // the tablet has its own sign-in screen; it starts with an empty service until someone signs in
            if (screen === 'tablette') {
                startStore(null, toast);
                expose();
                setPhase({ k: 'ready' });
                return;
            }
            setPhase({ k: 'login' });
            return;
        }
        if (r.status !== 200 || !r.data || !r.data.me) {
            setPhase({ k: 'down' });
            return;
        }
        const snap = r.data;
        if (!snap.me.access.includes(NEED[screen](station))) {
            setPhase({ k: 'denied', user: snap.me });
            return;
        }
        startStore(snap, toast);
        expose();
        setPhase({ k: 'ready' });
    }, [screen, station]);
    useEffect(() => { void start(); }, [start]);
    if (phase.k === 'loading')
        return _jsx("div", { className: "loading", children: _jsx("div", { className: "spinner" }) });
    if (phase.k === 'login')
        return _jsx(GateLogin, { label: LABEL[screen](station), msg: phase.msg, onDone: start });
    if (phase.k === 'denied')
        return (_jsxs(Gate, { children: [_jsxs("div", { className: "sub", children: [phase.user.name, " n\u2019a pas acc\u00E8s \u00E0 ", LABEL[screen](station), "."] }), _jsx("div", { id: "av-login-err", children: "Acc\u00E8s non autoris\u00E9 \u00E0 cet \u00E9cran" }), _jsx(Btn, { variant: "primary", size: "lg", id: "av-login-go", onClick: async () => { await api('POST', '/api/auth/logout'); setPhase({ k: 'login' }); }, children: "Changer de compte" }), _jsx("a", { className: "hint", href: "/", children: "Choisir un autre \u00E9cran" })] }));
    if (phase.k === 'down')
        return (_jsxs(Gate, { children: [_jsx("div", { className: "sub", children: "Le serveur ne r\u00E9pond pas." }), _jsx("div", { id: "av-login-err", children: "V\u00E9rifiez le Wi-Fi et Internet, puis r\u00E9essayez." }), _jsx(Btn, { variant: "primary", size: "lg", id: "av-login-go", icon: "refresh", onClick: start, children: "R\u00E9essayer" })] }));
    return _jsx(Live, { children: children });
}
function Live({ children }) {
    const online = useOnline();
    return _jsxs(_Fragment, { children: [children, _jsx(OfflineBanner, { online: online || getStore().anon }), _jsx(Toaster, {})] });
}
function Gate({ children }) {
    return (_jsx("div", { className: "gate", id: "av-login", children: _jsxs("div", { className: "gate-card", children: [_jsxs("div", { className: "brand", children: [_jsx("span", { className: "brand-mark", children: "AV" }), "Au Village"] }), children] }) }));
}
function GateLogin({ label, msg, onDone }) {
    const [user, setUser] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState(msg || ''), [busy, setBusy] = useState(false);
    const pass = useRef(null);
    const go = async () => {
        if (busy)
            return;
        setErr('');
        setBusy(true);
        const r = await login(user.trim().toLowerCase(), pw);
        setBusy(false);
        if (r.ok) {
            onDone();
            return;
        }
        setErr(r.error);
        setPw('');
    };
    const enter = (e) => { if (e.key === 'Enter')
        void go(); };
    return (_jsxs(Gate, { children: [_jsxs("div", { className: "sub", children: ["Connexion \u00E0 ", label] }), _jsxs("label", { className: "field", children: ["Identifiant", _jsx("input", { id: "av-login-user", className: "input", autoComplete: "username", autoCapitalize: "none", spellCheck: false, autoFocus: true, value: user, onChange: e => { setUser(e.target.value); setErr(''); }, onKeyDown: e => { if (e.key === 'Enter')
                            pass.current?.focus(); } })] }), _jsxs("label", { className: "field", children: ["Mot de passe", _jsx(PasswordInput, { id: "av-login-pass", inputRef: pass, value: pw, onChange: v => { setPw(v); setErr(''); }, autoComplete: "current-password", onKeyDown: enter })] }), _jsx("div", { id: "av-login-err", role: "alert", children: err }), _jsx(Btn, { variant: "primary", size: "lg", id: "av-login-go", onClick: go, disabled: busy, children: busy ? 'Connexion…' : 'Se connecter' }), _jsx("div", { className: "hint", children: "Mot de passe oubli\u00E9 ? Adressez-vous au manager." })] }));
}
