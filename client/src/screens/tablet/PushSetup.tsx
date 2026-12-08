// Turning on phone notifications: a short card on the floor plan until the waiter decides,
// and a card in the profile to see the state and send a test (lib/notify.ts does the work).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { toast } from '../../lib/toast';
import { wakeAudio, ring } from '../../lib/chime';
import { enablePush, onPushChange, pushState, type PushState } from '../../lib/notify';
import { Btn, Icon } from '../../ui/ui';

function usePush(): [PushState | null, () => Promise<void>] {
  const [st, setSt] = useState<PushState | null>(null);
  useEffect(() => {
    let live = true;
    void pushState().then(s => { if (live) setSt(s); });
    const off = onPushChange(s => { setSt(s); if (s === 'on') toast('Notifications activées sur ce téléphone'); });
    return () => { live = false; off(); };
  }, []);
  const enable = useCallback(async () => {
    wakeAudio();
    const s = await enablePush();
    if (s === 'on') return;
    else if (s === 'denied') toast('Notifications bloquées : autorisez-les dans les réglages du téléphone', true);
    else toast('Impossible d’activer les notifications, réessayez', true);
  }, []);
  return [st, enable];
}

const HIDE = 'av-push-later';

/** on the floor plan: asks once per sign-in, can be put off */
export function PushPrompt() {
  const [st, enable] = usePush();
  const [later, setLater] = useState(() => { try { return sessionStorage.getItem(HIDE) === '1'; } catch { return false; } });
  if (later || !st || st === 'on' || st === 'unsupported') return null;
  const hide = () => { setLater(true); try { sessionStorage.setItem(HIDE, '1'); } catch { /* private mode */ } };
  return (
    <div className="push-card">
      <Icon name="notifications_active" size={22} />
      <span className="grow">
        <b>Alertes sur ce téléphone</b>
        <small>{st === 'install'
          ? 'Sur iPhone : bouton Partager, puis « Sur l’écran d’accueil ». Ouvrez l’app depuis l’icône, puis activez.'
          : st === 'denied'
            ? 'Bloquées : autorisez les notifications pour ce site dans les réglages du téléphone.'
            : 'Appels, additions et plats prêts, même écran verrouillé.'}</small>
      </span>
      {st === 'off' && <Btn variant="primary" size="sm" onClick={() => void enable()}>Activer</Btn>}
      <Btn variant="soft" size="sm" icon="close" aria-label="Plus tard" onClick={hide} />
    </div>
  );
}

const TEXT: Record<PushState, string> = {
  on: 'Activées. Ce téléphone sonne pour les appels, les additions, les commandes QR et les plats prêts, même écran verrouillé.',
  off: 'Pas encore activées sur ce téléphone.',
  denied: 'Bloquées dans les réglages du téléphone. Autorisez les notifications pour ce site, puis revenez ici.',
  install: 'Sur iPhone, ajoutez d’abord l’app à l’écran d’accueil (bouton Partager, « Sur l’écran d’accueil »), puis ouvrez-la depuis l’icône.',
  unsupported: 'Ce navigateur ne reçoit pas de notifications. L’écran sonne quand même tant que l’app est ouverte.',
};

/** in the profile: the state, and a test that rings the phone through the server */
export function PushPanel() {
  const [st, enable] = usePush();
  const [busy, setBusy] = useState(false);
  const test = async () => {
    setBusy(true);
    ring();
    const r = await api('POST', '/api/push/test');
    setBusy(false);
    if (r.status !== 200) return toast('Serveur injoignable, réessayez', true);
    toast(r.data.phones ? 'Notification envoyée : verrouillez l’écran pour voir' : 'Aucun téléphone enregistré : activez d’abord', !r.data.phones);
  };
  return (
    <>
      <div className="pf-head"><h2>Notifications</h2><span className="muted">Sonnerie et alertes du téléphone</span></div>
      <div className="card pf-push">
        <span>{st ? TEXT[st] : '…'}</span>
        <div className="pf-push-row">
          {st === 'off' && <Btn variant="primary" icon="notifications_active" onClick={() => void enable()}>Activer</Btn>}
          {st === 'on' && <Btn variant="outline" icon="campaign" onClick={() => void test()} disabled={busy}>Tester</Btn>}
          {st !== 'on' && <Btn variant="soft" icon="volume_up" onClick={() => { wakeAudio(); setTimeout(ring, 60); }}>Tester la sonnerie</Btn>}
        </div>
      </div>
    </>
  );
}
