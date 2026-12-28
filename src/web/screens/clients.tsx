import { useRef, useState } from 'preact/hooks';
import { patch, post, type Client, type Payment, type Repair } from '../api';
import { dateTime, dt, tel } from '../format';
import { Dialog, ErrorText, go, Icon, Text, useDebounced, useLoad, useSave } from '../ui';
import { Row } from './home';

export function Clients() {
  const [q, setQ] = useState('');
  const [modal, setModal] = useState<'new' | Client | null>(null);
  const { data, error, reload } = useLoad<Client[]>(`/clients?q=${encodeURIComponent(useDebounced(q))}`);

  return (
    <>
      <div class="title">
        <div>
          <h1>Clients</h1>
          <p>Répertoire clients, historique des réparations et suivi des dettes.</p>
        </div>
        <div class="actions">
          <button type="button" onClick={() => setModal('new')}>
            <Icon n="plus" />Nouveau client
          </button>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-wrap">
          <Icon n="search" />
          <input
            id="client-search"
            type="search"
            class="search"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
            placeholder="Rechercher par nom ou téléphone…"
            aria-label="Rechercher un client"
          />
        </div>
      </div>

      <ErrorText>{error}</ErrorText>

      {data && (
        <div class="card">
          {data.length ? (
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Téléphone</th>
                    <th class="num-col">Réparations</th>
                    <th class="num-col">Solde dû</th>
                    <th class="act-col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <a class="row-link" href={`#client-${c.id}`}>
                          <span class="row-title">{c.name}</span>
                          {c.notes && <span class="row-sub">{c.notes.slice(0, 60)}</span>}
                        </a>
                      </td>
                      <td class="num">{tel(c.phone) || '—'}</td>
                      <td class="num-col">
                        <span class="badge badge-neutral">
                          {c.repairs as number} dossier{(c.repairs as number) > 1 ? 's' : ''}
                        </span>
                      </td>
                      <td class="num-col">
                        {c.debt ? <b class="late">{dt(c.debt)}</b> : <span class="text-muted">0 DT</span>}
                      </td>
                      <td class="act-col">
                        <div class="actions" style="justify-content:flex-end">
                          <a class="button outline sm" href={`#client-${c.id}`}>Fiche</a>
                          <button type="button" class="subtle icon-btn sm" onClick={() => setModal(c)} aria-label="Modifier">
                            <Icon n="edit" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div class="empty-state">
              <div class="empty-icon"><Icon n="people" /></div>
              <h3>{q ? 'Aucun résultat' : 'Aucun client enregistré'}</h3>
              <p>{q ? 'Aucun client ne correspond à votre recherche.' : 'Ajoutez votre premier client ou créez une réparation.'}</p>
              {!q && (
                <button type="button" class="sm" onClick={() => setModal('new')}>
                  <Icon n="plus" />Nouveau client
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {modal === 'new' && (
        <ClientForm
          onClose={() => setModal(null)}
          onDone={(c) => { setModal(null); go(`client-${c.id}`); }}
        />
      )}
      {modal && modal !== 'new' && (
        <ClientForm
          c={modal}
          onClose={() => setModal(null)}
          onDone={() => { setModal(null); void reload(); }}
        />
      )}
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
      <a class="back" href="#clients"><Icon n="back" />Retour aux clients</a>

      <div class="title">
        <div>
          <h1>{c.name}</h1>
          <p>{tel(c.phone) || 'Téléphone non renseigné'}</p>
        </div>
        <div class="actions">
          <button type="button" class="outline" onClick={() => setEdit(true)}>
            <Icon n="edit" />Modifier
          </button>
        </div>
      </div>

      <ErrorText>{error}</ErrorText>

      {debt > 0 && (
        <div class="notice">
          <span>Ce client doit <b>{dt(debt)}</b>. Ouvrez la réparation concernée pour encaisser.</span>
        </div>
      )}

      {c.notes && (
        <div class="card" style="margin-bottom:20px">
          <div class="card-body">
            <small style="display:block;margin-bottom:4px;font-weight:600;text-transform:uppercase;letter-spacing:.04em">Notes</small>
            <p style="margin:0;white-space:pre-line">{c.notes}</p>
          </div>
        </div>
      )}

      <div class="cols">
        <section class="card">
          <div class="card-head">
            <h2>Réparations</h2>
            <span class="badge badge-neutral">{c.repairs.length}</span>
          </div>
          <div class="card-body flush">
            {c.repairs.length ? (
              <ul class="rows">
                {c.repairs.map((r) => (
                  <Row key={r.id} r={r} badge end={<b>{r.remaining > 0 ? `Reste ${dt(r.remaining)}` : dt(r.total)}</b>} />
                ))}
              </ul>
            ) : (
              <p class="empty">Aucune réparation.</p>
            )}
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <h2>Paiements</h2>
            <span class="badge badge-neutral">{c.payments.length}</span>
          </div>
          <div class="card-body flush">
            {c.payments.length ? (
              <ul class="rows">
                {c.payments.map((p) => (
                  <li key={p.id} class={p.voided_at ? 'void' : ''}>
                    <a href={`#recu-${p.id}`}>
                      <span>
                        <b class="row-title">{dt(p.amount)}</b>
                        <small>{p.repair_ref} · {dateTime(p.created_at)}</small>
                      </span>
                      <span class="end">
                        <span class="badge badge-neutral">Reçu</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p class="empty">Aucun paiement.</p>
            )}
          </div>
        </section>
      </div>

      {edit && (
        <ClientForm
          c={c}
          onClose={() => setEdit(false)}
          onDone={() => { setEdit(false); void reload(); }}
        />
      )}
    </>
  );
}

function ClientForm({ c, onClose, onDone }: { c?: Client; onClose: () => void; onDone: (c: Client) => void }) {
  const [f, setF] = useState({ name: c?.name ?? '', phone: tel(c?.phone), notes: c?.notes ?? '' });
  const id = useRef(crypto.randomUUID());
  const save = useSave();
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));

  return (
    <Dialog
      title={c ? 'Modifier le client' : 'Nouveau client'}
      description="Coordonnées et remarques associées à la fiche client."
      size="sm"
      onClose={onClose}
    >
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () =>
          onDone(await (c ? patch<Client>(`/clients/${c.id}`, f) : post<Client>('/clients', { id: id.current, ...f }))),
        );
      }}>
        <Text id="c-name" label="Nom" value={f.name} on={set('name')} required max={120} placeholder="Nom complet" />
        <Text id="c-phone" label="Téléphone" type="tel" mode="tel" value={f.phone} on={set('phone')} placeholder="ex: 20 123 456" />
        <Text id="c-notes" label="Notes" value={f.notes} on={set('notes')} area max={1000} placeholder="Remarques facultatives…" />
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Enregistrer</button>
        </div>
      </form>
    </Dialog>
  );
}
