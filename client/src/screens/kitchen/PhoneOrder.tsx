// A customer phones the kitchen (or the bar): the cook types the order here instead of calling a waiter.
// Same forms and menu as the waiter tablet. Once sent, the order waits at the till in « À encaisser »,
// like an online order: the till sends the rider or hands it over, and takes the money.
import { useEffect, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { Icon, Sheet } from '../../ui/ui';
import { NewDeliverySheet } from '../tablet/Channels';
import { NewTakeawaySheet } from '../tablet/Sheets';
import { OrderScreen } from '../tablet/OrderScreen';
import { dropUnsent } from '../tablet/actions';
import '../tablet/tablet.css';

type Step = { k: 'pick' } | { k: 'deliv' } | { k: 'take' } | { k: 'order'; tid: string };

export function PhoneOrder({ me, onClose }: { me: string; onClose: () => void }) {
  const st = useAppState(), store = getStore();
  const [step, setStep] = useState<Step>({ k: 'pick' });
  const tid = step.k === 'order' ? step.tid : '';
  const gone = !!tid && !st.orders[tid];
  // paid at the till or removed elsewhere while open: nothing left to show
  useEffect(() => { if (gone) onClose(); }, [gone, onClose]);

  if (step.k === 'pick') return (
    <Sheet title="Commande par téléphone" sub="Elle sera encaissée à la caisse, sans passer par un serveur." onClose={onClose} width="narrow">
      <div className="side-actions kds-phone-pick">
        <button type="button" className="side-action" onClick={() => setStep({ k: 'deliv' })}><span className="side-action-ic"><Icon name="two_wheeler" size={22} /></span><span className="grow"><b>Livraison</b><small>Adresse, téléphone et frais</small></span><Icon name="chevron_right" className="faint" /></button>
        <button type="button" className="side-action" onClick={() => setStep({ k: 'take' })}><span className="side-action-ic"><Icon name="takeout_dining" size={22} /></span><span className="grow"><b>À emporter</b><small>Le client vient chercher sa commande</small></span><Icon name="chevron_right" className="faint" /></button>
      </div>
    </Sheet>
  );
  if (step.k === 'deliv') return <NewDeliverySheet me={me} onClose={onClose} onCreated={id => setStep({ k: 'order', tid: id })} />;
  if (step.k === 'take') return <NewTakeawaySheet me={me} onClose={onClose} onCreated={id => setStep({ k: 'order', tid: id })} />;
  if (gone) return null;
  return (
    <div className="tab-app kds-phone">
      <OrderScreen me={me} tid={tid} phone go={() => { store.update(dropUnsent(tid, me)); onClose(); }} />
    </div>
  );
}
