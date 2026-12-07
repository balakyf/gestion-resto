// Business details printed on every receipt and on the till report.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import type { Settings } from '../../lib/types';
import { Btn, ErrorLine, Field, TextInput } from '../../ui/ui';

/** the text fields of the settings (the online hours have their own section) */
type TextKey = Exclude<keyof Settings, 'online'>;
const FIELDS: [TextKey, string, string, string?][] = [
  ['name', 'Nom de l’établissement', 'Au Village'], ['address', 'Adresse', 'Quartier, ville'], ['phone', 'Téléphone', 'Téléphone'],
  ['nif', 'NIF', 'NIF', 'Numéro d’identification fiscale'], ['rccm', 'RCCM', 'RCCM', 'Registre du commerce'], ['footer', 'Bas du ticket', 'Message en bas du ticket'],
];

const GROUPS: { title: string; sub: string; keys: TextKey[] }[] = [
  { title: 'Identité', sub: 'Le nom et les coordonnées en tête de chaque ticket.', keys: ['name', 'address', 'phone'] },
  { title: 'Mentions légales', sub: 'Obligatoires sur les tickets de caisse au Togo.', keys: ['nif', 'rccm'] },
  { title: 'Message', sub: 'Une phrase de remerciement en bas du ticket.', keys: ['footer'] },
];
const WIDE: TextKey[] = ['name', 'footer'];

export function Etab() {
  const st = useAppState();
  const cur = st.settings || {};
  // only the fields edited here are saved, so a change made meanwhile on another screen is kept
  const [edits, setEdits] = useState<Settings>({});
  const [err, setErr] = useState('');
  const d: Settings = { ...cur, ...edits };
  const changed = FIELDS.some(([k]) => k in edits && String(edits[k] || '') !== String(cur[k] || ''));

  const save = () => {
    const out: Partial<Record<TextKey, string>> = {};
    for (const [k] of FIELDS) if (k in edits) out[k] = String(edits[k] || '').trim();
    if (!String(d.name || '').trim()) return setErr('Indiquez le nom de l’établissement.');
    getStore().update(s => { s.settings = { ...s.settings, ...out }; return { kind: 'settings', text: 'Informations de l’établissement modifiées' }; },
      { onDone: () => toast('Informations enregistrées · imprimées sur les prochains tickets') });
    setEdits({}); setErr('');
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
        {err && <ErrorLine>{err}</ErrorLine>}
        <div className="etab-foot">
          <span className="faint small">{changed ? 'Modifications non enregistrées' : ''}</span>
          {changed && <Btn variant="ghost" size="md" onClick={() => { setEdits({}); setErr(''); }}>Annuler</Btn>}
          <Btn variant="primary" size="md" onClick={save} disabled={!changed}>Enregistrer</Btn>
        </div>
      </section>
      <aside className="etab-preview">
        <span className="section-label">Aperçu du ticket</span>
        <div className="etab-paper">
          <b>{(d.name || 'Au Village').toUpperCase()}</b>
          {(d.address || d.phone) && <span>{[d.address, d.phone ? 'Tél. ' + d.phone : ''].filter(Boolean).join(' · ')}</span>}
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
