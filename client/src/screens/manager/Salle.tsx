// Floor plan: zones and their tables, as the waiters' tablets show them.
import { useRef, useState } from 'react';
import { useAppState, useRefs } from '../../lib/hooks';
import { slug } from '../../lib/format';
import { toast } from '../../lib/toast';
import { SHAPES, layout, type PlacedTable } from '../../lib/refs';
import { useSize } from '../../lib/useSize';
import type { Shape } from '../../lib/types';
import { QrCodesSheet } from './QrCodes';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import { saveFloor } from './actions';

const SHAPE_NAMES: [Shape, string][] = [['square', 'Carrée'], ['round', 'Ronde'], ['rect', 'Rectangle'], ['big', 'Grande']];

export function Salle() {
  const st = useAppState();
  const refs = useRefs();
  const [zone, setZone] = useState<{ id: string | null } | null>(null);
  const [table, setTable] = useState<{ id: string | null; zone?: string } | null>(null);
  const [qr, setQr] = useState(false);
  const [view, setView] = useState<'list' | 'plan'>(() => (sessionStorage.getItem('av-salle-view') === 'plan' ? 'plan' : 'list'));
  const pickView = (v: 'list' | 'plan') => { setView(v); sessionStorage.setItem('av-salle-view', v); };
  const fl = st.floor || { zones: [], tables: [] };
  const zones = fl.zones || [], tables = fl.tables || [];
  const newTable = (z?: string) => { if (!zones.length) return toast('Créez d’abord une zone', true); setTable({ id: null, zone: z }); };

  return (
    <div className="salle">
      <div className="staff-bar">
        <span className="muted">{zones.length} zone{zones.length > 1 ? 's' : ''} · {tables.length} table{tables.length > 1 ? 's' : ''} · {tables.reduce((a, t) => a + (Number(t.seats) || 0), 0)} places</span>
        <div className="row-gap">
          <Btn variant="outline" size="md" icon="qr_code_2" onClick={() => setQr(true)} disabled={!tables.length}>QR codes</Btn>
          {zones.length > 0 && <Seg value={view} onChange={pickView} options={[['list', 'Liste'], ['plan', 'Plan de salle']]} />}
          <Btn variant="outline" size="md" icon="add" onClick={() => setZone({ id: null })}>Nouvelle zone</Btn>
          <Btn variant="primary" size="md" icon="add" onClick={() => newTable()}>Nouvelle table</Btn>
        </div>
      </div>
      {!zones.length && <div className="card"><Empty icon="table_restaurant" title="Aucune zone pour l’instant" action={<Btn variant="primary" size="md" icon="add" onClick={() => setZone({ id: null })}>Créer une zone</Btn>}>Commencez par une zone, par exemple « Salle », « Terrasse » ou « Lounge », puis ajoutez-y vos tables.</Empty></div>}
      {view === 'plan' && zones.length > 0 && <FloorEditor onOpen={id => setTable({ id })} onAdd={z => newTable(z)} onRename={z => setZone({ id: z })} />}
      {view === 'list' && zones.map(z => {
        const ts = tables.filter(t => t.zone === z.id), seats = ts.reduce((a, t) => a + (Number(t.seats) || 0), 0);
        return (
          <section key={z.id} className="card salle-zone">
            <div className="card-head">
              <div><h3>{z.name}</h3><span className="muted small">{ts.length} table{ts.length > 1 ? 's' : ''} · {seats} places</span></div>
              <div className="row-gap">
                <Btn variant="ghost" size="sm" icon="edit" onClick={() => setZone({ id: z.id })}>Renommer</Btn>
                <Btn variant="soft" size="sm" icon="add" onClick={() => newTable(z.id)}>Table</Btn>
              </div>
            </div>
            {ts.length ? (
              <div className="salle-tables">
                {ts.map(t => {
                  const o = st.orders[t.id], shape = (t.shape && SHAPES[t.shape] ? t.shape : 'square') as Shape;
                  return (
                    <button key={t.id} type="button" className={cx('salle-table', o && 'busy')} onClick={() => setTable({ id: t.id })}>
                      <span className={cx('salle-shape', shape)}>{t.id}</span>
                      <span className="grow">
                        <b>{t.seats} place{t.seats > 1 ? 's' : ''}</b>
                        <span className="faint small">{SHAPE_NAMES.find(x => x[0] === shape)?.[1]}</span>
                        <span className={cx('small ellipsis salle-state', o ? 'bill-ink' : 'faint')}>{o ? 'Occupée · ' + (o.w ? refs.person(o.w)?.short || '' : 'sans serveur') : 'Libre'}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : <Empty small icon="table_restaurant" action={<Btn variant="soft" size="sm" icon="add" onClick={() => newTable(z.id)}>Ajouter une table</Btn>}>Aucune table dans cette zone.</Empty>}
          </section>
        );
      })}
      {zone && <ZoneSheet id={zone.id} onClose={() => setZone(null)} />}
      {qr && <QrCodesSheet name={st.settings?.name || 'Au Village'} onClose={() => setQr(false)} />}
      {table && <TableSheet id={table.id} zone={table.zone} onClose={() => setTable(null)} />}
    </div>
  );
}

const GRID = 8;
const snap = (n: number) => Math.max(0, Math.round(n / GRID) * GRID);

/** Plan de salle: the tables of a zone where the tablets draw them; drag one to move it, tap it to edit it. */
function FloorEditor({ onOpen, onAdd, onRename }: { onOpen: (id: string) => void; onAdd: (zone: string) => void; onRename: (zone: string) => void }) {
  const st = useAppState();
  const fl = st.floor || { zones: [], tables: [] };
  const [zid, setZid] = useState(() => fl.zones[0]?.id || '');
  const z = fl.zones.find(x => x.id === zid) || fl.zones[0];
  const placed = layout(fl).tables.filter(t => t.zone === z?.id);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const start = useRef<{ id: string; px: number; py: number; x: number; y: number; moved: boolean } | null>(null);
  const [ref, size] = useSize<HTMLDivElement>();
  const PAD = 120;
  const cw = Math.max(900, ...placed.map(t => t.x + t.w)) + PAD, ch = Math.max(520, ...placed.map(t => t.y + t.h)) + PAD;
  const scale = size.w ? Math.min(1, (size.w - 2) / cw) : 1;
  if (!z) return null;

  const pos = (t: PlacedTable) => (drag && drag.id === t.id ? drag : t);
  const down = (e: React.PointerEvent, t: PlacedTable) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { id: t.id, px: e.clientX, py: e.clientY, x: t.x, y: t.y, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const s0 = start.current;
    if (!s0) return;
    const dx = (e.clientX - s0.px) / scale, dy = (e.clientY - s0.py) / scale;
    if (!s0.moved && Math.hypot(dx, dy) < 6) return;
    s0.moved = true;
    setDrag({ id: s0.id, x: snap(s0.x + dx), y: snap(s0.y + dy) });
  };
  const up = () => {
    const s0 = start.current;
    start.current = null;
    if (!s0) return;
    if (!s0.moved || !drag) { setDrag(null); onOpen(s0.id); return; }
    const d = drag;
    // the first move in a zone also fixes where the others are drawn, so none of them jumps
    const here = Object.fromEntries(placed.map(t => [t.id, { x: t.x, y: t.y }]));
    saveFloor(f => {
      let changed = false;
      for (const t of f.tables) {
        if (t.zone !== z.id) continue;
        const p = t.id === d.id ? { x: d.x, y: d.y } : !Number.isFinite(t.x) || !Number.isFinite(t.y) ? here[t.id] : null;
        if (p && (t.x !== p.x || t.y !== p.y)) { t.x = p.x; t.y = p.y; changed = true; }
      }
      if (!changed) return false;
    }, 'Table ' + d.id + ' déplacée sur le plan · ' + z.name);
    setDrag(null);
  };
  const key = (e: React.KeyboardEvent, t: PlacedTable) => {
    const step = e.shiftKey ? GRID * 4 : GRID;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const here = Object.fromEntries(placed.map(x => [x.id, { x: x.x, y: x.y }]));
    saveFloor(f => {
      for (const x of f.tables) {
        if (x.zone !== z.id) continue;
        if (x.id === t.id) { x.x = Math.max(0, t.x + dx); x.y = Math.max(0, t.y + dy); }
        else if (!Number.isFinite(x.x) || !Number.isFinite(x.y)) { x.x = here[x.id].x; x.y = here[x.id].y; }
      }
    }, 'Table ' + t.id + ' déplacée sur le plan · ' + z.name);
  };
  const tidy = () => {
    saveFloor(f => { for (const t of f.tables) if (t.zone === z.id) { delete t.x; delete t.y; } }, 'Plan rangé en grille · ' + z.name);
    toast('Tables de ' + z.name + ' rangées en grille');
  };

  return (
    <section className="card salle-plan">
      <div className="card-head">
        {fl.zones.length > 1 ? <Seg value={z.id} onChange={setZid} options={fl.zones.map(x => [x.id, x.name] as [string, string])} /> : <h3>{z.name}</h3>}
        <div className="row-gap">
          <Btn variant="ghost" size="sm" icon="edit" onClick={() => onRename(z.id)}>Renommer</Btn>
          <Btn variant="ghost" size="sm" icon="grid_view" onClick={tidy} disabled={!placed.length}>Ranger en grille</Btn>
          <Btn variant="soft" size="sm" icon="add" onClick={() => onAdd(z.id)}>Table</Btn>
        </div>
      </div>
      <p className="salle-plan-hint faint small"><Icon name="pan_tool" size={16} /> Faites glisser une table pour la placer (ou flèches du clavier), touchez-la pour la modifier. Les tablettes affichent le plan tel quel.</p>
      <div className="floor salle-floor" ref={ref}>
        {placed.length ? (
          <div className="floor-inner" style={{ width: cw * scale, height: ch * scale }}>
            <div style={{ width: cw, height: ch, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative' }}>
              {placed.map(t => {
                const p = pos(t), o = st.orders[t.id];
                return (
                  <button key={t.id} type="button" className={cx('tbl', 'edit', (t.shape === 'round' || t.shape === 'big') && 'round', o && 'other', drag?.id === t.id && 'dragging')}
                    style={{ left: p.x, top: p.y, width: t.w, height: t.h }} aria-label={'Table ' + t.id + ', ' + t.seats + ' places : glisser pour déplacer'}
                    onPointerDown={e => down(e, t)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { start.current = null; setDrag(null); }} onKeyDown={e => key(e, t)}>
                    <span className="tbl-id">{t.id}</span>
                    <span className="tbl-sub tnum">{t.seats} places</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : <Empty icon="table_restaurant" action={<Btn variant="soft" size="sm" icon="add" onClick={() => onAdd(z.id)}>Ajouter une table</Btn>}>Aucune table dans cette zone.</Empty>}
      </div>
    </section>
  );
}

let lastZone = '';

function TableSheet({ id, zone, onClose }: { id: string | null; zone?: string; onClose: () => void }) {
  const st = useAppState();
  const fl = st.floor || { zones: [], tables: [] };
  const t = id ? fl.tables.find(x => x.id === id) || null : null;
  const [tid, setTid] = useState(t?.id || '');
  const [seats, setSeats] = useState(String(t ? t.seats : 4));
  const [z, setZ] = useState(t?.zone || zone || (fl.zones.some(x => x.id === lastZone) ? lastZone : fl.zones[0]?.id || ''));
  const [shape, setShape] = useState<Shape>((t?.shape as Shape) || 'square');
  const [err, setErr] = useState('');
  const busy = !!(id && st.orders[id]);

  const save = () => {
    const name = id || tid.trim().toUpperCase().replace(/\s+/g, ''), n = parseInt(seats.replace(/\D/g, ''), 10);
    if (!/^[A-Z0-9]{1,6}$/.test(name)) return setErr('Nom de la table : lettres et chiffres, 6 caractères au plus (ex. T11).');
    if (!id && fl.tables.some(x => x.id === name)) return setErr('Une table porte déjà ce nom.');
    if (!(n >= 1 && n <= 40)) return setErr('Indiquez le nombre de places (1 à 40).');
    const zn = fl.zones.find(x => x.id === z);
    if (!zn) return setErr('Choisissez la zone.');
    saveFloor(f => {
      const x = f.tables.find(y => y.id === name);
      if (x) { if (x.zone !== z) { delete x.x; delete x.y; } Object.assign(x, { zone: z, seats: n, shape }); }
      else f.tables.push({ id: name, zone: z, seats: n, shape });
    }, (id ? 'Table modifiée · ' : 'Table ajoutée · ') + name + ' · ' + zn.name + ' · ' + n + ' places');
    lastZone = z;
    toast('Table ' + name + (id ? ' mise à jour' : ' ajoutée en ' + zn.name) + ' · tablettes à jour');
    onClose();
  };
  const remove = () => {
    if (!id) return;
    if (st.orders[id]) return setErr('Cette table a une commande ouverte : encaissez-la ou déplacez-la d’abord.');
    // the server refuses it too if an order opened on this table meanwhile; its message then shows instead
    saveFloor(f => { f.tables = f.tables.filter(x => x.id !== id); }, 'Table supprimée · ' + id, () => toast('Table ' + id + ' supprimée'));
    onClose();
  };

  return (
    <Sheet title={id ? 'Table ' + id : 'Nouvelle table'} onClose={onClose} width="narrow"
      foot={<>
        {id && !busy && <Btn variant="danger-ghost" size="lg" icon="delete" onClick={remove}>Supprimer</Btn>}
        <div className="grow" />
        <Btn variant="primary" size="lg" onClick={save}>{id ? 'Enregistrer' : 'Ajouter la table'}</Btn>
      </>}>
      <div className="grid-2">
        <Field label="Nom" hint={id ? 'Ne change pas' : undefined}><TextInput value={tid} readOnly={!!id} autoFocus={!id} placeholder="ex. T11" onChange={e => { setTid(e.target.value.toUpperCase()); setErr(''); }} /></Field>
        <Field label="Places"><TextInput value={seats} inputMode="numeric" placeholder="Places" onChange={e => { setSeats(e.target.value.replace(/\D/g, '')); setErr(''); }} /></Field>
      </div>
      <Field label="Zone"><div className="chips">{fl.zones.map(x => <Chip key={x.id} size="sm" on={z === x.id} onClick={() => { setZ(x.id); setErr(''); }}>{x.name}</Chip>)}</div></Field>
      <Field label="Forme sur le plan">
        <div className="chips">{SHAPE_NAMES.map(([k, l]) => <Chip key={k} size="sm" on={shape === k} onClick={() => setShape(k)}><span className={cx('shape-ic', k)} />{l}</Chip>)}</div>
      </Field>
      {id && <span className="faint small"><Icon name="info" size={16} /> Pour renommer une table, supprimez-la et créez-en une autre.{busy ? ' Elle a une commande ouverte : elle ne peut pas être supprimée.' : ''}</span>}
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}

function ZoneSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const st = useAppState();
  const fl = st.floor || { zones: [], tables: [] };
  const z = id ? fl.zones.find(x => x.id === id) || null : null;
  const [name, setName] = useState(z?.name || '');
  const [err, setErr] = useState('');
  const used = !!id && fl.tables.some(t => t.zone === id);
  const save = () => {
    const n = name.trim().replace(/\s+/g, ' ');
    if (!n) return setErr('Indiquez le nom de la zone.');
    if (fl.zones.some(x => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) return setErr('Une zone porte déjà ce nom.');
    let nid = id;
    if (!nid) { const b = slug(n, 16) || 'zone'; nid = b; let k = 2; while (fl.zones.some(x => x.id === nid)) { nid = b + '_' + k; k += 1; } }
    const fid = nid;
    saveFloor(f => { const x = f.zones.find(y => y.id === fid); if (x) x.name = n; else f.zones.push({ id: fid, name: n }); }, (id ? 'Zone renommée · ' : 'Zone créée · ') + n);
    lastZone = fid;
    toast('Zone ' + n + (id ? ' renommée' : ' créée')); onClose();
  };
  const remove = () => {
    if (!id || used) return;
    saveFloor(f => { f.zones = f.zones.filter(x => x.id !== id); }, 'Zone supprimée · ' + name);
    toast('Zone ' + name + ' supprimée'); onClose();
  };
  return (
    <Sheet title={id ? 'Renommer la zone' : 'Nouvelle zone'} onClose={onClose} width="narrow"
      foot={<>
        {id && !used && <Btn variant="danger-ghost" size="lg" icon="delete" onClick={remove}>Supprimer</Btn>}
        <div className="grow" />
        <Btn variant="primary" size="lg" onClick={save}>{id ? 'Enregistrer' : 'Créer la zone'}</Btn>
      </>}>
      <Field label="Nom" hint={used ? 'Une zone qui a des tables ne peut pas être supprimée' : undefined}>
        <TextInput value={name} autoFocus placeholder="ex. Terrasse" onChange={e => { setName(e.target.value); setErr(''); }} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
      </Field>
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}
