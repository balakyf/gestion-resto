// A delivery order, taken by phone in the kitchen (PhoneOrder.tsx).
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { toast } from '../../lib/toast';
import { money } from '../../lib/format';
import { Btn, Chip, ErrorLine, Field, Sheet, TextInput } from '../../ui/ui';
import { createTakeaway, nextOrderId } from './actions';
import { FEES } from '../cashier/online';


/** a titled set of buttons: not a <label>, so a tap beside the buttons never picks the first one */
const Group = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="field" role="group" aria-label={label}>{label}{children}</div>;

export function NewDeliverySheet({ me, onClose, onCreated }: { me: string; onClose: () => void; onCreated: (tid: string) => void }) {
  const store = getStore();
  const [f, setF] = useState({ name: '', tel: '', addr: '', landmark: '', fee: 1000 }), [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const create = () => {
    if (!f.name.trim()) return setErr('Indiquez le nom du client.');
    if (!f.tel.trim()) return setErr('Le téléphone est obligatoire pour une livraison.');
    if (!f.addr.trim()) return setErr('Indiquez le quartier ou l’adresse.');
    const id = nextOrderId(store.state, 'deliv');
    store.update(createTakeaway(id, me, { name: f.name.trim(), tel: f.tel.trim(), addr: f.addr.trim(), landmark: f.landmark.trim() }, 'deliv', f.fee));
    toast('Livraison ' + id + ' créée');
    onCreated(id);
  };
  return (
    <Sheet title="Nouvelle livraison" sub="Le livreur encaisse en espèces et remet l’argent à la caisse." onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" icon="add_circle" onClick={create}>Créer et prendre la commande</Btn></>}>
      <div className="form-2">
        <Field label="Nom du client"><TextInput value={f.name} onChange={set('name')} placeholder="ex. M. Adjovi" autoFocus /></Field>
        <Field label="Téléphone"><TextInput value={f.tel} onChange={set('tel')} placeholder="90 00 00 00" inputMode="tel" /></Field>
        <Field label="Quartier, rue"><TextInput value={f.addr} onChange={set('addr')} placeholder="ex. Bè Kpota, rue des Palmiers" /></Field>
        <Field label="Repère (facultatif)"><TextInput value={f.landmark} onChange={set('landmark')} placeholder="ex. derrière la pharmacie" /></Field>
      </div>
      <Group label="Frais de livraison"><div className="chips">{FEES.map(x => <Chip key={x} on={f.fee === x} onClick={() => setF({ ...f, fee: x })}>{money(x)}</Chip>)}</div></Group>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}
