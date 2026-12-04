// Cash moves: a withdrawal (market, bank, expense) or a deposit (change, what is left from the market) while the
// till is open. Each one is signed, changes what the drawer should hold, and appears on the closing report.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { toast } from '../../lib/toast';
import { fmt, hm, money } from '../../lib/format';
import { printHtml } from '../../lib/print';
import type { CashMove, Settings } from '../../lib/types';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, PasswordInput, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import { MOVE_NEEDS_LABEL, MOVE_REASONS, moveReason, moveTitle } from './bills';

const esc = (x: unknown) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** a slip for the drawer, signed by whoever takes or brings the cash */
export function printMove(m: CashMove, st: Settings): void {
  const d = new Date(m.at || Date.now());
  const row = (a: string, b: string, cls = '') => '<div class="r ' + cls + '"><span>' + esc(a) + '</span><span>' + esc(b) + '</span></div>';
  printHtml('<div class="c big">' + esc((st.name || 'Au Village').toUpperCase()) + '</div><div class="c b">' + (m.kind === 'out' ? 'BON DE SORTIE DE CAISSE' : 'BON D’APPORT EN CAISSE') + '</div><hr>'
    + row(d.toLocaleDateString('fr-FR') + ' ' + hm(d), m.who || '') + (m.approvedBy ? row('Validé par', m.approvedBy) : '')
    + '<hr>' + row(moveReason(m), '') + (m.label ? '<div>' + esc(m.label) + '</div>' : '')
    + row('MONTANT', fmt(m.amount) + ' F', 'b big') + (m.status === 'cancelled' ? '<div class="c b">ANNULÉ</div>' : '')
    + '<hr><div>Signature :</div><br><br><hr>');
}

export function MovesSheet({ moves, expected, settings, initial, onClose, onCancel }: {
  moves: CashMove[]; expected: number; settings: Settings; initial?: 'out' | 'in'; onClose: () => void; onCancel: (id: string) => void;
}) {
  const store = getStore(), me = store.me!;
  const self = me.access.includes('admin') || me.perms.includes('tiroir');
  const [kind, setKind] = useState<'out' | 'in'>(initial || 'out');
  const [reason, setReason] = useState(''), [label, setLabel] = useState(''), [amount, setAmount] = useState('');
  const [user, setUser] = useState(''), [pass, setPass] = useState(''), [err, setErr] = useState('');
  const n = parseInt(amount || '0', 10) || 0;
  const needAuth = kind === 'out' && !self;
  const verb = kind === 'out' ? 'le retrait' : 'l’apport';

  const pick = (k: 'out' | 'in') => { setKind(k); setReason(''); setErr(''); };
  const go = () => {
    const u = user.trim().toLowerCase(), words = label.trim();
    if (!reason) return setErr('Choisissez le motif.');
    if (MOVE_NEEDS_LABEL.includes(reason) && !words) return setErr('Précisez le motif en quelques mots.');
    if (!n) return setErr('Indiquez le montant.');
    if (kind === 'out' && n > expected) return setErr('Le tiroir ne contient que ' + money(Math.max(0, expected)) + '.');
    if (needAuth && (!u || !pass)) return setErr('Identifiant et mot de passe du manager requis pour une sortie de caisse.');
    const id = 'mv-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const m: CashMove = { id, kind, reason, label: words, amount: n, status: 'ok', who: me.short, at: Date.now(), ...(store.state.shift?.id ? { shiftId: store.state.shift.id } : {}) };
    const title = moveTitle(m);
    store.update(d => {
      if (!d.shift || d.shift.closed) return;
      d.moves = (d.moves || []).concat([m]);
      return { kind: 'cash', text: (kind === 'out' ? 'Sortie de caisse · ' : 'Apport en caisse · ') + title + ' · ' + money(n) };
    }, {
      ...(needAuth ? { auth: { user: u, password: pass } } : {}),
      onDone: data => {
        toast((kind === 'out' ? 'Retrait' : 'Apport') + ' enregistré · ' + money(n));
        const saved = (data.assigned && data.assigned['move:' + id]) || m;
        if (kind === 'out') setTimeout(() => printMove(saved, settings), 30);
      },
    });
    setReason(''); setLabel(''); setAmount(''); setUser(''); setPass(''); setErr('');
  };

  return (
    <Sheet title="Retraits et apports" sub={'Dans le tiroir : ' + money(expected) + ' attendus'} onClose={onClose} width="xwide" className="cash-moves-sheet">
      <div className="cash-moves">
        <div className="cash-moves-form">
          <Seg block value={kind} onChange={pick} options={[['out', 'Retrait'], ['in', 'Apport']]} />
          <Field label="Motif">
            <div className="chips">{MOVE_REASONS[kind].map(([k, l]) => <Chip key={k} on={reason === k} onClick={() => { setReason(k); setErr(''); }}>{l}</Chip>)}</div>
          </Field>
          <Field label="Montant">
            <TextInput className="cash-float" value={amount} inputMode="numeric" placeholder="0 F"
              onChange={e => { setAmount(e.target.value.replace(/\D/g, '').slice(0, 9)); setErr(''); }} onKeyDown={e => { if (e.key === 'Enter') go(); }} />
            <div className="chips">{[1000, 5000, 10000, 20000, 50000].map(v => <Chip key={v} size="sm" onClick={() => { setAmount(String(v)); setErr(''); }}>{fmt(v)}</Chip>)}</div>
          </Field>
          <Field label={MOVE_NEEDS_LABEL.includes(reason) ? 'Précision' : 'Précision (facultatif)'}>
            <TextInput value={label} maxLength={160} onChange={e => { setLabel(e.target.value); setErr(''); }}
              placeholder={kind === 'out' ? 'ex. Tomates, piment · remis à Afi' : 'ex. Monnaie de la banque'} />
          </Field>
          {needAuth && (
            <div className="grid-2">
              <TextInput value={user} onChange={e => { setUser(e.target.value); setErr(''); }} placeholder="Identifiant du manager" autoComplete="off" autoCapitalize="none" />
              <PasswordInput value={pass} onChange={v => { setPass(v); setErr(''); }} placeholder="Mot de passe du manager" autoComplete="off" />
            </div>
          )}
          {err && <ErrorLine>{err}</ErrorLine>}
          <Btn variant="primary" size="lg" block icon={kind === 'out' ? 'north_east' : 'south_west'} onClick={go}>
            {n ? 'Enregistrer ' + verb + ' · ' + money(n) : 'Enregistrer ' + verb}
          </Btn>
          {kind === 'out' && <span className="faint small">Un bon de sortie s’imprime pour être signé et rangé dans le tiroir.</span>}
        </div>
        <div className="cash-moves-list">
          <b className="cash-moves-h">Cette caisse</b>
          {moves.length ? (
            <div className="scroll">
              {moves.map(m => {
                const canc = m.status === 'cancelled';
                return (
                  <div key={m.id} className={cx('cash-move', m.kind, canc && 'cancelled')}>
                    <span className="ico"><Icon name={m.kind === 'out' ? 'north_east' : 'south_west'} /></span>
                    <span className="grow">
                      <b>{moveTitle(m)}</b>
                      <span className="muted">
                        {m.at ? hm(m.at) : 'Envoi…'}{m.who ? ' · ' + m.who : ''}{m.approvedBy ? ' · validé par ' + m.approvedBy : ''}
                        {canc ? ' · annulé par ' + (m.cancelledBy || 'le manager') + (m.cancelReason ? ' (' + m.cancelReason + ')' : '') : ''}
                      </span>
                    </span>
                    <span className="amt tnum">{(m.kind === 'out' ? '−' : '+') + money(m.amount)}</span>
                    <button type="button" className="icon-btn plain" title="Imprimer le bon" aria-label="Imprimer le bon" onClick={() => printMove(m, settings)}><Icon name="print" /></button>
                    {!canc && !m.expenseId && m.at != null && (
                      <button type="button" className="icon-btn plain" title="Annuler · manager" aria-label="Annuler le mouvement" onClick={() => onCancel(m.id)}><Icon name="block" /></button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : <Empty small icon="swap_vert" title="Aucun mouvement">Les retraits et apports de cette caisse s’affichent ici.</Empty>}
        </div>
      </div>
    </Sheet>
  );
}

export function MoveCancelSheet({ m, onClose }: { m: CashMove; onClose: () => void }) {
  const store = getStore(), me = store.me!, mgr = me.access.includes('admin');
  const [user, setUser] = useState(''), [pass, setPass] = useState(''), [reason, setReason] = useState(''), [err, setErr] = useState('');
  const go = () => {
    const why = reason.trim(), u = user.trim().toLowerCase();
    if (!mgr && (!u || !pass)) return setErr('Identifiant et mot de passe du manager requis.');
    if (!why) return setErr('Indiquez le motif de l’annulation.');
    store.update(d => {
      const x = (d.moves || []).find(y => y.id === m.id);
      if (!x || x.status === 'cancelled') return;
      x.status = 'cancelled'; x.cancelReason = why;
      return { kind: 'cash', text: (m.kind === 'out' ? 'Sortie' : 'Apport') + ' annulé · ' + moveTitle(m) + ' · ' + money(m.amount) + ' · ' + why };
    }, { ...(mgr ? {} : { auth: { user: u, password: pass } }), onDone: () => toast('Mouvement annulé') });
    onClose();
  };
  return (
    <Sheet title="Annuler un mouvement · manager" sub={(m.kind === 'out' ? 'Retrait' : 'Apport') + ' · ' + moveTitle(m) + ' · ' + money(m.amount)} onClose={onClose}
      foot={<Btn variant="danger" size="lg" block onClick={go}>Confirmer l’annulation</Btn>}>
      {!mgr && (
        <div className="grid-2">
          <TextInput value={user} onChange={e => { setUser(e.target.value); setErr(''); }} placeholder="Identifiant du manager" autoComplete="off" autoCapitalize="none" />
          <PasswordInput value={pass} onChange={v => { setPass(v); setErr(''); }} placeholder="Mot de passe du manager" autoComplete="off" />
        </div>
      )}
      <TextInput value={reason} onChange={e => { setReason(e.target.value); setErr(''); }} placeholder="Motif de l’annulation" />
      <p className="muted small">Le mouvement reste dans l’historique, marqué annulé, et ne compte plus dans le montant attendu dans le tiroir.</p>
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}
