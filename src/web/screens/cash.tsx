import { useRef, useState } from 'preact/hooks';
import { post, type CashSession, type Movement } from '../api';
import { dateTime, dt, dtInput, KIND, parseDt } from '../format';
import { Dialog, ErrorText, Money, Text, useLoad, useSave } from '../ui';

type Cash = { session: CashSession | null; movements: Movement[]; history: CashSession[]; last_counted: number };
type OutKind = 'expense' | 'withdrawal' | 'deposit';
const gap = (n: number) => (n === 0 ? 'Juste' : n > 0 ? `Surplus ${dt(n)}` : `Manque ${dt(-n)}`);

export function CashView() {
  const { data, error, reload } = useLoad<Cash>('/cash');
  const [modal, setModal] = useState<OutKind | 'close' | null>(null);
  if (!data) return <><h1>Caisse</h1><ErrorText>{error}</ErrorText></>;
  const s = data.session;
  const done = () => { setModal(null); void reload(); };
  const sum = (k: Movement['kind']) => data.movements.filter((m) => m.kind === k).reduce((n, m) => n + m.amount, 0);
  return (
    <>
      <div class="title"><h1>Caisse</h1></div>
      <ErrorText>{error}</ErrorText>
      {s ? <>
        <section class="till">
          <div><span>Doit contenir</span><strong>{dt(s.balance)}</strong><small>Ouverte le {dateTime(s.opened_at)}</small></div>
          <dl>
            <div><dt>Fond de caisse</dt><dd>{dt(s.opening_amount + sum('deposit'))}</dd></div>
            <div><dt>Encaissé</dt><dd>{dt(sum('payment') - sum('payment_void'))}</dd></div>
            <div><dt>Dépenses</dt><dd>{dt(sum('expense'))}</dd></div>
            <div><dt>Retraits personnels</dt><dd>{dt(sum('withdrawal'))}</dd></div>
          </dl>
        </section>
        <div class="actions"><button onClick={() => setModal('expense')}>Dépense</button><button class="ghost" onClick={() => setModal('withdrawal')}>Retrait personnel</button>
          <button class="ghost" onClick={() => setModal('deposit')}>Ajouter de l’argent</button><button class="ghost" onClick={() => setModal('close')}>Fermer la caisse</button></div>
        <h2>Mouvements</h2>
        {data.movements.length ? <ul class="rows">{data.movements.map((m) =>
          <li key={m.id}><div><span><b>{KIND[m.kind]}</b><small>{dateTime(m.created_at)}{m.client_name && ` · ${m.client_name}`}{m.label && ` · ${m.label}`}</small></span>
            <b class={`end ${m.direction}`}>{m.direction === 'in' ? '+' : '−'} {dt(m.amount)}</b></div></li>)}</ul> : <p class="empty">Aucun mouvement depuis l’ouverture.</p>}
      </> : <Open last={data.last_counted} onDone={done} />}
      {!!data.history.length && <><h2>Fermetures précédentes</h2><ul class="rows">{data.history.map((h) =>
        <li key={h.id}><div><span><b>{dateTime(h.closed_at!)}</b><small>Attendu {dt(h.expected_amount!)} · compté {dt(h.counted_amount!)}{h.note && ` · ${h.note}`}</small></span>
          <b class={`end ${h.difference! < 0 ? 'out' : ''}`}>{gap(h.difference!)}</b></div></li>)}</ul></>}
      {modal === 'close' && s && <Close s={s} onClose={() => setModal(null)} onDone={done} />}
      {modal && modal !== 'close' && <Move kind={modal} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}
function Open({ last, onDone }: { last: number; onDone: () => void }) {
  const [v, set] = useState(dtInput(last) || '0');
  const id = useRef(crypto.randomUUID());
  const save = useSave();
  return (
    <form class="page" onSubmit={(e) => { e.preventDefault(); void save.run(async () => {
      const n = parseDt(v);
      if (n === null) throw new Error('Montant invalide');
      await post('/cash/open', { id: id.current, opening_amount: n });
      onDone();
    }); }}>
      <fieldset><legend>Ouvrir la caisse</legend>
        <Money id="opening" label="Argent dans la caisse maintenant" value={v} on={set} required hint={last ? `Dernier comptage : ${dt(last)}` : undefined} />
      </fieldset>
      <ErrorText>{save.error}</ErrorText><div class="actions"><button disabled={save.busy}>Ouvrir la caisse</button></div>
    </form>
  );
}
function Move({ kind, onClose, onDone }: { kind: OutKind; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState('');
  const [label, setLabel] = useState('');
  const id = useRef(crypto.randomUUID());
  const save = useSave();
  return (
    <Dialog title={KIND[kind]} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save.run(async () => {
        const amount = parseDt(v);
        if (!amount) throw new Error('Montant invalide');
        await post('/cash/movements', { id: id.current, kind, amount, label });
        onDone();
      }); }}>
        <Money id="m-amount" label="Montant" value={v} on={set} required />
        <Text id="m-label" label={kind === 'expense' ? 'Pour quoi ?' : 'Note (facultatif)'} value={label} on={setLabel} required={kind === 'expense'} max={200} />
        <ErrorText>{save.error}</ErrorText><div class="actions"><button disabled={save.busy}>Enregistrer</button></div>
      </form>
    </Dialog>
  );
}
function Close({ s, onClose, onDone }: { s: CashSession; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState('');
  const [note, setNote] = useState('');
  const save = useSave();
  const n = v.trim() ? parseDt(v) : null;
  return (
    <Dialog title="Fermer la caisse" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save.run(async () => {
        if (n === null) throw new Error('Montant invalide');
        await post('/cash/close', { id: s.id, counted_amount: n, note });
        onDone();
      }); }}>
        <p>La caisse doit contenir <b>{dt(s.balance)}</b>. Comptez l’argent, puis entrez le vrai montant.</p>
        <Money id="counted" label="Argent compté" value={v} on={set} required hint={n === null ? undefined : gap(n - s.balance)} />
        <Text id="close-note" label="Note (facultatif)" value={note} on={setNote} max={500} />
        <ErrorText>{save.error}</ErrorText><div class="actions"><button disabled={save.busy}>Fermer la caisse</button></div>
      </form>
    </Dialog>
  );
}
