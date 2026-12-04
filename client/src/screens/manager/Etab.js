import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Business details printed on every receipt and on the till report.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { Btn, ErrorLine, Field, TextInput } from '../../ui/ui';
const FIELDS = [
    ['name', 'Nom de l’établissement', 'Au Village'], ['address', 'Adresse', 'Quartier, ville'], ['phone', 'Téléphone', 'Téléphone'],
    ['nif', 'NIF', 'NIF', 'Numéro d’identification fiscale'], ['rccm', 'RCCM', 'RCCM', 'Registre du commerce'], ['footer', 'Bas du ticket', 'Message en bas du ticket'],
];
export function Etab() {
    const st = useAppState();
    const cur = st.settings || {};
    const [draft, setDraft] = useState(null);
    const [err, setErr] = useState('');
    const d = draft || cur;
    const changed = !!draft && FIELDS.some(([k]) => String(draft[k] || '') !== String(cur[k] || ''));
    const save = () => {
        const out = {};
        for (const [k] of FIELDS)
            out[k] = String(d[k] || '').trim();
        if (!out.name)
            return setErr('Indiquez le nom de l’établissement.');
        getStore().update(s => { s.settings = { ...s.settings, ...out }; return { kind: 'settings', text: 'Informations de l’établissement modifiées' }; }, { onDone: () => toast('Informations enregistrées · imprimées sur les prochains tickets') });
        setDraft(null);
        setErr('');
    };
    return (_jsxs("div", { className: "etab", children: [_jsxs("section", { className: "card etab-form", children: [FIELDS.map(([k, label, ph, hint]) => (_jsx(Field, { label: label, hint: hint, children: _jsx(TextInput, { value: String(d[k] || ''), placeholder: ph, onChange: e => { setDraft({ ...d, [k]: e.target.value }); setErr(''); } }) }, k))), err && _jsx(ErrorLine, { children: err }), _jsxs("div", { className: "etab-foot", children: [_jsx("span", { className: "faint small", children: changed ? 'Modifications non enregistrées' : '' }), changed && _jsx(Btn, { variant: "ghost", size: "md", onClick: () => { setDraft(null); setErr(''); }, children: "Annuler" }), _jsx(Btn, { variant: "primary", size: "md", onClick: save, disabled: !changed, children: "Enregistrer" })] })] }), _jsxs("aside", { className: "etab-preview", children: [_jsx("span", { className: "section-label", children: "Aper\u00E7u du haut du ticket" }), _jsxs("div", { className: "etab-paper", children: [_jsx("b", { children: (d.name || 'Au Village').toUpperCase() }), (d.address || d.phone) && _jsx("span", { children: [d.address, d.phone ? 'Tél. ' + d.phone : ''].filter(Boolean).join(' · ') }), (d.nif || d.rccm) && _jsx("span", { children: [d.nif ? 'NIF : ' + d.nif : '', d.rccm ? 'RCCM : ' + d.rccm : ''].filter(Boolean).join(' · ') }), _jsx("hr", {}), _jsxs("span", { className: "row", children: [_jsx("span", { children: "TICKET DE CAISSE" }), _jsx("span", { children: "N\u00B0 000042" })] }), _jsx("span", { className: "dim", children: "\u2026" }), _jsx("hr", {}), _jsx("span", { children: d.footer || 'Merci de votre visite' })] })] })] }));
}
