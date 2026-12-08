// Business details printed on every receipt and on the till report.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { DEFAULT_HOURS } from '../../lib/hours';
import type { Hours, Settings } from '../../lib/types';
import { Btn, Chip, ErrorLine, Field, TextInput } from '../../ui/ui';

/** the text fields of the settings (the online hours have their own section) */
type TextKey = Exclude<keyof Settings, 'online'>;
const FIELDS: [TextKey, string, string, string?][] = [
  ['name', 'Nom de l’établissement', 'Au Village'], ['address', 'Adresse', 'Quartier, ville'], ['phone', 'Téléphone', 'Téléphone'],
  ['website', 'Site web', 'ex. restaurant-auvillage.com', 'Imprimé sous l’adresse, sur chaque ticket'],
  ['nif', 'NIF', 'NIF', 'Numéro d’identification fiscale'], ['rccm', 'RCCM', 'RCCM', 'Registre du commerce'], ['footer', 'Bas du ticket', 'Message en bas du ticket'],
];

const GROUPS: { title: string; sub: string; keys: TextKey[] }[] = [
  { title: 'Identité', sub: 'Le nom et les coordonnées en tête de chaque ticket.', keys: ['name', 'address', 'phone', 'website'] },
  { title: 'Mentions légales', sub: 'Obligatoires sur les tickets de caisse au Togo.', keys: ['nif', 'rccm'] },
  { title: 'Message', sub: 'Une phrase de remerciement en bas du ticket.', keys: ['footer'] },
];
const WIDE: TextKey[] = ['name', 'website', 'footer'];
/** the week from Monday; the stored number is JavaScript's (0 = Sunday) */
const DAYS: [string, number][] = [['Lun', 1], ['Mar', 2], ['Mer', 3], ['Jeu', 4], ['Ven', 5], ['Sam', 6], ['Dim', 0]];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function Etab() {
  const st = useAppState();
  const cur = st.settings || {};
  // only the fields edited here are saved, so a change made meanwhile on another screen is kept
  const [edits, setEdits] = useState<Settings>({});
  const [err, setErr] = useState('');
  const d: Settings = { ...cur, ...edits };
  // online ordering hours: unchanged until touched, the defaults while none are saved
  const curHours: Hours = cur.online || DEFAULT_HOURS;
  const [hours, setHours] = useState<Hours | null>(null);
  const h = hours || curHours;
  const hoursChanged = hours !== null && JSON.stringify(hours) !== JSON.stringify(curHours);
  const editHours = (next: Partial<Hours>) => { setHours({ ...h, ...next }); setErr(''); };
  const changed = hoursChanged || FIELDS.some(([k]) => k in edits && String(edits[k] || '') !== String(cur[k] || ''));

  const save = () => {
    const out: Partial<Record<TextKey, string>> = {};
    for (const [k] of FIELDS) if (k in edits) out[k] = String(edits[k] || '').trim();
    if (!String(d.name || '').trim()) return setErr('Indiquez le nom de l’établissement.');
    if (hoursChanged && (!HHMM.test(h.from) || !HHMM.test(h.to))) return setErr('Indiquez les heures au format HH:MM.');
    if (hoursChanged && h.from === h.to) return setErr('L’heure d’ouverture et l’heure de fermeture doivent être différentes.');
    const online = hoursChanged ? { from: h.from, to: h.to, days: [...h.days].sort((a, b) => a - b) } : undefined;
    getStore().update(s => { s.settings = { ...s.settings, ...out, ...(online ? { online } : {}) }; return { kind: 'settings', text: online ? 'Horaires des commandes en ligne modifiés' : 'Informations de l’établissement modifiées' }; },
      { onDone: () => toast('Informations enregistrées · imprimées sur les prochains tickets') });
    setEdits({}); setHours(null); setErr('');
  };

  return (
    <div className="etab">
      <section className="card etab-form">
        {GROUPS.map(g => (
          <div key={g.title} className="etab-group">
            <div className="etab-group-head"><h3>{g.title}</h3><span className="muted small">{g.sub}</span></div>
            <div className="etab-grid">
              {FIELDS.filter(([k]) => g.keys.includes(k)).map(([k, label, ph, hint]) => (
                <Field key={k} label={label} hint={hint} className={WIDE.includes(k) ? 'wide' : undefined}>
                  <TextInput value={String(d[k] || '')} placeholder={ph} onChange={e => { setEdits({ ...edits, [k]: e.target.value }); setErr(''); }} />
                </Field>
              ))}
            </div>
          </div>
        ))}
        <div className="etab-group">
          <div className="etab-group-head"><h3>Commandes en ligne</h3><span className="muted small">Les clients commandent sur l’adresse principale pendant ces heures. Une fermeture avant l’ouverture veut dire après minuit.</span></div>
          <div className="etab-grid">
            <Field label="Ouverture"><TextInput type="time" value={h.from} onChange={e => editHours({ from: e.target.value })} /></Field>
            <Field label="Fermeture"><TextInput type="time" value={h.to} onChange={e => editHours({ to: e.target.value })} /></Field>
            <Field label="Jours ouverts" className="wide" hint={h.days.length ? undefined : 'Aucun jour : les commandes en ligne restent fermées.'}>
              <div className="chips">{DAYS.map(([lab, n]) => (
                <Chip key={n} on={h.days.includes(n)} onClick={() => editHours({ days: h.days.includes(n) ? h.days.filter(x => x !== n) : [...h.days, n] })}>{lab}</Chip>
              ))}</div>
            </Field>
          </div>
        </div>
        {err && <ErrorLine>{err}</ErrorLine>}
        <div className="etab-foot">
          <span className="faint small">{changed ? 'Modifications non enregistrées' : ''}</span>
          {changed && <Btn variant="ghost" size="md" onClick={() => { setEdits({}); setHours(null); setErr(''); }}>Annuler</Btn>}
          <Btn variant="primary" size="md" onClick={save} disabled={!changed}>Enregistrer</Btn>
        </div>
      </section>
      <aside className="etab-preview">
        <span className="section-label">Aperçu du ticket</span>
        <div className="etab-paper">
          <b>{(d.name || 'Au Village').toUpperCase()}</b>
          {(d.address || d.phone) && <span>{[d.address, d.phone ? 'Tél. ' + d.phone : ''].filter(Boolean).join(' · ')}</span>}
          {d.website && <span>{d.website}</span>}
          {(d.nif || d.rccm) && <span>{[d.nif ? 'NIF : ' + d.nif : '', d.rccm ? 'RCCM : ' + d.rccm : ''].filter(Boolean).join(' · ')}</span>}
          <hr />
          <span className="row"><span>TICKET DE CAISSE</span><span>N° 000042</span></span>
          <span className="dim">…</span>
          <hr />
          <span>{d.footer || 'Merci de votre visite'}</span>
        </div>
      </aside>
    </div>
  );
}
