import { useRef, useState } from 'preact/hooks';
import { patch, post, type Client, type Payment, type Repair } from '../api';
import { dateTime, dt, tel } from '../format';
import { Dialog, ErrorText, go, Icon, Text, useDebounced, useLoad, useSave } from '../ui';
import { Row } from './home';

export function Clients() {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const { data, error } = useLoad<Client[]>(`/clients?q=${encodeURIComponent(useDebounced(q))}`);
  return (
    <>
      <div class="title"><h1>Clients</h1><button onClick={() => setAdding(true)}><Icon n="plus" />Nouveau</button></div>
      <input id="client-search" type="search" class="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Nom ou téléphone" aria-label="Rechercher un client" />
      <ErrorText>{error}</ErrorText>
      {data && (data.length ? <ul class="rows">{data.map((c) =>
        <li key={c.id}><a href={`#client-${c.id}`}><span><b>{c.name}</b><small>{tel(c.phone)}</small></span>
          <span class="end">{c.debt ? <b class="late">Doit {dt(c.debt)}</b> : null}<small>{c.repairs as number} réparation{(c.repairs as number) > 1 ? 's' : ''}</small></span></a></li>)}</ul>
        : <p class="empty">{q ? 'Aucun résultat.' : 'Aucun client pour le moment.'}</p>)}
      {adding && <ClientForm onClose={() => setAdding(false)} onDone={(c) => go(`client-${c.id}`)} />}
    </>
  );
}
export function ClientView({ id }: { id: string }) {
  const { data: c, error, reload } = useLoad<Client & { repairs: Repair[]; payments: Payment[] }>(`/clients/${id}`);
  const [edit, setEdit] = useState(false);
  if (!c) return <ErrorText>{error}</ErrorText>;
  const debt = c.repairs.filter((r) => r.status === 'livree').reduce((n, r) => n + r.remaining, 0);
  return (
    <>
      <a class="back" href="#clients"><Icon n="back" />Clients</a>
      <div class="title"><div><h1>{c.name}</h1><p>{tel(c.phone)}</p></div><button class="ghost" onClick={() => setEdit(true)}>Modifier</button></div>
      <ErrorText>{error}</ErrorText>
      {debt > 0 && <p class="notice">Ce client doit {dt(debt)}. Ouvrez la réparation concernée pour encaisser.</p>}
      {c.notes && <p>{c.notes}</p>}
      <div class="cols">
        <section><h2>Réparations</h2>{c.repairs.length ? <ul class="rows">{c.repairs.map((r) => <Row key={r.id} r={r} badge end={<b>{r.remaining > 0 ? `Reste ${dt(r.remaining)}` : dt(r.total)}</b>} />)}</ul> : <p class="empty">Aucune réparation.</p>}</section>
        <section><h2>Paiements</h2>{c.payments.length ? <ul class="rows">{c.payments.map((p) =>
          <li key={p.id} class={p.voided_at ? 'void' : ''}><a href={`#recu-${p.id}`}><span><b>{dt(p.amount)}</b><small>{p.repair_ref} · {dateTime(p.created_at)}</small></span></a></li>)}</ul> : <p class="empty">Aucun paiement.</p>}</section>
      </div>
      {edit && <ClientForm c={c} onClose={() => setEdit(false)} onDone={() => { setEdit(false); void reload(); }} />}
    </>
  );
}
function ClientForm({ c, onClose, onDone }: { c?: Client; onClose: () => void; onDone: (c: Client) => void }) {
  const [f, setF] = useState({ name: c?.name ?? '', phone: tel(c?.phone), notes: c?.notes ?? '' });
  const id = useRef(crypto.randomUUID());
  const save = useSave();
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  return (
    <Dialog title={c ? 'Modifier le client' : 'Nouveau client'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save.run(async () => onDone(await (c ? patch<Client>(`/clients/${c.id}`, f) : post<Client>('/clients', { id: id.current, ...f })))); }}>
        <Text id="c-name" label="Nom" value={f.name} on={set('name')} required max={120} />
        <Text id="c-phone" label="Téléphone" type="tel" mode="tel" value={f.phone} on={set('phone')} />
        <Text id="c-notes" label="Notes" value={f.notes} on={set('notes')} area max={1000} />
        <ErrorText>{save.error}</ErrorText>
        <div class="actions"><button disabled={save.busy}>Enregistrer</button></div>
      </form>
    </Dialog>
  );
}
