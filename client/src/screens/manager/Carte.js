import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Menu: categories (each sent to the kitchen or the bar), dishes and drinks with options, sizes and photos.
import { useRef, useState } from 'react';
import { useAppState } from '../../lib/hooks';
import { fmt, money, slug } from '../../lib/format';
import { toast } from '../../lib/toast';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import { saveCarte } from './actions';
export function Carte() {
    const st = useAppState();
    const [ccat, setCcat] = useState(null);
    const [dish, setDish] = useState(null);
    const [cat, setCat] = useState(null);
    const cats = st.carte.cats, items = st.carte.items.filter(i => !i.removed);
    const sel = cats.find(c => c.id === ccat) || cats[0] || null;
    const list = sel ? items.filter(i => i.cat === sel.id) : [];
    const cu = sel?.dest !== 'bar';
    return (_jsxs("div", { className: "carte", children: [_jsxs("aside", { className: "card carte-cats", children: [_jsxs("div", { className: "carte-cats-head", children: [_jsx("span", { className: "section-label", children: "Cat\u00E9gories" }), _jsx(Btn, { variant: "soft", size: "sm", icon: "add", onClick: () => setCat({ id: null }), children: "Nouvelle cat\u00E9gorie" })] }), ['cuisine', 'bar'].map(d => {
                        const cs = cats.filter(c => (c.dest === 'bar' ? 'bar' : 'cuisine') === d);
                        return (_jsxs("div", { className: "carte-dest", children: [_jsxs("span", { className: cx('carte-dest-name', d), children: [_jsx("i", { className: cx('dot', d === 'bar' ? 'bar' : 'cui') }), d === 'bar' ? 'Bar' : 'Cuisine'] }), cs.map(c => (_jsxs("button", { type: "button", className: cx('carte-cat', sel?.id === c.id && 'on'), onClick: () => setCcat(c.id), children: [_jsx("span", { className: "grow ellipsis", children: c.name }), _jsx("span", { className: "faint tnum", children: items.filter(i => i.cat === c.id).length })] }, c.id))), !cs.length && _jsx("span", { className: "faint small carte-none", children: "Aucune cat\u00E9gorie" })] }, d));
                    })] }), _jsx("section", { className: "carte-main", children: sel ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "carte-head", children: [_jsxs("div", { className: "grow", children: [_jsx("h2", { children: sel.name }), _jsxs("span", { className: "carte-head-meta", children: [_jsxs("span", { className: cx('pill', cu ? 'cui' : 'bar'), children: [_jsx(Icon, { name: cu ? 'skillet' : 'local_bar' }), cu ? 'Part en cuisine' : 'Part au bar'] }), _jsxs("span", { className: "muted small", children: [list.length, " article", list.length > 1 ? 's' : '', " \u00B7 ", list.filter(i => i.active === false).length, " masqu\u00E9", list.filter(i => i.active === false).length > 1 ? 's' : ''] })] })] }), _jsx(Btn, { variant: "outline", size: "md", icon: "edit", onClick: () => setCat({ id: sel.id }), children: "Modifier" }), _jsx(Btn, { variant: "primary", size: "md", icon: "add", onClick: () => setDish({ id: null }), children: "Nouveau plat ou boisson" })] }), list.length ? (_jsx("div", { className: "dish-grid", children: list.map(it => {
                                const vg = it.groups.find(g => g.variant), price = vg ? Math.min(...vg.choices.map(c => c[1])) : it.price, off = it.active === false;
                                return (_jsxs("button", { type: "button", className: cx('dish', off && 'off'), onClick: () => setDish({ id: it.id }), children: [_jsx("span", { className: "dish-photo", style: it.photo ? { backgroundImage: 'url("' + it.photo + '")' } : undefined, children: !it.photo && _jsx(Icon, { name: cu ? 'restaurant' : 'local_bar' }) }), _jsxs("span", { className: "dish-body", children: [_jsx("b", { className: "ellipsis", children: it.name }), _jsx("span", { className: "muted small ellipsis", children: it.groups.length ? it.groups.map(g => g.label + ' (' + g.choices.length + ')').join(' · ') : 'Sans option' }), _jsxs("span", { className: "dish-foot", children: [_jsx("b", { className: "tnum", children: (vg ? 'dès ' : '') + money(price) }), _jsx("span", { className: cx('pill', off ? 'gray' : st.menu[it.id]?.out ? 'bad' : 'ok'), children: off ? 'Masqué' : st.menu[it.id]?.out ? 'Épuisé' : 'En vente' })] })] })] }, it.id));
                            }) })) : _jsx("div", { className: "card", children: _jsx(Empty, { icon: "restaurant_menu", children: "Aucun article dans cette cat\u00E9gorie." }) })] })) : (_jsx("div", { className: "card", children: _jsx(Empty, { icon: "restaurant_menu", children: "Commencez par cr\u00E9er une cat\u00E9gorie, par exemple \u00AB Grillades \u00BB en cuisine ou \u00AB Bi\u00E8res \u00BB au bar." }) })) }), dish && _jsx(DishSheet, { id: dish.id, defaultCat: sel?.id || cats[0]?.id || '', onClose: () => setDish(null), onSaved: c => setCcat(c) }), cat && _jsx(CatSheet, { id: cat.id, onClose: () => setCat(null), onSaved: id => setCcat(id) })] }));
}
const num = (x) => parseFloat(String(x || '').replace(',', '.').replace(/\s/g, '')) || 0;
function DishSheet({ id, defaultCat, onClose, onSaved }) {
    const st = useAppState();
    const it = id ? st.carte.items.find(i => i.id === id) || null : null;
    const [name, setName] = useState(it?.name || '');
    const [catId, setCatId] = useState(it?.cat || defaultCat);
    const [price, setPrice] = useState(it ? String(it.price) : '');
    const [active, setActive] = useState(it ? it.active !== false : true);
    const [photo, setPhoto] = useState(it?.photo || '');
    const [groups, setGroups] = useState(() => (it?.groups || []).map(g => ({ label: g.label, req: !!g.req, multi: !!g.multi, variant: !!g.variant, choices: g.choices.map(c => [c[0], String(c[1])]) })));
    const [err, setErr] = useState('');
    const [confirmDel, setConfirmDel] = useState(false);
    const file = useRef(null);
    const cat = st.carte.cats.find(c => c.id === catId) || st.carte.cats[0];
    const cu = cat?.dest !== 'bar';
    const vg = groups.find(g => g.variant);
    const vPrice = vg ? (() => { const ps = vg.choices.map(c => num(c[1])).filter(x => x > 0); return ps.length ? String(Math.min(...ps)) : ''; })() : price;
    const setG = (gi, fn) => {
        setErr('');
        setGroups(gs => {
            const next = gs.map(g => ({ ...g, choices: g.choices.map(c => [...c]) }));
            fn(next[gi]);
            if (next[gi].variant)
                next.forEach((g, j) => { if (j !== gi)
                    g.variant = false; });
            return next;
        });
    };
    const onPhoto = (f) => {
        if (!f)
            return;
        const rd = new FileReader();
        rd.onload = () => {
            const img = new Image();
            img.onload = () => {
                const w = 360, h = Math.round(img.height * w / img.width), c = document.createElement('canvas');
                c.width = w;
                c.height = h;
                c.getContext('2d').drawImage(img, 0, 0, w, h);
                setPhoto(c.toDataURL('image/jpeg', 0.72));
            };
            img.onerror = () => setErr('Cette image ne peut pas être lue. Essayez une photo JPEG ou PNG.');
            img.src = String(rd.result);
        };
        rd.readAsDataURL(f);
    };
    const save = () => {
        if (!name.trim())
            return setErr('Indiquez le nom de l’article.');
        if (!cat)
            return setErr('Créez d’abord une catégorie.');
        const gs = groups.map(g => ({ label: g.label.trim(), req: g.req || g.variant, multi: g.multi && !g.variant, variant: g.variant, choices: g.choices.filter(c => c[0].trim()).map(c => [c[0].trim(), Math.round(num(c[1]))]) }));
        if (gs.some(g => !g.label))
            return setErr('Donnez un nom à chaque groupe d’options.');
        if (gs.some(g => !g.choices.length))
            return setErr('Chaque groupe d’options doit avoir au moins un choix.');
        const v = gs.find(g => g.variant);
        if (v && v.choices.some(c => !c[1]))
            return setErr('Indiquez le prix de chaque choix de « ' + v.label + ' ».');
        const p = v ? Math.min(...v.choices.map(c => c[1])) : Math.round(num(price));
        if (!p)
            return setErr('Indiquez le prix de vente.');
        const lower = name.trim().toLowerCase();
        if (st.carte.items.some(i => !i.removed && i.id !== id && i.name.toLowerCase() === lower))
            return setErr('Un article de la carte porte déjà ce nom.');
        const rec = { name: name.trim(), cat: cat.id, price: p, groups: gs, active, photo: photo || '' };
        const nid = id || (slug(rec.name) || 'article') + '_' + Date.now().toString(36).slice(-4);
        saveCarte(c => {
            const x = c.items.find(i => i.id === nid);
            if (x)
                Object.assign(x, rec);
            else
                c.items.push({ id: nid, ...rec });
        }, (id ? 'Carte modifiée · ' : 'Ajouté à la carte · ') + rec.name);
        onSaved(rec.cat);
        onClose();
        toast(rec.name + (id ? ' mis à jour' : ' ajouté') + ' · tablettes à jour');
    };
    const remove = () => {
        if (!id)
            return;
        saveCarte(c => { const x = c.items.find(i => i.id === id); if (!x)
            return false; x.removed = true; x.active = false; }, 'Retiré de la carte · ' + name);
        onClose();
        toast(name + ' retiré de la carte');
    };
    return (_jsxs(Sheet, { title: id ? 'Modifier · ' + (it?.name || 'article') : 'Nouveau plat ou boisson', onClose: onClose, width: "wide", foot: _jsxs(_Fragment, { children: [id && (confirmDel
                    ? _jsx(Btn, { variant: "danger", size: "lg", icon: "delete", onClick: remove, children: "Confirmer le retrait" })
                    : _jsx(Btn, { variant: "danger-ghost", size: "lg", icon: "delete", onClick: () => setConfirmDel(true), children: "Retirer de la carte" })), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "outline", size: "lg", onClick: onClose, children: "Annuler" }), _jsx(Btn, { variant: "primary", size: "lg", onClick: save, children: id ? 'Enregistrer' : 'Ajouter à la carte' })] }), children: [_jsxs("div", { className: "dish-form", children: [_jsxs("div", { className: "dish-form-main", children: [_jsx(Field, { label: "Nom", children: _jsx(TextInput, { value: name, onChange: e => { setName(e.target.value); setErr(''); }, placeholder: "ex. Poulet DG", autoFocus: !id }) }), _jsx(Field, { label: "Prix de vente", hint: vg ? 'Fixé par « ' + (vg.label || 'option') + ' » : le prix le plus bas s’affiche « dès »' : 'Prix TTC affiché sur la tablette', children: _jsxs("div", { className: "input-suffix", children: [_jsx(TextInput, { value: vPrice, inputMode: "numeric", readOnly: !!vg, onChange: e => { if (!vg) {
                                                setPrice(e.target.value.replace(/[^\d]/g, ''));
                                                setErr('');
                                            } }, placeholder: "ex. 3500" }), _jsx("span", { children: "F" })] }) })] }), _jsxs("div", { className: "dish-form-photo", children: [_jsx("span", { className: "dish-photo big", style: photo ? { backgroundImage: 'url("' + photo + '")' } : undefined, children: !photo && _jsx(Icon, { name: "add_a_photo" }) }), _jsx("input", { ref: file, type: "file", accept: "image/*", hidden: true, onChange: e => { onPhoto(e.target.files?.[0]); e.target.value = ''; } }), _jsxs("div", { className: "dish-photo-btns", children: [_jsx(Btn, { variant: "outline", size: "sm", icon: "photo_camera", onClick: () => file.current?.click(), children: photo ? 'Changer' : 'Ajouter une photo' }), photo && _jsx(Btn, { variant: "ghost", size: "sm", onClick: () => setPhoto(''), children: "Retirer" })] })] })] }), _jsx(Field, { label: "Cat\u00E9gorie", hint: cu ? 'Part en cuisine · réglé par la catégorie' : 'Part au bar · réglé par la catégorie', children: _jsx("div", { className: "chips", children: st.carte.cats.map(c => _jsx(Chip, { size: "sm", on: c.id === cat?.id, onClick: () => setCatId(c.id), children: c.name }, c.id)) }) }), _jsxs("button", { type: "button", className: cx('toggle-row', active && 'on'), onClick: () => setActive(!active), "aria-pressed": active, children: [_jsx(Icon, { name: active ? 'toggle_on' : 'toggle_off', fill: active }), _jsxs("span", { className: "grow", children: [_jsx("b", { children: active ? 'En vente' : 'Masqué' }), _jsx("span", { className: "muted small", children: active ? 'Visible sur les tablettes des serveurs' : 'N’apparaît nulle part, sans être supprimé' })] })] }), _jsxs("div", { className: "dish-groups", children: [_jsxs("div", { className: "kv", children: [_jsx("span", { className: "section-label", children: "Options" }), _jsx("span", { className: "faint small", children: "Taille, accompagnement, cuisson\u2026" })] }), groups.map((g, gi) => (_jsxs("div", { className: "dish-group", children: [_jsxs("div", { className: "dish-group-head", children: [_jsx(TextInput, { size: "sm", value: g.label, onChange: e => { const v = e.target.value; setG(gi, x => { x.label = v; }); }, placeholder: "Nom du groupe, ex. Taille" }), _jsx("button", { type: "button", className: "icon-btn plain", "aria-label": "Supprimer le groupe", onClick: () => setGroups(gs => gs.filter((_, j) => j !== gi)), children: _jsx(Icon, { name: "delete" }) })] }), _jsx("div", { className: "chips", children: [['req', 'Obligatoire'], ['multi', 'Plusieurs choix'], ['variant', 'Fixe le prix']].map(([k, l]) => (_jsx(Chip, { size: "sm", on: !!g[k], onClick: () => setG(gi, x => { x[k] = !x[k]; if (k === 'variant' && x.variant) {
                                        x.req = true;
                                        x.multi = false;
                                    } if (k === 'multi' && x.multi)
                                        x.variant = false; }), children: l }, k))) }), g.choices.map((c, ci) => (_jsxs("div", { className: "dish-choice", children: [_jsx(TextInput, { size: "sm", value: c[0], onChange: e => { const v = e.target.value; setG(gi, x => { x.choices[ci][0] = v; }); }, placeholder: "Choix" }), _jsxs("div", { className: "input-suffix sm", children: [_jsx(TextInput, { size: "sm", value: c[1], inputMode: "numeric", onChange: e => { const v = e.target.value.replace(/[^\d]/g, ''); setG(gi, x => { x.choices[ci][1] = v; }); }, placeholder: g.variant ? 'Prix' : 'Supplément' }), _jsx("span", { children: "F" })] }), _jsx("button", { type: "button", className: "icon-btn plain", "aria-label": "Supprimer le choix", onClick: () => setG(gi, x => { x.choices.splice(ci, 1); }), children: _jsx(Icon, { name: "close" }) })] }, ci))), _jsx(Btn, { variant: "ghost", size: "sm", icon: "add", onClick: () => setG(gi, x => { x.choices.push(['', '']); }), children: "Ajouter un choix" })] }, gi))), _jsx(Btn, { variant: "soft", size: "md", icon: "add", onClick: () => setGroups(gs => gs.concat([{ label: '', req: false, multi: false, variant: false, choices: [['', ''], ['', '']] }])), children: "Ajouter un groupe d\u2019options" }), vg && _jsx("span", { className: "faint small", children: "Avec \u00AB Fixe le prix \u00BB, chaque choix a son propre prix (ex. Petit 1 000 F, Grand 1 500 F). Sinon le montant indiqu\u00E9 s\u2019ajoute au prix de base." })] }), err && _jsx(ErrorLine, { children: err }), !vg && groups.some(g => g.choices.some(c => num(c[1]) > 0)) && _jsxs("span", { className: "faint small", children: ["Les suppl\u00E9ments s\u2019ajoutent au prix de base de ", fmt(num(price)), " F."] })] }));
}
function CatSheet({ id, onClose, onSaved }) {
    const st = useAppState();
    const c = id ? st.carte.cats.find(x => x.id === id) || null : null;
    const [name, setName] = useState(c?.name || '');
    const [dest, setDest] = useState(c?.dest === 'bar' ? 'bar' : 'cuisine');
    const [err, setErr] = useState('');
    const used = id ? st.carte.items.filter(i => i.cat === id && !i.removed).length : 0;
    const save = () => {
        const n = name.trim();
        if (!n)
            return setErr('Indiquez le nom de la catégorie.');
        if (st.carte.cats.some(x => x.id !== id && x.name.toLowerCase() === n.toLowerCase()))
            return setErr('Une catégorie porte déjà ce nom.');
        const nid = id || (slug(n, 16) || 'cat') + '_' + Date.now().toString(36).slice(-3);
        saveCarte((ct, d) => {
            const k = ct.cats.find(x => x.id === nid);
            if (k) {
                k.name = n;
                k.dest = dest;
            }
            else
                ct.cats.push({ id: nid, name: n, dest });
            // drafts not yet sent follow the category to its new screen
            for (const o of Object.values(d.orders))
                for (const l of o.lines) {
                    const it = ct.items.find(i => i.id === l.id);
                    if (it && it.cat === nid && l.status === 'draft')
                        l.dest = dest;
                }
        }, (id ? 'Catégorie modifiée · ' : 'Catégorie créée · ') + n);
        onSaved(nid);
        onClose();
        toast(n + ' · commandes envoyées ' + (dest === 'bar' ? 'au bar' : 'en cuisine'));
    };
    const remove = () => {
        if (!id || used)
            return;
        saveCarte(ct => { ct.cats = ct.cats.filter(x => x.id !== id); }, 'Catégorie supprimée · ' + name);
        onSaved(null);
        onClose();
        toast('Catégorie ' + name + ' supprimée');
    };
    return (_jsxs(Sheet, { title: id ? 'Modifier · ' + (c?.name || '') : 'Nouvelle catégorie', onClose: onClose, width: "narrow", foot: _jsxs(_Fragment, { children: [id && !used && _jsx(Btn, { variant: "danger-ghost", size: "lg", icon: "delete", onClick: remove, children: "Supprimer" }), _jsx("div", { className: "grow" }), _jsx(Btn, { variant: "primary", size: "lg", onClick: save, children: id ? 'Enregistrer' : 'Créer la catégorie' })] }), children: [_jsx(Field, { label: "Nom", children: _jsx(TextInput, { value: name, onChange: e => { setName(e.target.value); setErr(''); }, placeholder: "ex. Brochettes", autoFocus: true, onKeyDown: e => { if (e.key === 'Enter')
                        save(); } }) }), _jsx(Field, { label: "Les commandes partent", hint: id && used ? used + ' article' + (used > 1 ? 's' : '') + ' dans cette catégorie' : undefined, children: _jsx(Seg, { block: true, value: dest, onChange: setDest, options: [['cuisine', _jsxs(_Fragment, { children: [_jsx(Icon, { name: "skillet" }), "En cuisine"] })], ['bar', _jsxs(_Fragment, { children: [_jsx(Icon, { name: "local_bar" }), "Au bar"] })]] }) }), err && _jsx(ErrorLine, { children: err })] }));
}
