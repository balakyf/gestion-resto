// « Changer le mot de passe » for the person signed in: the tablet's Profil > Compte and the back-office « Mon compte ».
// It asks the current password. The server keeps this device signed in and signs out the others.
import { useState } from 'react';
import { api } from '../lib/api';
import { toast } from '../lib/toast';
import { Btn, ErrorLine, Field, Icon, PasswordInput, cx } from './ui';

/** same rule as the server (MIN_PASSWORD in server/src/auth.ts) */
const MIN_PW = 8;

export function PasswordForm() {
  const [pw0, setPw0] = useState(''), [pw1, setPw1] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const ok1 = pw1.length >= MIN_PW, ok2 = !!pw1 && pw1 === pw2;
  const save = async () => {
    if (!pw0) return setErr('Saisissez votre mot de passe actuel.');
    if (pw1.length < MIN_PW) return setErr('Le nouveau mot de passe doit contenir au moins ' + MIN_PW + ' caractères.');
    if (pw1 !== pw2) return setErr('Les deux nouveaux mots de passe ne correspondent pas.');
    if (pw1 === pw0) return setErr('Choisissez un mot de passe différent de l’actuel.');
    setBusy(true);
    const r = await api('POST', '/api/auth/password', { old: pw0, password: pw1 });
    setBusy(false);
    if (r.status !== 200) return setErr((r.data && r.data.error) || 'Serveur injoignable, réessayez.');
    setPw0(''); setPw1(''); setPw2(''); setErr('');
    toast('Mot de passe modifié');
  };
  return (
    <>
      <Field label="Mot de passe actuel"><PasswordInput value={pw0} onChange={v => { setPw0(v); setErr(''); }} autoComplete="current-password" /></Field>
      <Field label="Nouveau mot de passe"><PasswordInput value={pw1} onChange={v => { setPw1(v); setErr(''); }} autoComplete="new-password" /></Field>
      <Field label="Confirmer le nouveau mot de passe"><PasswordInput value={pw2} onChange={v => { setPw2(v); setErr(''); }} autoComplete="new-password" /></Field>
      <div className="pw-rules">
        <span className={cx(ok1 && 'ok')}><Icon name={ok1 ? 'check_circle' : 'radio_button_unchecked'} size={18} />{MIN_PW} caractères au moins</span>
        <span className={cx(ok2 && 'ok')}><Icon name={ok2 ? 'check_circle' : 'radio_button_unchecked'} size={18} />Les deux saisies correspondent</span>
      </div>
      <ErrorLine>{err}</ErrorLine>
      <Btn variant="primary" size="lg" onClick={save} disabled={busy}>Changer le mot de passe</Btn>
    </>
  );
}
