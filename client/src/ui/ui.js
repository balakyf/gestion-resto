import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Shared building blocks for every screen.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { getToast, subscribeToast } from '../lib/toast';
import { useEscape } from '../lib/hooks';
export const cx = (...c) => c.filter(Boolean).join(' ');
export function Icon({ name, fill, size, className, style }) {
    return _jsx("span", { className: cx('ic', fill && 'fill', className), style: { ...(size ? { fontSize: size } : {}), ...style }, "aria-hidden": "true", children: name });
}
export function Btn({ variant = 'soft', size, icon, block, className, children, type = 'button', ...rest }) {
    return (_jsxs("button", { type: type, className: cx('btn', variant, size, block && 'block', className), ...rest, children: [icon && _jsx(Icon, { name: icon }), children] }));
}
export function Chip({ on, children, onClick, sub, size, className, disabled }) {
    return (_jsxs("button", { type: "button", className: cx('chip', on && 'on', size, className), onClick: onClick, "aria-pressed": !!on, disabled: disabled, children: [children, sub != null && sub !== '' && _jsx("span", { className: "sub", children: sub })] }));
}
export function Seg({ value, options, onChange, block }) {
    return (_jsx("div", { className: cx('seg', block && 'block'), role: "tablist", children: options.map(([v, label]) => (_jsx("button", { type: "button", role: "tab", "aria-selected": v === value, className: cx(v === value && 'on'), onClick: () => onChange(v), children: label }, v))) }));
}
export function Field({ label, hint, children }) {
    return _jsxs("label", { className: "field", children: [label, children, hint && _jsx("span", { className: "hint", children: hint })] });
}
export function TextInput({ className, size, ...rest }) {
    return _jsx("input", { className: cx('input', size, className), ...rest });
}
export function PasswordInput({ value, onChange, placeholder, autoComplete, inputRef, onKeyDown, id }) {
    const [show, setShow] = useState(false);
    return (_jsxs("div", { className: "input-wrap", children: [_jsx("input", { id: id, ref: inputRef, className: "input", type: show ? 'text' : 'password', value: value, onChange: e => onChange(e.target.value), placeholder: placeholder, autoComplete: autoComplete, onKeyDown: onKeyDown, autoCapitalize: "none", spellCheck: false }), _jsx("button", { type: "button", className: "icon-btn", onClick: () => setShow(!show), "aria-label": show ? 'Masquer le mot de passe' : 'Afficher le mot de passe', children: _jsx(Icon, { name: show ? 'visibility_off' : 'visibility' }) })] }));
}
export function Stepper({ value, onMinus, onPlus, min = 1, label }) {
    return (_jsxs("div", { className: "stepper", role: "group", "aria-label": label, children: [_jsx("button", { type: "button", onClick: onMinus, disabled: Number(value) <= min, "aria-label": "remove", children: _jsx(Icon, { name: "remove" }) }), _jsx("span", { children: value }), _jsx("button", { type: "button", onClick: onPlus, "aria-label": "add", children: _jsx(Icon, { name: "add" }) })] }));
}
export function ErrorLine({ children }) {
    if (!children)
        return null;
    return _jsxs("div", { className: "error", role: "alert", children: [_jsx(Icon, { name: "error" }), children] });
}
export function Avatar({ ini, size, className }) {
    return _jsx("span", { className: cx('avatar', size, className), children: ini });
}
export function Empty({ icon, children }) {
    return _jsxs("div", { className: "empty", children: [icon && _jsx(Icon, { name: icon }), children] });
}
/** A dialog: centred on wide screens, a bottom sheet on phones. Escape or a tap outside closes it. */
export function Sheet({ title, sub, onClose, children, foot, width, headExtra, className }) {
    useEscape(onClose);
    const down = useRef(false);
    useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = prev; }; }, []);
    return createPortal(_jsx("div", { className: "sheet-back", onMouseDown: e => { down.current = e.target === e.currentTarget; }, onClick: e => { if (e.target === e.currentTarget && down.current)
            onClose(); }, children: _jsxs("div", { className: cx('sheet', width, className), role: "dialog", "aria-modal": "true", children: [_jsxs("div", { className: "sheet-head", children: [_jsxs("div", { className: "grow", children: [_jsx("h2", { children: title }), sub && _jsx("div", { className: "sub", children: sub })] }), headExtra, _jsx("button", { type: "button", className: "icon-btn", onClick: onClose, "aria-label": "Fermer", children: _jsx(Icon, { name: "close" }) })] }), children && _jsx("div", { className: "sheet-body", children: children }), foot && _jsx("div", { className: "sheet-foot", children: foot })] }) }), document.body);
}
export function Toaster() {
    const t = useSyncExternalStore(subscribeToast, getToast);
    const [last, setLast] = useState(t);
    useEffect(() => { if (t)
        setLast(t); }, [t]);
    const shown = t || last;
    return (_jsxs("div", { id: "av-toast", className: cx(t && 'on', shown?.err && 'err'), role: "status", "aria-live": "polite", children: [shown && _jsx(Icon, { name: shown.err ? 'error' : 'check_circle' }), shown?.msg] }));
}
export function OfflineBanner({ online }) {
    return _jsxs("div", { id: "av-offline", className: cx(!online && 'on'), role: "alert", children: [_jsx(Icon, { name: "wifi_off", size: 20 }), "Hors ligne \u00B7 les commandes partent d\u00E8s le retour du r\u00E9seau"] });
}
export function Clock({ now, className }) {
    const d = new Date(now);
    return _jsxs("span", { className: cx('tnum', className), children: [String(d.getHours()).padStart(2, '0'), ":", String(d.getMinutes()).padStart(2, '0')] });
}
