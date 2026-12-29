// Clients: the customer directory (shared with the till), their visits, and messages by WhatsApp or SMS.
// No messaging provider is connected: each message opens on the manager's phone, ready to send.
import { useMemo, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { dateFr, money, normalize, plural } from '../../lib/format';
import { toast } from '../../lib/toast';
import { postApi, telText, useApi } from '../../lib/people';
import type { Client } from '../../lib/types';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import '../stock/stock.css';
import './people.css';

type Stat = { visits: number; spent: number; last: number };
type Aud = 'tous' | 'fideles' | 'inactifs' | 'anniv';
type Channel = 'whatsapp' | 'sms';
const DAY = 86400000;
/** days in each month, 29 for February so a 29/02 birthday is kept */
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const validBirthday = (d: number, m: number) => m >= 1 && m <= 12 && d >= 1 && d <= MONTH_DAYS[m - 1];
/** audiences that need the visit statistics */
const NEEDS_STATS: Aud[] = ['fideles', 'inactifs'];
const COUNTRY = '228';

/** "M. Lawson" → "Lawson", "Kossi Amegah" → "Kossi" */
export const firstName = (name: string): string => {
  const t = name.trim().replace(/^(M\.|Mr\.?|Mme|Mlle|Dr|Pr|Me|Famille|Société|Ste|Sté)\s+/i, '');
  return /^(M\.|Mme|Dr|Famille)/i.test(name.trim()) ? t : t.split(/\s+/)[0] || t;
};
const intl = (tel: string) => { const d = tel.replace(/\D/g, ''); return d.length <= 8 ? COUNTRY + d : d; };
export const waLink = (tel: string, text: string) => 'https://wa.me/' + intl(tel) + '?text=' + encodeURIComponent(text);
export const smsLink = (tel: string, text: string) => 'sms:+' + intl(tel) + '?body=' + encodeURIComponent(text);
export const fill = (msg: string, c: Client) => msg.split('{prénom}').join(firstName(c.name));

export function audience(list: Client[], stats: Record<string, Stat>, aud: Aud, now = Date.now()): Client[] {
  const month = String(new Date(now).getMonth() + 1).padStart(2, '0');
  return list.filter(c => {
    const s = stats[c.id];
    if (aud === 'fideles') return (s?.visits || 0) >= 5;
    if (aud === 'inactifs') return now - (s?.last || c.since || now) >= 30 * DAY;
    if (aud === 'anniv') return c.birthday.slice(0, 2) === month;
    return true;
  });
}

export function Clients() {
  const st = useAppState();
  const clients = st.clients || [];
  const { data, error: statsError } = useApi<{ stats: Record<string, Stat> }>('/api/customers/stats', ['clients']);
  // null while loading or after a failure: never read as « no visits »
  const ready = data ? data.stats : null;
  const stats = ready || {};
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<{ id: string | null } | null>(null);
  const nq = normalize(q.trim());
  const list = clients.filter(c => !nq || normalize(c.name).includes(nq) || c.tel.includes(nq.replace(/\s/g, '')) || c.tags.some(t => normalize(t).includes(nq)))
    .sort((a, b) => (stats[b.id]?.spent || 0) - (stats[a.id]?.spent || 0) || a.name.localeCompare(b.name, 'fr'));
  const now = Date.now();
  const lastText = (c: Client) => { const l = stats[c.id]?.last; if (!l) return '—'; const d = Math.floor((now - l) / DAY); return d <= 0 ? 'Aujourd’hui' : d === 1 ? 'Hier' : 'Il y a ' + d + ' j'; };
  return (
    <div className="cl-grid">
      <div className="ppl">
        <div className="ppl-bar">
          <span className="muted">{plural(clients.length, 'client', 'clients')} · {clients.filter(c => c.optin).length} acceptent les messages</span>
          <div className="grow" />
          <Btn variant="primary" size="md" icon="person_add" onClick={() => setOpen({ id: null })}>Nouveau client</Btn>
        </div>
        <div className="card stk-table">
          <div className="stk-tools">
            <div className="stk-search"><Icon name="search" /><TextInput size="sm" value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher un nom, un numéro, une étiquette" /></div>
          </div>
          <div className="stk-row th cl"><span>Client</span><span>Téléphone</span><span className="num">Visites</span><span className="num">Dépensé</span><span>Dernière visite</span></div>
          {list.map(c => (
            <button key={c.id} type="button" className="stk-row cl" onClick={() => setOpen({ id: c.id })}>
              <span className="stk-name"><b className="ellipsis">{c.name}</b><span className="faint small ellipsis">{[...c.tags, c.birthday && 'Anniversaire ' + dateFr(new Date(2000, Number(c.birthday.slice(0, 2)) - 1, Number(c.birthday.slice(3))), { day: 'numeric', month: 'long' })].filter(Boolean).join(' · ') || ' '}</span></span>
              <span className="tnum muted">{c.tel ? telText(c.tel) : '—'}{c.wa && <span className="cl-wa" title="WhatsApp">W</span>}</span>
              <span className="num tnum">{stats[c.id]?.visits || 0}</span>
              <span className="num tnum">{money(stats[c.id]?.spent || 0)}</span>
              <span className="muted">{lastText(c)}</span>
            </button>
          ))}
          {!clients.length && <Empty icon="groups" title="Aucun client pour l’instant" action={<Btn variant="primary" size="md" icon="person_add" onClick={() => setOpen({ id: null })}>Ajouter un client</Btn>}>Ajoutez vos habitués avec leur numéro. Quand la caisse rattache une addition à un client, ses visites et ses dépenses se comptent ici.</Empty>}
          {clients.length > 0 && !list.length && <Empty small icon="search_off">Aucun client ne correspond.</Empty>}
        </div>
      </div>
      <Campaign clients={clients} stats={ready} statsError={statsError} />
      {open && <ClientSheet id={open.id} onClose={() => setOpen(null)} />}
    </div>
  );
}

const TAGS = ['Fidèle', 'Entreprise', 'Réservations', 'À emporter', 'Livraison', 'VIP'];

export function ClientSheet({ id, onClose, onSaved }: { id: string | null; onClose: () => void; onSaved?: (c: Client) => void }) {
  const st = useAppState();
  const c = id ? (st.clients || []).find(x => x.id === id) || null : null;
  const [name, setName] = useState(c?.name || '');
  const [tel, setTel] = useState(c ? telText(c.tel) : '');
  const [wa, setWa] = useState(c ? c.wa : true);
  const [optin, setOptin] = useState(c ? c.optin : false);
  const [tags, setTags] = useState<string[]>(c?.tags || []);
  const [bday, setBday] = useState(c?.birthday ? c.birthday.split('-').reverse().join('/') : '');
  const [note, setNote] = useState(c?.note || '');
  const [err, setErr] = useState('');
  const isAdmin = getStore().me?.access.includes('admin');
  const save = () => {
    const n = name.trim().replace(/\s+/g, ' ');
    if (!n) return setErr('Indiquez le nom du client.');
    const digits = tel.replace(/\D/g, '').replace(/^228(?=\d{8}$)/, '');
    if (digits && (digits.length < 8 || digits.length > 15)) return setErr('Numéro de téléphone invalide.');
    if ((st.clients || []).some(x => x.id !== id && digits && x.tel === digits)) return setErr('Un client a déjà ce numéro.');
    let birthday = '';
    if (bday.trim()) {
      const m = bday.trim().match(/^(\d{1,2})[/.-](\d{1,2})$/);
      if (!m || !validBirthday(+m[1], +m[2])) return setErr('Anniversaire au format jour/mois, par exemple 23/11.');
      birthday = m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    }
    const rec: Client = { id: id || 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: n, tel: digits, wa: wa && !!digits, optin: optin && !!digits, tags, birthday, note: note.trim(), since: c?.since || Date.now() };
    getStore().update(d => {
      const list = d.clients || (d.clients = []);
      const i = list.findIndex(x => x.id === rec.id);
      if (i >= 0) list[i] = rec; else list.push(rec);
      return { kind: 'client', text: (i >= 0 ? 'Client modifié · ' : 'Client ajouté · ') + n };
    }, { onError: msg => toast('Client non enregistré : ' + msg, true) });
    toast(c ? 'Client mis à jour' : n + ' ajouté aux clients');
    onSaved?.(rec);
    onClose();
  };
  const del = () => {
    if (!c) return;
    getStore().update(d => { d.clients = (d.clients || []).filter(x => x.id !== c.id); return { kind: 'client', text: 'Client supprimé · ' + c.name }; });
    toast(c.name + ' retiré des clients');
    onClose();
  };
  return (
    <Sheet title={c ? c.name : 'Nouveau client'} onClose={onClose}
      foot={<>{c && isAdmin && <Btn variant="danger-outline" size="lg" icon="delete" onClick={del}>Supprimer</Btn>}<div className="grow" /><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={save}>Enregistrer</Btn></>}>
      <div className="ppl-2">
        <Field label="Nom"><TextInput value={name} onChange={e => { setName(e.target.value); setErr(''); }} placeholder="M. Lawson, Société Agbo BTP…" autoFocus /></Field>
        <Field label="Téléphone"><TextInput inputMode="tel" value={tel} onChange={e => { setTel(e.target.value); setErr(''); }} placeholder="90 12 34 56" /></Field>
      </div>
      <div className="row-gap">
        <button type="button" className={cx('stk-check', wa && 'on')} onClick={() => setWa(!wa)}><Icon name={wa ? 'check_box' : 'check_box_outline_blank'} />A WhatsApp</button>
        <button type="button" className={cx('stk-check', optin && 'on')} onClick={() => setOptin(!optin)}><Icon name={optin ? 'check_box' : 'check_box_outline_blank'} />Accepte de recevoir nos messages</button>
      </div>
      <Field label="Étiquettes"><div className="chips">{TAGS.map(t => <Chip key={t} size="sm" on={tags.includes(t)} onClick={() => setTags(tags.includes(t) ? tags.filter(x => x !== t) : tags.concat(t))}>{t}</Chip>)}</div></Field>
      <div className="ppl-2">
        <Field label="Anniversaire" hint="jour/mois"><TextInput value={bday} onChange={e => setBday(e.target.value)} placeholder="23/11" /></Field>
        <Field label="Note"><TextInput value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="Table préférée, allergies…" /></Field>
      </div>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

function Campaign({ clients, stats: ready, statsError }: { clients: Client[]; stats: Record<string, Stat> | null; statsError: string }) {
  const [aud, setAud] = useState<Aud>('tous');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [msg, setMsg] = useState('Bonjour {prénom}, ce week-end Au Village vous attend : poulet braisé et ambiance lounge. À bientôt !');
  // what was recorded is what is sent: recipients, text and channel are fixed when « Envoyer » is pressed
  const [sending, setSending] = useState<{ list: Client[]; msg: string; channel: Channel } | null>(null);
  const [busy, setBusy] = useState(false);
  const stats = ready || {};
  const waiting = (a: Aud) => !ready && NEEDS_STATS.includes(a);
  const { data: hist } = useApi<{ campaigns: { id: string; at: number; channel: string; audience: string; n: number; who: string }[] }>('/api/customers/campaigns', ['clients']);
  const AUDS: [Aud, string][] = [['tous', 'Tous'], ['fideles', 'Fidèles (5 visites et plus)'], ['inactifs', 'Inactifs depuis 30 jours'], ['anniv', 'Anniversaire ce mois-ci']];
  const reach = (l: Client[]) => l.filter(c => c.optin && c.tel && (channel === 'sms' || c.wa));
  const list = useMemo(() => (waiting(aud) ? [] : reach(audience(clients, stats, aud))), [clients, ready, aud, channel]); // eslint-disable-line react-hooks/exhaustive-deps
  const sample = list[0] || clients[0];
  const start = async () => {
    if (!msg.trim()) return toast('Écrivez le message', true);
    if (!list.length) return toast('Aucun client à contacter dans ce groupe', true);
    const snap = { list, msg, channel };
    setBusy(true);
    const r = await postApi('/api/customers/campaigns', { channel: snap.channel, audience: AUDS.find(a => a[0] === aud)![1], message: snap.msg, n: snap.list.length });
    setBusy(false);
    if (!r.ok) return toast(r.error, true);
    setSending(snap);
  };
  return (
    <div className="card cl-camp">
      <h3>Nouveau message</h3>
      <Field label="Destinataires">
        <div className="chips">{AUDS.map(([id, label]) => <Chip key={id} size="sm" on={aud === id} disabled={busy || waiting(id)} onClick={() => setAud(id)}>{label} · {waiting(id) ? '…' : reach(audience(clients, stats, id)).length}</Chip>)}</div>
        {!ready && <span className="faint small">{statsError ? 'Visites indisponibles (' + statsError + ') : fidèles et inactifs en attente.' : 'Chargement des visites…'}</span>}
      </Field>
      <Seg value={channel} onChange={v => { if (!busy) setChannel(v); }} options={[['whatsapp', 'WhatsApp'], ['sms', 'SMS']]} />
      <Field label="Message · {prénom} est remplacé automatiquement" hint={channel === 'sms' ? msg.length + ' caractères · ' + Math.max(1, Math.ceil(msg.length / 160)) + ' SMS par client' : msg.length + ' caractères · seuls les clients avec WhatsApp sont inclus'}>
        <textarea className="input" value={msg} disabled={busy} onChange={e => setMsg(e.target.value)} maxLength={1000} />
      </Field>
      <div className="cl-preview"><span className="faint small">Aperçu</span><div>{sample ? fill(msg, sample) : msg.split('{prénom}').join('Kossi')}</div></div>
      <Btn variant="primary" size="lg" icon="send" disabled={!list.length || busy} onClick={() => void start()}>{list.length ? 'Envoyer à ' + plural(list.length, 'client', 'clients') : 'Aucun client à contacter'}</Btn>
      <span className="faint small">Envoyé uniquement aux clients qui ont accepté d’être contactés. Chaque message s’ouvre dans {channel === 'sms' ? 'l’application SMS' : 'WhatsApp'} de votre téléphone, prêt à partir.</span>
      {hist && hist.campaigns.length > 0 && (
        <div className="stk-art-hist">
          <span className="section-label">Derniers envois</span>
          {hist.campaigns.slice(0, 5).map(h => <div key={h.id} className="stk-hist"><span className="grow"><b>{h.audience}</b><span className="faint small">{dateFr(h.at, { day: 'numeric', month: 'short' })} · {h.channel === 'sms' ? 'SMS' : 'WhatsApp'} · {h.who}</span></span><span className="tnum">{h.n}</span></div>)}
        </div>
      )}
      {sending && <SendSheet list={sending.list} msg={sending.msg} channel={sending.channel} onClose={() => setSending(null)} />}
    </div>
  );
}

function SendSheet({ list, msg, channel, onClose }: { list: Client[]; msg: string; channel: Channel; onClose: () => void }) {
  const [done, setDone] = useState<Set<string>>(new Set());
  const copy = async () => {
    try { await navigator.clipboard.writeText(list.map(c => '+' + intl(c.tel)).join('\n')); toast('Numéros copiés'); } catch { toast('Copie impossible sur cet appareil', true); }
  };
  return (
    <Sheet title={'Envoyer par ' + (channel === 'sms' ? 'SMS' : 'WhatsApp')} sub={done.size + ' / ' + list.length + ' envoyés'} onClose={onClose} width="wide"
      foot={<><Btn variant="outline" size="lg" icon="content_copy" onClick={() => void copy()}>Copier les numéros</Btn><div className="grow" /><Btn variant="primary" size="lg" onClick={onClose}>Terminé</Btn></>}>
      <p className="muted small"><Icon name="info" size={16} /> Touchez « Ouvrir » pour chaque client : le message s’ouvre déjà rédigé dans {channel === 'sms' ? 'l’application SMS' : 'WhatsApp'}, il reste à appuyer sur Envoyer. L’envoi automatique demande un fournisseur de SMS ou WhatsApp Business, à brancher plus tard.</p>
      <div className="cl-send">
        {list.map(c => (
          <div key={c.id} className={cx(done.has(c.id) && 'done')}>
            <span className="grow"><b>{c.name}</b> <span className="faint small tnum">{telText(c.tel)}</span></span>
            {done.has(c.id) && <span className="pill ok"><Icon name="check" />Ouvert</span>}
            <a className="btn outline sm" href={channel === 'sms' ? smsLink(c.tel, fill(msg, c)) : waLink(c.tel, fill(msg, c))} target="_blank" rel="noreferrer" onClick={() => setDone(s => new Set(s).add(c.id))}>
              <Icon name="open_in_new" />Ouvrir
            </a>
          </div>
        ))}
      </div>
      <ErrorLine>{''}</ErrorLine>
    </Sheet>
  );
}
