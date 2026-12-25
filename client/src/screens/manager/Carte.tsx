// Menu: categories (each sent to the kitchen or the bar), dishes and drinks with options, sizes and photos.
import { useRef, useState } from 'react';
import { useAppState } from '../../lib/hooks';
import { fmt, money, slug } from '../../lib/format';
import { itemOut, outLabel } from '../../lib/soldout';
import { toast } from '../../lib/toast';
import type { Dest, Group } from '../../lib/types';
import { Btn, Chip, Empty, ErrorLine, Field, FitPhoto, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import { DEFAULT_LATE } from '../../lib/times';
import { saveCarte } from './actions';
import { RecipeEditor, ingsToRows, rowsToIngs, type RecipeDraft } from './Recipe';
import { readRecipe, type Ing } from '../../lib/stock';

export function Carte() {
  const st = useAppState();
  const [ccat, setCcat] = useState<string | null>(null);
  const [dish, setDish] = useState<{ id: string | null } | null>(null);
  const [cat, setCat] = useState<{ id: string | null } | null>(null);
  const cats = st.carte.cats, items = st.carte.items.filter(i => !i.removed);
  const sel = cats.find(c => c.id === ccat) || cats[0] || null;
  const list = sel ? items.filter(i => i.cat === sel.id) : [];
  const cu = sel?.dest !== 'bar';

  return (
    <div className="carte">
      <aside className="card carte-cats">
        <div className="carte-cats-head"><span className="section-label">Catégories</span><span className="faint small tnum">{cats.length}</span></div>
        {(['cuisine', 'bar'] as Dest[]).map(d => {
          const cs = cats.filter(c => (c.dest === 'bar' ? 'bar' : 'cuisine') === d);
          return (
            <div key={d} className="carte-dest">
              <span className={cx('carte-dest-name', d)}><i className={cx('dot', d === 'bar' ? 'bar' : 'cui')} />{d === 'bar' ? 'Bar' : 'Cuisine'}</span>
              {cs.map(c => (
                <button key={c.id} type="button" className={cx('carte-cat', sel?.id === c.id && 'on')} onClick={() => setCcat(c.id)}>
                  <span className="grow ellipsis">{c.name}</span><span className="faint tnum">{items.filter(i => i.cat === c.id).length}</span>
                </button>
              ))}
              {!cs.length && <span className="faint small carte-none">Aucune catégorie {d === 'bar' ? 'au bar' : 'en cuisine'}</span>}
            </div>
          );
        })}
        <button type="button" className="carte-add" onClick={() => setCat({ id: null })}><Icon name="add" />Nouvelle catégorie</button>
      </aside>
      <section className="carte-main">
        {sel ? (
          <>
            <div className="carte-head">
              <div className="grow">
                <h2>{sel.name}</h2>
                <span className="carte-head-meta">
                  <span className={cx('pill', cu ? 'cui' : 'bar')}><Icon name={cu ? 'skillet' : 'local_bar'} />{cu ? 'Part en cuisine' : 'Part au bar'}</span>
                  <span className="muted small">{list.length} article{list.length > 1 ? 's' : ''} · {list.filter(i => i.active === false).length} masqué{list.filter(i => i.active === false).length > 1 ? 's' : ''}</span>
                </span>
              </div>
              <Btn variant="outline" size="md" icon="edit" onClick={() => setCat({ id: sel.id })}>Modifier</Btn>
              <Btn variant="primary" size="md" icon="add" onClick={() => setDish({ id: null })}>Nouveau plat ou boisson</Btn>
            </div>
            {list.length ? (
              <div className="dish-grid">
                {list.map(it => {
                  const vg = it.groups.find(g => g.variant), price = vg ? Math.min(...vg.choices.map(c => c[1])) : it.price, off = it.active === false;
                  return (
                    <button key={it.id} type="button" className={cx('dish', off && 'off')} onClick={() => setDish({ id: it.id })}>
                      {it.photo ? <FitPhoto className="dish-photo" src={it.photo} /> : <span className={cx('dish-photo', cu ? 'ph cui' : 'ph bar')}><span className="dish-ph-ic"><Icon name={cu ? 'restaurant' : 'local_bar'} /></span></span>}
                      <span className="dish-body">
                        <b className="ellipsis">{it.name}</b>
                        <span className="muted small ellipsis">{it.groups.length ? it.groups.map(g => g.label + ' (' + g.choices.length + ')').join(' · ') : 'Sans option'}</span>
                        <span className="dish-foot">
                          <b className="tnum">{(vg ? 'dès ' : '') + money(price)}</b>
                          {(() => { const so = itemOut(st.menu, it.id); return <span className={cx('pill', off ? 'gray' : so ? (so.until ? 'warn' : 'bad') : 'ok')}>{off ? 'Masqué' : so ? outLabel(so) : 'En vente'}</span>; })()}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : <div className="card"><Empty icon="restaurant_menu" title="Aucun article dans cette catégorie" action={<Btn variant="primary" size="md" icon="add" onClick={() => setDish({ id: null })}>Ajouter le premier article</Btn>}>Ajoutez un plat ou une boisson : il apparaît tout de suite sur les tablettes.</Empty></div>}
          </>
        ) : (
          <div className="card"><Empty icon="restaurant_menu" title="Votre carte est vide" action={<Btn variant="primary" size="md" icon="add" onClick={() => setCat({ id: null })}>Créer une catégorie</Btn>}>Commencez par une catégorie, par exemple « Grillades » en cuisine ou « Bières » au bar, puis ajoutez-y vos plats et boissons.</Empty></div>
        )}
      </section>
      {dish && <DishSheet id={dish.id} defaultCat={sel?.id || cats[0]?.id || ''} onClose={() => setDish(null)} onSaved={c => setCcat(c)} />}
      {cat && <CatSheet id={cat.id} onClose={() => setCat(null)} onSaved={id => setCcat(id)} />}
    </div>
  );
}

/** a choice: label, price, and a key that stays with it while editing (its fiche technique is filed under it) */
type ChoiceDraft = [string, string, string];
type GroupDraft = { label: string; req: boolean; multi: boolean; variant: boolean; choices: ChoiceDraft[] };
let ck = 0;
const ckey = () => 'c' + (ck += 1);
const num = (x: string) => parseFloat(String(x || '').replace(',', '.').replace(/\s/g, '')) || 0;

function DishSheet({ id, defaultCat, onClose, onSaved }: { id: string | null; defaultCat: string; onClose: () => void; onSaved: (cat: string) => void }) {
  const st = useAppState();
  const it = id ? st.carte.items.find(i => i.id === id) || null : null;
  const [name, setName] = useState(it?.name || '');
  const [catId, setCatId] = useState(it?.cat || defaultCat);
  const [price, setPrice] = useState(it ? String(it.price) : '');
  const [active, setActive] = useState(it ? it.active !== false : true);
  const [photo, setPhoto] = useState(it?.photo || '');
  const [desc, setDesc] = useState(it?.desc || '');
  const [groups, setGroups] = useState<GroupDraft[]>(() => (it?.groups || []).map(g => ({ label: g.label, req: !!g.req, multi: !!g.multi, variant: !!g.variant, choices: g.choices.map(c => [c[0], String(c[1]), ckey()] as ChoiceDraft) })));
  const [recipe, setRecipe] = useState<RecipeDraft>(() => {
    const r = readRecipe(it?.recipe), d: RecipeDraft = { base: ingsToRows(r.base) };
    groups.find(g => g.variant)?.choices.forEach(c => { d[c[2]] = ingsToRows(r.v?.[c[0]]); });
    return d;
  });
  const [err, setErr] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const cat = st.carte.cats.find(c => c.id === catId) || st.carte.cats[0];
  const cu = cat?.dest !== 'bar';
  const vg = groups.find(g => g.variant);
  const vPrice = vg ? (() => { const ps = vg.choices.map(c => num(c[1])).filter(x => x > 0); return ps.length ? String(Math.min(...ps)) : ''; })() : price;

  const setG = (gi: number, fn: (g: GroupDraft) => void) => {
    setErr('');
    setGroups(gs => {
      const next = gs.map(g => ({ ...g, choices: g.choices.map(c => [...c] as ChoiceDraft) }));
      fn(next[gi]);
      if (next[gi].variant) next.forEach((g, j) => { if (j !== gi) g.variant = false; });
      return next;
    });
  };

  const onPhoto = (f: File | undefined) => {
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        const w = 360, h = Math.round(img.height * w / img.width), c = document.createElement('canvas');
        c.width = w; c.height = h; c.getContext('2d')!.drawImage(img, 0, 0, w, h);
        setPhoto(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => setErr('Cette image ne peut pas être lue. Essayez une photo JPEG ou PNG.');
      img.src = String(rd.result);
    };
    rd.readAsDataURL(f);
  };

  const save = () => {
    if (!name.trim()) return setErr('Indiquez le nom de l’article.');
    if (!cat) return setErr('Créez d’abord une catégorie.');
    const gs: Group[] = groups.map(g => ({ label: g.label.trim(), req: g.req || g.variant, multi: g.multi && !g.variant, variant: g.variant, choices: g.choices.filter(c => c[0].trim()).map(c => [c[0].trim(), Math.round(num(c[1]))] as [string, number]) }));
    if (gs.some(g => !g.label)) return setErr('Donnez un nom à chaque groupe d’options.');
    if (gs.some(g => !g.choices.length)) return setErr('Chaque groupe d’options doit avoir au moins un choix.');
    const v = gs.find(g => g.variant);
    if (v && v.choices.some(c => !c[1])) return setErr('Indiquez le prix de chaque choix de « ' + v.label + ' ».');
    const p = v ? Math.min(...v.choices.map(c => c[1])) : Math.round(num(price));
    if (!p) return setErr('Indiquez le prix de vente.');
    const lower = name.trim().toLowerCase();
    if (st.carte.items.some(i => !i.removed && i.id !== id && i.name.toLowerCase() === lower)) return setErr('Un article de la carte porte déjà ce nom.');
    // the fiche technique: per size when the size sets the price, else one recipe for every sale
    const vi = groups.findIndex(g => g.variant);
    const rv: Record<string, Ing[]> = {};
    if (vi >= 0) groups[vi].choices.forEach(c => { const ings = rowsToIngs(recipe[c[2]]); if (c[0].trim() && ings.length) rv[c[0].trim()] = ings; });
    const rb = vi >= 0 ? [] : rowsToIngs(recipe.base);
    const rec = { name: name.trim(), cat: cat.id, price: p, groups: gs, active, photo: photo || '', desc: desc.trim(), recipe: rb.length || Object.keys(rv).length ? { base: rb, ...(vi >= 0 ? { v: rv } : {}) } : null };
    const nid = id || (slug(rec.name) || 'article') + '_' + Date.now().toString(36).slice(-4);
    saveCarte(c => {
      const x = c.items.find(i => i.id === nid);
      if (x) Object.assign(x, rec); else c.items.push({ id: nid, ...rec });
    }, (id ? 'Carte modifiée · ' : 'Ajouté à la carte · ') + rec.name);
    onSaved(rec.cat); onClose();
    toast(rec.name + (id ? ' mis à jour' : ' ajouté') + ' · tablettes à jour');
  };
  const remove = () => {
    if (!id) return;
    saveCarte(c => { const x = c.items.find(i => i.id === id); if (!x) return false; x.removed = true; x.active = false; }, 'Retiré de la carte · ' + name);
    onClose(); toast(name + ' retiré de la carte');
  };

  return (
    <Sheet title={id ? 'Modifier · ' + (it?.name || 'article') : 'Nouveau plat ou boisson'} onClose={onClose} width="wide"
      foot={<>
        {id && (confirmDel
          ? <Btn variant="danger" size="lg" icon="delete" onClick={remove}>Confirmer le retrait</Btn>
          : <Btn variant="danger-ghost" size="lg" icon="delete" onClick={() => setConfirmDel(true)}>Retirer de la carte</Btn>)}
        <div className="grow" />
        <Btn variant="outline" size="lg" onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" size="lg" onClick={save}>{id ? 'Enregistrer' : 'Ajouter à la carte'}</Btn>
      </>}>
      <div className="dish-form">
        <div className="dish-form-main">
          <Field label="Nom"><TextInput value={name} onChange={e => { setName(e.target.value); setErr(''); }} placeholder="ex. Poulet DG" autoFocus={!id} /></Field>
          <Field label="Description (facultatif)" hint="Une ligne sous le plat, sur le site internet"><TextInput value={desc} maxLength={140} onChange={e => setDesc(e.target.value)} placeholder="Ex. : braisé au charbon, accompagnement au choix" /></Field>
          <Field label="Prix de vente" hint={vg ? 'Fixé par « ' + (vg.label || 'option') + ' » : le prix le plus bas s’affiche « dès »' : 'Prix TTC affiché sur la tablette'}>
            <div className="input-suffix"><TextInput value={vPrice} inputMode="numeric" readOnly={!!vg} onChange={e => { if (!vg) { setPrice(e.target.value.replace(/[^\d]/g, '')); setErr(''); } }} placeholder="ex. 3500" /><span>F</span></div>
          </Field>
        </div>
        <div className="dish-form-photo">
          {photo ? <FitPhoto className="dish-photo big" src={photo} /> : <span className="dish-photo big"><Icon name="add_a_photo" /></span>}
          <input ref={file} type="file" accept="image/*" hidden onChange={e => { onPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="dish-photo-btns">
            <Btn variant="outline" size="sm" icon="photo_camera" onClick={() => file.current?.click()}>{photo ? 'Changer' : 'Ajouter une photo'}</Btn>
            {photo && <Btn variant="ghost" size="sm" onClick={() => setPhoto('')}>Retirer</Btn>}
          </div>
        </div>
      </div>
      <Field label="Catégorie" hint={cu ? 'Part en cuisine · réglé par la catégorie' : 'Part au bar · réglé par la catégorie'}>
        <div className="chips">{st.carte.cats.map(c => <Chip key={c.id} size="sm" on={c.id === cat?.id} onClick={() => setCatId(c.id)}>{c.name}</Chip>)}</div>
      </Field>
      <button type="button" className={cx('toggle-row', active && 'on')} onClick={() => setActive(!active)} aria-pressed={active}>
        <Icon name={active ? 'toggle_on' : 'toggle_off'} fill={active} />
        <span className="grow"><b>{active ? 'En vente' : 'Masqué'}</b><span className="muted small">{active ? 'Visible sur les tablettes des serveurs' : 'N’apparaît nulle part, sans être supprimé'}</span></span>
      </button>
      <div className="dish-groups">
        <div className="kv"><span className="section-label">Options</span><span className="faint small">Taille, accompagnement, cuisson…</span></div>
        {groups.map((g, gi) => (
          <div key={gi} className="dish-group">
            <div className="dish-group-head">
              <TextInput size="sm" value={g.label} onChange={e => { const v = e.target.value; setG(gi, x => { x.label = v; }); }} placeholder="Nom du groupe, ex. Taille" />
              <button type="button" className="icon-btn plain" aria-label="Supprimer le groupe" onClick={() => setGroups(gs => gs.filter((_, j) => j !== gi))}><Icon name="delete" /></button>
            </div>
            <div className="chips">
              {([['req', 'Obligatoire'], ['multi', 'Plusieurs choix'], ['variant', 'Fixe le prix']] as const).map(([k, l]) => (
                <Chip key={k} size="sm" on={!!g[k]} onClick={() => setG(gi, x => { x[k] = !x[k]; if (k === 'variant' && x.variant) { x.req = true; x.multi = false; } if (k === 'multi' && x.multi) x.variant = false; })}>{l}</Chip>
              ))}
            </div>
            {g.choices.map((c, ci) => (
              <div key={ci} className="dish-choice">
                <TextInput size="sm" value={c[0]} onChange={e => { const v = e.target.value; setG(gi, x => { x.choices[ci][0] = v; }); }} placeholder="Choix" />
                <div className="input-suffix sm"><TextInput size="sm" value={c[1]} inputMode="numeric" onChange={e => { const v = e.target.value.replace(/[^\d]/g, ''); setG(gi, x => { x.choices[ci][1] = v; }); }} placeholder={g.variant ? 'Prix' : 'Supplément'} /><span>F</span></div>
                <button type="button" className="icon-btn plain" aria-label="Supprimer le choix" onClick={() => setG(gi, x => { x.choices.splice(ci, 1); })}><Icon name="close" /></button>
              </div>
            ))}
            <Btn variant="ghost" size="sm" icon="add" onClick={() => setG(gi, x => { x.choices.push(['', '', ckey()]); })}>Ajouter un choix</Btn>
          </div>
        ))}
        <Btn variant="soft" size="md" icon="add" onClick={() => setGroups(gs => gs.concat([{ label: '', req: false, multi: false, variant: false, choices: [['', '', ckey()], ['', '', ckey()]] }]))}>Ajouter un groupe d’options</Btn>
        {vg && <span className="faint small">Avec « Fixe le prix », chaque choix a son propre prix (ex. Petit 1 000 F, Grand 1 500 F). Sinon le montant indiqué s’ajoute au prix de base.</span>}
      </div>
      <RecipeEditor variants={vg ? vg.choices.map(c => ({ key: c[2], label: c[0].trim(), price: num(c[1]) })) : null} base={num(price)} value={recipe} onChange={setRecipe} dest={cu ? 'cuisine' : 'bar'} />
      {err && <ErrorLine>{err}</ErrorLine>}
      {!vg && groups.some(g => g.choices.some(c => num(c[1]) > 0)) && <span className="faint small">Les suppléments s’ajoutent au prix de base de {fmt(num(price))} F.</span>}
    </Sheet>
  );
}

function CatSheet({ id, onClose, onSaved }: { id: string | null; onClose: () => void; onSaved: (id: string | null) => void }) {
  const st = useAppState();
  const c = id ? st.carte.cats.find(x => x.id === id) || null : null;
  const [name, setName] = useState(c?.name || '');
  const [dest, setDest] = useState<Dest>(c?.dest === 'bar' ? 'bar' : 'cuisine');
  const [late, setLate] = useState(c?.late ? String(c.late) : '');
  const [err, setErr] = useState('');
  const used = id ? st.carte.items.filter(i => i.cat === id && !i.removed).length : 0;
  const save = () => {
    const n = name.trim();
    if (!n) return setErr('Indiquez le nom de la catégorie.');
    if (st.carte.cats.some(x => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) return setErr('Une catégorie porte déjà ce nom.');
    const lim = late ? Number(late) : 0;
    if (late && (lim < 1 || lim > 180)) return setErr('La limite de temps doit être entre 1 et 180 minutes.');
    const nid = id || (slug(n, 16) || 'cat') + '_' + Date.now().toString(36).slice(-3);
    saveCarte((ct, d) => {
      let k = ct.cats.find(x => x.id === nid);
      if (k) { k.name = n; k.dest = dest; } else { k = { id: nid, name: n, dest }; ct.cats.push(k); }
      if (lim) k.late = lim; else delete k.late;
      // drafts not yet sent follow the category to its new screen
      for (const o of Object.values(d.orders)) for (const l of o.lines) { const it = ct.items.find(i => i.id === l.id); if (it && it.cat === nid && l.status === 'draft') l.dest = dest; }
    }, (id ? 'Catégorie modifiée · ' : 'Catégorie créée · ') + n);
    onSaved(nid); onClose();
    toast(n + ' · commandes envoyées ' + (dest === 'bar' ? 'au bar' : 'en cuisine'));
  };
  const remove = () => {
    if (!id || used) return;
    saveCarte(ct => { ct.cats = ct.cats.filter(x => x.id !== id); }, 'Catégorie supprimée · ' + name);
    onSaved(null); onClose(); toast('Catégorie ' + name + ' supprimée');
  };
  return (
    <Sheet title={id ? 'Modifier · ' + (c?.name || '') : 'Nouvelle catégorie'} onClose={onClose} width="narrow"
      foot={<>
        {id && !used && <Btn variant="danger-ghost" size="lg" icon="delete" onClick={remove}>Supprimer</Btn>}
        <div className="grow" />
        <Btn variant="primary" size="lg" onClick={save}>{id ? 'Enregistrer' : 'Créer la catégorie'}</Btn>
      </>}>
      <Field label="Nom"><TextInput value={name} onChange={e => { setName(e.target.value); setErr(''); }} placeholder="ex. Brochettes" autoFocus onKeyDown={e => { if (e.key === 'Enter') save(); }} /></Field>
      <Field label="Les commandes partent" hint={id && used ? used + ' article' + (used > 1 ? 's' : '') + ' dans cette catégorie' : undefined}>
        <Seg block value={dest} onChange={setDest} options={[['cuisine', <><Icon name="skillet" />En cuisine</>], ['bar', <><Icon name="local_bar" />Au bar</>]]} />
      </Field>
      <Field label="En retard après (minutes)" hint={'Vide : ' + DEFAULT_LATE[dest] + ' minutes. La minuterie passe au rouge à cette limite. Elle sert aussi à la page Temps de service.'}>
        <TextInput value={late} inputMode="numeric" placeholder={String(DEFAULT_LATE[dest])} onChange={e => { setLate(e.target.value.replace(/\D/g, '').slice(0, 3)); setErr(''); }} />
      </Field>
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}
