// Team and accounts: who can sign in, on which screens, with which rights. Codes are shown once.
// The manager may type the password himself, or change anyone's password later.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useRefs } from '../../lib/hooks';
import { dateFr, fmt, initials, normalize, shortName } from '../../lib/format';
import { toast } from '../../lib/toast';
import { ACCESS, PERMS, ROLES, SHOWN_ACCESS, SHOWN_PERMS } from '../../lib/refs';
import type { Staff as Member } from '../../lib/types';
import { Avatar, Btn, Chip, Empty, ErrorLine, Field, Icon, PasswordInput, Sheet, TextInput, cx } from '../../ui/ui';
import { genPin, genPw } from './actions';

export function Staff() {
  const refs = useRefs();
  const [open, setOpen] = useState<{ id: string | null } | null>(null);
  const team = refs.team.slice().sort((a, b) => (a.status === 'suspended' ? 1 : 0) - (b.status === 'suspended' ? 1 : 0) || a.name.localeCompare(b.name, 'fr'));
  return (
    <div className="staff">
      <div className="staff-bar">
        <span className="muted">{(() => { const n = team.filter(p => p.status !== 'suspended').length, s = team.length - n; return n + (n > 1 ? ' comptes actifs' : ' compte actif') + (s ? ' · ' + s + (s > 1 ? ' suspendus' : ' suspendu') : ''); })()}</span>
        <Btn variant="primary" size="md" icon="person_add" onClick={() => setOpen({ id: null })}>Nouveau membre</Btn>
      </div>
      <div className="card staff-list">
        <div className="staff-row th"><span>Nom</span><span>Poste</span><span>Écrans</span><span>Téléphone</span><span>Statut</span></div>
        {team.map(p => {
          const acc = (p.access || []).filter(a => SHOWN_ACCESS.includes(a)), susp = p.status === 'suspended';
          return (
            <button key={p.id} type="button" className={cx('staff-row', susp && 'susp')} onClick={() => setOpen({ id: p.id })}>
              <span className="staff-name"><Avatar ini={p.ini} size="sm" /><span className="grow"><b className="ellipsis">{p.name}</b><span className="faint small">{p.user}{p.code ? ' · code ' + p.code : ''}</span></span></span>
              <span className="staff-role">{p.role}<span className="faint small">{p.since ? 'depuis ' + dateFr(new Date(p.since), { month: 'short', year: 'numeric' }) : ''}</span></span>
              <span className="staff-acc">{acc.length === SHOWN_ACCESS.length ? <span className="pill gray">Tous les écrans</span> : acc.length ? acc.map(a => <span key={a} className="pill gray">{ACCESS[a]}</span>) : <span className="faint small">Aucun écran</span>}</span>
              <span className="staff-tel tnum muted">{p.tel || '—'}</span>
              <span><span className={cx('pill', susp ? 'bad' : 'ok')}>{susp ? 'Suspendu' : 'Actif'}</span></span>
            </button>
          );
        })}
        {!team.length && <Empty icon="badge" title="Aucun membre pour l’instant">Créez un compte pour chaque serveur, caissier, cuisinier et barman.</Empty>}
      </div>
      {open && <MemberSheet id={open.id} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** same rule as the server (MIN_PASSWORD in server/src/auth.ts) */
const MIN_PW = 8;
const pwError = (pw: string) => (pw.length < MIN_PW ? 'Le mot de passe doit contenir au moins ' + MIN_PW + ' caractères.' : '');

const BASE: Record<string, number> = { 'Gérant': 0, 'Responsable cuisine': 120000, 'Responsable bar': 110000, 'Caissière': 90000, 'Caissier': 90000, 'Magasinier': 85000, 'Cuisinier': 80000, 'Aide-cuisinière': 55000, 'Livreur': 55000 };

function userFor(name: string, team: Member[], selfId: string | null): string {
  const p = normalize(name).replace(/[^a-z ]/g, '').trim().split(/\s+/);
  if (!p[0]) return '';
  const base = p[0] + (p[1] ? '.' + p[1][0] : '');
  let u = base, n = 2;
  while (team.some(x => x.user === u && x.id !== selfId)) { u = base + n; n += 1; }
  return u;
}

function MemberSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const st = useAppState();
  const store = getStore(), me = store.me!;
  const team = st.staff || [];
  const p = id ? team.find(x => x.id === id) || null : null;
  const [name, setName] = useState(p?.name || '');
  const [tel, setTel] = useState(p?.tel || '');
  const [role, setRole] = useState(p?.role || 'Serveuse');
  const [base, setBase] = useState(p ? String(p.base || '') : '65000');
  const [since, setSince] = useState(p?.since || new Date().toISOString().slice(0, 10));
  const [access, setAccess] = useState<string[]>(p ? (p.access || []).slice() : ROLES['Serveuse'][0].slice());
  const [perms, setPerms] = useState<string[]>(p ? (p.perms || []).slice() : []);
  const [user, setUser] = useState(p?.user || '');
  const [userTouched, setUserTouched] = useState(!!p);
  const [codes] = useState<{ pw: string; pin: string }>(() => ({ pw: genPw(), pin: genPin() }));
  // a password typed by the manager; left empty, the generated one is used
  const [firstPw, setFirstPw] = useState('');
  // the « Changer le mot de passe » form, for an existing account
  const [pwEdit, setPwEdit] = useState<string | null>(null);
  // the « Changer le code PIN » form: 4 digits, the clock-in keypad's length
  const [pinEdit, setPinEdit] = useState<string | null>(null);
  // the codes show only once the server has them, so a manager never hands out codes that were not saved
  const [done, setDone] = useState<{ text: string; pw: string; pin: string; name: string; user: string; typed?: boolean; ok?: boolean } | null>(null);
  const confirm = () => setDone(x => (x ? { ...x, ok: true } : x));
  const [err, setErr] = useState('');
  const [newId, setNewId] = useState<string | null>(null);
  const self = !!p && p.id === me.id;
  const susp = p?.status === 'suspended';
  const clear = () => setErr('');

  const save = () => {
    const n = name.trim().replace(/\s+/g, ' ');
    if (n.split(' ').length < 2) return setErr('Indiquez le prénom et le nom.');
    const u = (user || userFor(n, team, id)).trim().toLowerCase();
    if (!/^[a-z0-9.]{3,}$/.test(u)) return setErr('Identifiant : lettres, chiffres et points, 3 caractères minimum.');
    if (team.some(x => x.user === u && x.id !== id)) return setErr('Cet identifiant est déjà utilisé.');
    if (!access.some(a => SHOWN_ACCESS.includes(a)) && role !== 'Livreur') return setErr('Choisissez au moins un écran, ou le poste Livreur.');
    if (self && !access.includes('admin')) return setErr('Vous ne pouvez pas retirer votre propre accès au back-office.');
    if (!p && firstPw && pwError(firstPw)) return setErr(pwError(firstPw));
    const rec = { name: n, short: shortName(n), ini: initials(n), tel: tel.trim(), role, base: parseInt(String(base).replace(/\D/g, '') || '0', 10), since, access: access.slice(), perms: perms.slice(), user: u };
    if (p) {
      store.update(d => { const m = d.staff.find(x => x.id === p.id); if (m) Object.assign(m, rec); return { kind: 'staff', text: 'Compte modifié · ' + n }; });
      toast('Compte de ' + n + ' mis à jour');
      return onClose();
    }
    const nid = 'm' + Date.now().toString(36), pwd = firstPw || codes.pw;
    store.update(d => {
      d.staff = (d.staff || []).concat([{ id: nid, status: 'active', pw: pwd, pin: codes.pin, ...rec }]);
      return { kind: 'staff', text: 'Compte créé · ' + n + ' (' + role + ')' };
    }, { onDone: confirm, onError: msg => { setDone(null); setErr('Compte non créé : ' + msg); } });
    setNewId(nid);
    setDone({ text: 'Compte créé pour ' + n, pw: pwd, pin: codes.pin, name: n, user: u, typed: !!firstPw });
  };
  const reset = () => {
    if (!p) return;
    const pw = genPw(), pin = genPin();
    store.update(d => { const m = d.staff.find(x => x.id === p.id); if (m) { m.pw = pw; m.pin = pin; } return { kind: 'staff', text: 'Mot de passe réinitialisé · ' + p.name }; },
      { onDone: confirm, onError: msg => { setDone(null); setErr('Codes non changés : ' + msg); } });
    setDone({ text: 'Nouveaux codes pour ' + p.name, pw, pin, name: p.name, user: p.user });
  };
  const changePw = () => {
    if (!p || pwEdit === null) return;
    if (pwError(pwEdit)) return setErr(pwError(pwEdit));
    const v = pwEdit;
    // only the password changes: the PIN stays; the server ends the person's open sessions
    store.update(d => { const m = d.staff.find(x => x.id === p.id); if (m) m.pw = v; return { kind: 'staff', text: 'Mot de passe changé · ' + p.name }; },
      { onDone: confirm, onError: msg => { setDone(null); setErr('Mot de passe non changé : ' + msg); } });
    setPwEdit(null);
    setDone({ text: 'Nouveau mot de passe pour ' + p.name, pw: v, pin: '', name: p.name, user: p.user, typed: true });
  };
  const changePin = () => {
    if (!p || pinEdit === null) return;
    if (!/^\d{4}$/.test(pinEdit)) return setErr('Le code PIN doit contenir exactement 4 chiffres.');
    const v = pinEdit;
    // only the PIN changes: the password and the open screens stay
    store.update(d => { const m = d.staff.find(x => x.id === p.id); if (m) m.pin = v; return { kind: 'staff', text: 'Code PIN changé · ' + p.name }; },
      { onDone: confirm, onError: msg => { setDone(null); setErr('Code PIN non changé : ' + msg); } });
    setPinEdit(null);
    setDone({ text: 'Nouveau code PIN pour ' + p.name, pw: '', pin: v, name: p.name, user: p.user, typed: true });
  };
  const toggleSuspend = () => {
    if (!p || self) return;
    const s = !susp;
    store.update(d => { const m = d.staff.find(x => x.id === p.id); if (m) m.status = s ? 'suspended' : 'active'; return { kind: 'staff', text: (s ? 'Compte suspendu · ' : 'Compte réactivé · ') + p.name }; });
    toast(s ? p.name + ' ne peut plus se connecter' : 'Compte de ' + p.name + ' réactivé');
    onClose();
  };

  if (done && !done.ok) {
    return (
      <Sheet title="Codes de connexion" sub={done.text} onClose={onClose} width="narrow" foot={<Btn variant="soft" size="lg" block onClick={onClose}>Fermer</Btn>}>
        <p className="muted"><Icon name="hourglass_top" size={18} /> Enregistrement sur le serveur… Les codes s’affichent dès qu’il les a reçus. Sans connexion, rien n’est changé : recommencez une fois reconnecté.</p>
      </Sheet>
    );
  }
  if (done) {
    return (
      <Sheet title="Codes de connexion" sub={done.text} onClose={onClose} width="narrow" foot={<Btn variant="primary" size="lg" block onClick={onClose}>Terminé</Btn>}>
        <div className="codes">
          <div><span>Identifiant</span><span className="mono">{done.user}</span></div>
          {done.pw && <div><span>{done.typed ? 'Mot de passe' : 'Mot de passe provisoire'}</span><span className="mono">{done.pw}</span></div>}
          {done.pin && <div><span>Code PIN de pointage</span><span className="mono">{done.pin}</span></div>}
        </div>
        <p className="muted small"><Icon name="info" size={16} /> Notez ces codes et remettez-les à {done.name.split(' ')[0]} : ils ne s’afficheront plus. {newId ? 'Le compte est utilisable tout de suite.' : !done.pw ? 'L’ancien code PIN ne marche plus. Le mot de passe ne change pas.' : (done.pin ? 'Les anciens codes ne marchent plus' : 'L’ancien mot de passe ne marche plus, le code PIN ne change pas,') + ' et ses écrans ouverts sont déconnectés.'}</p>
      </Sheet>
    );
  }
  if (p && pwEdit !== null) {
    return (
      <Sheet title="Changer le mot de passe" sub={p.name + ' · ' + p.user} onClose={onClose} width="narrow"
        foot={<><Btn variant="soft" size="lg" onClick={() => { setPwEdit(null); clear(); }}>Annuler</Btn><div className="grow" /><Btn variant="primary" size="lg" icon="key" onClick={changePw}>Enregistrer</Btn></>}>
        <Field label="Nouveau mot de passe" hint={MIN_PW + ' caractères au moins'}>
          <PasswordInput value={pwEdit} onChange={v => { setPwEdit(v); clear(); }} autoComplete="new-password" placeholder="Tapez le nouveau mot de passe" onKeyDown={e => { if (e.key === 'Enter') changePw(); }} />
        </Field>
        <p className="muted small"><Icon name="info" size={16} /> {self ? 'Vos écrans ouverts seront déconnectés : reconnectez-vous avec le nouveau mot de passe.' : 'Ses écrans ouverts seront déconnectés. Son code PIN de pointage ne change pas.'}</p>
        {err && <ErrorLine>{err}</ErrorLine>}
      </Sheet>
    );
  }

  if (p && pinEdit !== null) {
    return (
      <Sheet title="Changer le code PIN" sub={p.name + ' · ' + p.user} onClose={onClose} width="narrow"
        foot={<><Btn variant="soft" size="lg" onClick={() => { setPinEdit(null); clear(); }}>Annuler</Btn><div className="grow" /><Btn variant="primary" size="lg" icon="pin" onClick={changePin}>Enregistrer</Btn></>}>
        <Field label="Nouveau code PIN" hint="4 chiffres">
          <TextInput value={pinEdit} inputMode="numeric" maxLength={4} autoComplete="off" placeholder="ex. 4827" autoFocus
            onChange={e => { setPinEdit(e.target.value.replace(/\D/g, '').slice(0, 4)); clear(); }} onKeyDown={e => { if (e.key === 'Enter') changePin(); }} />
        </Field>
        <p className="muted small"><Icon name="info" size={16} /> Le code PIN sert au pointage à la caisse. Le mot de passe ne change pas.</p>
        {err && <ErrorLine>{err}</ErrorLine>}
      </Sheet>
    );
  }

  return (
    <Sheet title={p ? 'Modifier · ' + p.name : 'Nouveau membre de l’équipe'} onClose={onClose} width="wide"
      foot={<>
        {p && !self && <Btn variant={susp ? 'outline' : 'danger-outline'} size="lg" icon={susp ? 'how_to_reg' : 'block'} onClick={toggleSuspend}>{susp ? 'Réactiver le compte' : 'Suspendre le compte'}</Btn>}
        {p && <Btn variant="outline" size="lg" icon="password" onClick={() => { setPwEdit(''); clear(); }}>Changer le mot de passe</Btn>}
        {p && <Btn variant="outline" size="lg" icon="pin" onClick={() => { setPinEdit(''); clear(); }}>Changer le code PIN</Btn>}
        {p && <Btn variant="outline" size="lg" icon="key" onClick={reset}>Nouveaux codes</Btn>}
        <div className="grow" />
        <Btn variant="primary" size="lg" onClick={save}>{p ? 'Enregistrer' : 'Créer le compte'}</Btn>
      </>}>
      <div className="grid-2">
        <Field label="Prénom et nom"><TextInput value={name} autoFocus={!p} placeholder="ex. Ablavi Mensah"
          onChange={e => { const v = e.target.value; setName(v); if (!userTouched) setUser(userFor(v, team, id)); clear(); }} /></Field>
        <Field label="Téléphone"><TextInput value={tel} inputMode="tel" placeholder="ex. 90 00 00 00" onChange={e => { setTel(e.target.value); clear(); }} /></Field>
      </div>
      <Field label="Poste">
        <div className="chips">
          {Object.keys(ROLES).map(r => (
            <Chip key={r} size="sm" on={role === r} onClick={() => { setRole(r); setAccess(self ? Array.from(new Set(ROLES[r][0].concat('admin'))) : ROLES[r][0].slice()); setPerms(ROLES[r][1].slice()); if (!p) setBase(String(BASE[r] ?? 65000)); clear(); }}>{r}</Chip>
          ))}
        </div>
      </Field>
      <Field label="Écrans autorisés">
        <div className="chips">
          {SHOWN_ACCESS.map(a => {
            const on = access.includes(a);
            return <Chip key={a} size="sm" on={on} onClick={() => { setAccess(on ? access.filter(x => x !== a) : access.concat(a)); clear(); }}><Icon name={on ? 'check' : 'add'} size={18} />{ACCESS[a]}</Chip>;
          })}
        </div>
      </Field>
      <Field label="Droits">
        <div className="perm-list">
          {SHOWN_PERMS.map(k => {
            const on = perms.includes(k);
            return (
              <button key={k} type="button" className={cx('perm', on && 'on')} aria-pressed={on} onClick={() => { setPerms(on ? perms.filter(x => x !== k) : perms.concat(k)); clear(); }}>
                <Icon name={on ? 'check_box' : 'check_box_outline_blank'} fill={on} />{PERMS[k]}
              </button>
            );
          })}
        </div>
      </Field>
      <div className="grid-3">
        <Field label="Identifiant" hint="Pour se connecter"><TextInput value={user} autoCapitalize="none" onChange={e => { setUser(e.target.value.toLowerCase().replace(/\s/g, '')); setUserTouched(true); clear(); }} placeholder="prenom.n" /></Field>
        <Field label="Salaire de base" hint="Par mois"><div className="input-suffix"><TextInput value={base} inputMode="numeric" onChange={e => { setBase(e.target.value.replace(/[^\d]/g, '')); clear(); }} placeholder="0" /><span>F</span></div></Field>
        <Field label="Arrivé le"><TextInput type="date" value={since} onChange={e => { setSince(e.target.value); clear(); }} /></Field>
      </div>
      {!p && (
        <Field label="Mot de passe" hint={'Vide : un mot de passe provisoire est créé. Sinon, ' + MIN_PW + ' caractères au moins.'}>
          <PasswordInput value={firstPw} onChange={v => { setFirstPw(v); clear(); }} autoComplete="new-password" placeholder="Laisser vide pour en créer un" />
        </Field>
      )}
      {!p && (
        <div className="codes-preview">
          <span className="grow"><b>Codes de connexion</b><span className="muted small">Le mot de passe et un code PIN de pointage sont affichés une seule fois, dès que le serveur les a enregistrés.</span></span>
        </div>
      )}
      {p && base && <span className="faint small">Salaire de base : {fmt(parseInt(base, 10) || 0)} F par mois.</span>}
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}
