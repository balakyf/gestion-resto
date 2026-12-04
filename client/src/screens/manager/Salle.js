import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Floor plan: zones and their tables, as the waiters' tablets show them.
import { useState } from 'react';
import { useAppState, useRefs } from '../../lib/hooks';
import { slug } from '../../lib/format';
import { toast } from '../../lib/toast';
import { SHAPES } from '../../lib/refs';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Sheet, TextInput, cx } from '../../ui/ui';
import { saveFloor } from './actions';
const SHAPE_NAMES = [['square', 'Carrée'], ['round', 'Ronde'], ['rect', 'Rectangle'], ['big', 'Grande']];
export function Salle() {
    const st = useAppState();
    const refs = useRefs();
    const [zone, setZone] = useState(null);
    const [table, setTable] = useState(null);
    const fl = st.floor || { zones: [], tables: [] };
    const zones = fl.zones || [], tables = fl.tables || [];
    const newTable = (z) => { if (!zones.length)
        return toast('Créez d’abord une zone', true); setTable({ id: null, zone: z }); };
    return (_jsxs("div", { className: "salle", children: [_jsxs("div", { className: "staff-bar", children: [_jsxs("span", { className: "muted", children: [zones.length, " zone", zones.length > 1 ? 's' : '', " \u00B7 ", tables.length, " table", tables.length > 1 ? 's' : '', " \u00B7 ", tables.reduce((a, t) => a + (Number(t.seats) || 0), 0), " places"] }), _jsxs("div", { className: "row-gap", children: [_jsx(Btn, { variant: "outline", size: "md", icon: "add", onClick: () => setZone({ id: null }), children: "Nouvelle zone" }), _jsx(Btn, { variant: "primary", size: "md", icon: "add", onClick: () => newTable(), children: "Nouvelle table" })] })] }), !zones.length && _jsx("div", { className: "card", children: _jsx(Empty, { icon: "table_restaurant", children: "Commencez par une zone, par exemple \u00AB Salle \u00BB, \u00AB Terrasse \u00BB ou \u00AB Lounge \u00BB, puis ajoutez ses tables." }) }), zones.map(z => {
                const ts = tables.filter(t => t.zone === z.id), seats = ts.reduce((a, t) => a + (Number(t.seats) || 0), 0);
                return (_jsxs("section", { className: "card salle-zone", children: [_jsxs("div", { className: "card-head", children: [_jsxs("div", { children: [_jsx("h3", { children: z.name }), _jsxs("span", { className: "muted small", children: [ts.length, " table", ts.length > 1 ? 's' : '', " \u00B7 ", seats, " places"] })] }), _jsxs("div", { className: "row-gap", children: [_jsx(Btn, { variant: "ghost", size: "sm", icon: "edit", onClick: () => setZone({ id: z.id }), children: "Renommer" }), _jsx(Btn, { variant: "soft", size: "sm", icon: "add", onClick: () => newTable(z.id), children: "Table" })] })] }), ts.length ? (_jsx("div", { className: "salle-tables", children: ts.map(t => {
                                const o = st.orders[t.id], shape = (t.shape && SHAPES[t.shape] ? t.shape : 'square');
                                return (_jsxs("button", { type: "button", className: cx('salle-table', o && 'busy'), onClick: () => setTable({ id: t.id }), children: [_jsx("span", { className: cx('salle-shape', shape), children: t.id }), _jsxs("span", { className: "grow", children: [_jsxs("b", { children: [t.seats, " place", t.seats > 1 ? 's' : ''] }), _jsx("span", { className: "faint small", children: SHAPE_NAMES.find(x => x[0] === shape)?.[1] }), _jsx("span", { className: cx('small', o ? 'bill-ink' : 'faint'), children: o ? 'Occupée · ' + (o.w ? refs.person(o.w)?.short || '' : 'sans serveur') : 'Libre' })] })] }, t.id));
                            }) })) : _jsx(Empty, { children: "Aucune table dans cette zone." })] }, z.id));
            }), zone && _jsx(ZoneSheet, { id: zone.id, onClose: () => setZone(null) }), table && _jsx(TableSheet, { id: table.id, zone: table.zone, onClose: () => setTable(null) })] }));
}
let lastZone = '';
function TableSheet({ id, zone, onClose }) {
    const st = useAppState();
    const fl = st.floor || { zones: [], tables: [] };
    const t = id ? fl.tables.find(x => x.id === id) || null : null;
    const [tid, setTid] = useState(t?.id || '');
    const [seats, setSeats] = useState(String(t ? t.seats : 4));
    const [z, setZ] = useState(t?.zone || zone || (fl.zones.some(x => x.id === lastZone) ? lastZone : fl.zones[0]?.id || ''));
    const [shape, setShape] = useState(t?.shape || 'square');
    const [err, setErr] = useState('');
    const busy = !!(id && st.orders[id]);
    const save = () => {
        const name = id || tid.trim().toUpperCase().replace(/\s+/g, ''), n = parseInt(seats.replace(/\D/g, ''), 10);
        if (!/^[A-Z0-9]{1,6}$/.test(name))
            return setErr('Nom de la table : lettres et chiffres, 6 caractères au plus (ex. T11).');
        if (!id && fl.tables.some(x => x.id === name))
            return setErr('Une table porte déjà ce nom.');
        if (!(n >= 1 && n <= 40))
            return setErr('Indiquez le nombre de places (1 à 40).');
        const zn = fl.zones.find(x => x.id === z);
        if (!zn)
            return setErr('Choisissez la zone.');
        saveFloor(f => {
            const x = f.tables.find(y => y.id === name);
            if (x) {
                if (x.zone !== z) {
                    delete x.x;
                    delete x.y;
                }
                Object.assign(x, { zone: z, seats: n, shape });
            }
            else
                f.tables.push({ id: name, zone: z, seats: n, shape });
        }, (id ? 'Table modifiée · ' : 'Table ajoutée · ') + name + ' · ' + zn.name + ' · ' + n + ' places');
        lastZone = z;
        toast('Table ' + name + (id ? ' mise à jour' : ' ajoutée en ' + zn.name) + ' · tablettes à jour');
        onClose();
    };
    const remove = () => {
        if (!id)
            return;
        if (st.orders[id])
            return setErr('Cette table a une commande ouverte : encaissez-la ou déplacez-la d’abord.');
        saveFloor(f => { f.tables = f.tables.filter(x => x.id !== id); }, 'Table supprimée · ' + id);
        toast('Table ' + id + ' supprimée');
        onClose();
    };
    return (_jsxs(Sheet, { title: id ? 'Table ' + id : 'Nouvelle table', onClose: onClose, width: "narrow", foot: _jsxs(_Fragment, { children: [id && !busy && _jsx(Btn, { variant: "danger-ghost", size: "lg", icon: "delete", onClick: remove, children: "Supprimer" }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "primary", size: "lg", onClick: save, children: id ? 'Enregistrer' : 'Ajouter la table' })] }), children: [_jsxs("div", { className: "grid-2", children: [_jsx(Field, { label: "Nom", hint: id ? 'Ne change pas' : undefined, children: _jsx(TextInput, { value: tid, readOnly: !!id, autoFocus: !id, placeholder: "ex. T11", onChange: e => { setTid(e.target.value.toUpperCase()); setErr(''); } }) }), _jsx(Field, { label: "Places", children: _jsx(TextInput, { value: seats, inputMode: "numeric", placeholder: "Places", onChange: e => { setSeats(e.target.value.replace(/\D/g, '')); setErr(''); } }) })] }), _jsx(Field, { label: "Zone", children: _jsx("div", { className: "chips", children: fl.zones.map(x => _jsx(Chip, { size: "sm", on: z === x.id, onClick: () => { setZ(x.id); setErr(''); }, children: x.name }, x.id)) }) }), _jsx(Field, { label: "Forme sur le plan", children: _jsx("div", { className: "chips", children: SHAPE_NAMES.map(([k, l]) => _jsxs(Chip, { size: "sm", on: shape === k, onClick: () => setShape(k), children: [_jsx("span", { className: cx('shape-ic', k) }), l] }, k)) }) }), id && _jsxs("span", { className: "faint small", children: [_jsx(Icon, { name: "info", size: 16 }), " Pour renommer une table, supprimez-la et cr\u00E9ez-en une autre.", busy ? ' Elle a une commande ouverte : elle ne peut pas être supprimée.' : ''] }), err && _jsx(ErrorLine, { children: err })] }));
}
function ZoneSheet({ id, onClose }) {
    const st = useAppState();
    const fl = st.floor || { zones: [], tables: [] };
    const z = id ? fl.zones.find(x => x.id === id) || null : null;
    const [name, setName] = useState(z?.name || '');
    const [err, setErr] = useState('');
    const used = !!id && fl.tables.some(t => t.zone === id);
    const save = () => {
        const n = name.trim().replace(/\s+/g, ' ');
        if (!n)
            return setErr('Indiquez le nom de la zone.');
        if (fl.zones.some(x => x.id !== id && x.name.toLowerCase() === n.toLowerCase()))
            return setErr('Une zone porte déjà ce nom.');
        let nid = id;
        if (!nid) {
            const b = slug(n, 16) || 'zone';
            nid = b;
            let k = 2;
            while (fl.zones.some(x => x.id === nid)) {
                nid = b + '_' + k;
                k += 1;
            }
        }
        const fid = nid;
        saveFloor(f => { const x = f.zones.find(y => y.id === fid); if (x)
            x.name = n;
        else
            f.zones.push({ id: fid, name: n }); }, (id ? 'Zone renommée · ' : 'Zone créée · ') + n);
        lastZone = fid;
        toast('Zone ' + n + (id ? ' renommée' : ' créée'));
        onClose();
    };
    const remove = () => {
        if (!id || used)
            return;
        saveFloor(f => { f.zones = f.zones.filter(x => x.id !== id); }, 'Zone supprimée · ' + name);
        toast('Zone ' + name + ' supprimée');
        onClose();
    };
    return (_jsxs(Sheet, { title: id ? 'Renommer la zone' : 'Nouvelle zone', onClose: onClose, width: "narrow", foot: _jsxs(_Fragment, { children: [id && !used && _jsx(Btn, { variant: "danger-ghost", size: "lg", icon: "delete", onClick: remove, children: "Supprimer" }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "primary", size: "lg", onClick: save, children: id ? 'Enregistrer' : 'Créer la zone' })] }), children: [_jsx(Field, { label: "Nom", hint: used ? 'Une zone qui a des tables ne peut pas être supprimée' : undefined, children: _jsx(TextInput, { value: name, autoFocus: true, placeholder: "ex. Terrasse", onChange: e => { setName(e.target.value); setErr(''); }, onKeyDown: e => { if (e.key === 'Enter')
                        save(); } }) }), err && _jsx(ErrorLine, { children: err })] }));
}
