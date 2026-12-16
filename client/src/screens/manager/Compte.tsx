// « Mon compte »: the signed-in manager changes their own name, username, phone and password.
// Opened from the name at the bottom of the menu. Post, screens and rights stay on the Équipe page.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { initials, shortName } from '../../lib/format';
import { toast } from '../../lib/toast';
import { Avatar, Btn, ErrorLine, Field, TextInput } from '../../ui/ui';
import { PasswordForm } from '../../ui/PasswordForm';

export function Compte() {
  const st = useAppState();
  const store = getStore(), me = store.me!;
  const team = st.staff || [];
  const rec = team.find(x => x.id === me.id);
  const [name, setName] = useState(rec?.name || me.name);
  const [user, setUser] = useState(rec?.user || me.user);
  const [tel, setTel] = useState(rec?.tel || '');
  const [err, setErr] = useState('');
  const clear = () => setErr('');

  const n = name.trim().replace(/\s+/g, ' '), u = user.trim().toLowerCase(), t = tel.trim();
  const changed = !!rec && (n !== rec.name || u !== rec.user || t !== (rec.tel || ''));

  const save = () => {
    if (!rec) return setErr('Votre fiche n’est pas encore chargée, réessayez.');
    if (n.split(' ').length < 2) return setErr('Indiquez le prénom et le nom.');
    if (!/^[a-z0-9.]{3,}$/.test(u)) return setErr('Identifiant : lettres, chiffres et points, 3 caractères minimum.');
    if (team.some(x => x.user === u && x.id !== me.id)) return setErr('Cet identifiant est déjà utilisé.');
    const newUser = u !== rec.user;
    store.update(d => {
      const m = d.staff.find(x => x.id === me.id);
      if (m) Object.assign(m, { name: n, short: shortName(n), ini: initials(n), user: u, tel: t });
      return { kind: 'staff', text: 'Compte modifié par son titulaire · ' + n };
    }, {
      onDone: () => toast(newUser ? 'Enregistré · connectez-vous désormais avec « ' + u + ' »' : 'Vos informations sont enregistrées'),
      onError: msg => setErr('Non enregistré : ' + msg),
    });
  };

  return (
    <div className="acct">
      <div className="card acct-card">
        <div className="acct-who">
          <Avatar ini={initials(n || me.name)} />
          <span className="grow"><b className="ellipsis">{n || me.name}</b><span className="faint small">{(rec?.role || me.role || 'Manager') + (rec?.code ? ' · code ' + rec.code : '')}</span></span>
        </div>
        <h3>Mes informations</h3>
        <Field label="Prénom et nom"><TextInput value={name} onChange={e => { setName(e.target.value); clear(); }} autoComplete="name" /></Field>
        <Field label="Identifiant" hint="Celui que vous tapez pour vous connecter. Lettres, chiffres et points.">
          <TextInput value={user} onChange={e => { setUser(e.target.value); clear(); }} autoComplete="username" autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="Téléphone"><TextInput value={tel} onChange={e => { setTel(e.target.value); clear(); }} inputMode="tel" autoComplete="tel" /></Field>
        <ErrorLine>{err}</ErrorLine>
        <Btn variant="primary" size="lg" onClick={save} disabled={!changed}>Enregistrer</Btn>
        <p className="faint small">Votre poste, vos écrans et vos droits se changent dans Équipe.</p>
      </div>
      <div className="card acct-card">
        <h3>Mot de passe</h3>
        <p className="faint small">Après le changement, vos autres appareils sont déconnectés. Celui-ci reste connecté.</p>
        <PasswordForm />
      </div>
    </div>
  );
}
