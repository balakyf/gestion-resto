// Floor plan: zones and their tables, as the waiters' tablets show them.
import { useState } from 'react';
import { useAppState, useRefs } from '../../lib/hooks';
import { slug } from '../../lib/format';
import { toast } from '../../lib/toast';
import { SHAPES } from '../../lib/refs';
import type { Shape } from '../../lib/types';
import { QrCodesSheet } from './QrCodes';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Sheet, TextInput, cx } from '../../ui/ui';
import { saveFloor } from './actions';

const SHAPE_NAMES: [Shape, string][] = [['square', 'Carrée'], ['round', 'Ronde'], ['rect', 'Rectangle'], ['big', 'Grande']];

export function Salle() {
  const st = useAppState();
  const refs = useRefs();
  const [zone, setZone] = useState<{ id: string | null } | null>(null);
  const [table, setTable] = useState<{ id: string | null; zone?: string } | null>(null);
  const [qr, setQr] = useState(false);
  const fl = st.floor || { zones: [], tables: [] };
  const zones = fl.zones || [], tables = fl.tables || [];
  const newTable = (z?: string) => { if (!zones.length) return toast('Créez d’abord une zone', true); setTable({ id: null, zone: z }); };

  return (
    <div className="salle">
      <div className="staff-bar">
        <span className="muted">{zones.length} zone{zones.length > 1 ? 's' : ''} · {tables.length} table{tables.length > 1 ? 's' : ''} · {tables.reduce((a, t) => a + (Number(t.seats) || 0), 0)} places</span>
        <div className="row-gap">
          <Btn variant="outline" size="md" icon="qr_code_2" onClick={() => setQr(true)} disabled={!tables.length}>QR codes</Btn>
          <Btn variant="outline" size="md" icon="add" onClick={() => setZone({ id: null })}>Nouvelle zone</Btn>
          <Btn variant="primary" size="md" icon="add" onClick={() => newTable()}>Nouvelle table</Btn>
        </div>
      </div>
      {!zones.length && <div className="card"><Empty icon="table_restaurant" title="Aucune zone pour l’instant" action={<Btn variant="primary" size="md" icon="add" onClick={() => setZone({ id: null })}>Créer une zone</Btn>}>Commencez par une zone, par exemple « Salle », « Terrasse » ou « Lounge », puis ajoutez-y vos tables.</Empty></div>}
      {zones.map(z => {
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
