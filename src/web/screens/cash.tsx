import { useRef, useState } from 'preact/hooks';
import { post, type CashSession, type Movement } from '../api';
import { dateTime, dt, dtInput, KIND, parseDt } from '../format';
import { Dialog, ErrorText, Icon, Money, Text, useLoad, useSave } from '../ui';

type Cash = { session: CashSession | null; movements: Movement[]; history: CashSession[]; last_counted: number };
type OutKind = 'expense' | 'withdrawal' | 'deposit';
const gap = (n: number) => (n === 0 ? 'Juste' : n > 0 ? `Surplus ${dt(n)}` : `Manque ${dt(-n)}`);

export function CashView() {
  const { data, error, reload } = useLoad<Cash>('/cash');
  const [modal, setModal] = useState<OutKind | 'open' | 'close' | null>(null);

  if (!data) {
    return (
      <>
        <div class="title"><div><h1>Caisse</h1><p>Chargement…</p></div></div>
        <ErrorText>{error}</ErrorText>
      </>
    );
  }

  const s = data.session;
  const done = () => { setModal(null); void reload(); };
  const sum = (k: Movement['kind']) => data.movements.filter((m) => m.kind === k).reduce((n, m) => n + m.amount, 0);

  return (
    <div class="stack">
      <div class="title" style="margin-bottom:0">
        <div>
          <h1>Caisse</h1>
          <p>Suivi des espèces, dépenses, retraits et clôtures journalières.</p>
        </div>
        <div class="actions">
          {s ? (
            <>
              <button type="button" onClick={() => setModal('expense')}><Icon n="trendingDown" />Dépense</button>
              <button type="button" class="outline" onClick={() => setModal('withdrawal')}>Retrait personnel</button>
              <button type="button" class="outline" onClick={() => setModal('deposit')}><Icon n="plus" />Ajouter de l’argent</button>
              <button type="button" class="danger-outline" onClick={() => setModal('close')}>Fermer la caisse</button>
            </>
          ) : (
            <button type="button" onClick={() => setModal('open')}>
              <Icon n="wallet" />Ouvrir la caisse
            </button>
          )}
        </div>
      </div>

      <ErrorText>{error}</ErrorText>

      {s ? (
        <>
          <section class="till">
            <div>
              <span>Doit contenir</span>
              <strong>{dt(s.balance)}</strong>
              <small>Ouverte le {dateTime(s.opened_at)}</small>
            </div>
            <dl>
              <div><dt>Fond de caisse</dt><dd>{dt(s.opening_amount + sum('deposit'))}</dd></div>
              <div><dt>Encaissé</dt><dd class="in">{dt(sum('payment') - sum('payment_void'))}</dd></div>
              <div><dt>Dépenses</dt><dd class={sum('expense') ? 'out' : ''}>{dt(sum('expense'))}</dd></div>
              <div><dt>Retraits personnels</dt><dd>{dt(sum('withdrawal'))}</dd></div>
            </dl>
          </section>

          <section class="card">
            <div class="card-head">
              <div>
                <h2>Mouvements de la session</h2>
                <p>Entrées et sorties depuis l’ouverture</p>
              </div>
              <span class="badge badge-neutral">{data.movements.length}</span>
            </div>
            <div class="card-body flush">
              {data.movements.length ? (
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>Détails</th>
                        <th>Date & heure</th>
                        <th class="num-col">Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.movements.map((m) => (
                        <tr key={m.id}>
                          <td>
                            <span class={`badge ${m.direction === 'in' ? 'badge-success' : 'badge-neutral'}`}>
                              {KIND[m.kind]}
                            </span>
                          </td>
                          <td>
                            {[m.client_name, m.label].filter(Boolean).join(' · ') || <span class="text-muted">—</span>}
                          </td>
                          <td class="text-muted">{dateTime(m.created_at)}</td>
                          <td class={`num-col ${m.direction}`}>
                            <b>{m.direction === 'in' ? '+' : '−'} {dt(m.amount)}</b>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p class="empty">Aucun mouvement depuis l’ouverture.</p>
              )}
            </div>
          </section>
        </>
      ) : (
        <section class="card">
          <div class="empty-state">
            <div class="empty-icon"><Icon n="wallet" /></div>
            <h3>La caisse est fermée</h3>
            <p>
              Ouvrez la caisse pour encaisser les réparations, enregistrer des ventes ou noter des dépenses.
              {data.last_counted ? ` Dernier comptage : ${dt(data.last_counted)}.` : ''}
            </p>
            <button type="button" onClick={() => setModal('open')}>
              <Icon n="wallet" />Ouvrir la caisse
            </button>
          </div>
        </section>
      )}

      {!!data.history.length && (
        <section class="card">
          <div class="card-head">
            <div>
              <h2>Fermetures précédentes</h2>
              <p>Historique des 31 dernières clôtures</p>
            </div>
          </div>
          <div class="card-body flush">
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Clôturée le</th>
                    <th class="num-col">Attendu</th>
                    <th class="num-col">Compté</th>
                    <th class="num-col">Écart</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {data.history.map((h) => (
                    <tr key={h.id}>
                      <td><b>{dateTime(h.closed_at!)}</b></td>
                      <td class="num-col">{dt(h.expected_amount!)}</td>
                      <td class="num-col">{dt(h.counted_amount!)}</td>
                      <td class="num-col">
                        <span class={`badge ${h.difference! < 0 ? 'badge-danger' : h.difference! > 0 ? 'badge-warning' : 'badge-success'}`}>
                          {gap(h.difference!)}
                        </span>
                      </td>
                      <td class="text-muted">{h.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {modal === 'open' && <OpenCashModal last={data.last_counted} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'close' && s && <Close s={s} onClose={() => setModal(null)} onDone={done} />}
      {modal && modal !== 'close' && modal !== 'open' && <Move kind={modal} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}

function OpenCashModal({ last, onClose, onDone }: { last: number; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState(dtInput(last) || '0');
  const id = useRef(crypto.randomUUID());
  const save = useSave();
  return (
    <Dialog
      title="Ouvrir la caisse"
      description="Comptez les espèces disponibles dans le tiroir-caisse avant de commencer."
      size="sm"
      onClose={onClose}
    >
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          const n = parseDt(v);
          if (n === null) throw new Error('Montant invalide');
          await post('/cash/open', { id: id.current, opening_amount: n });
          onDone();
        });
      }}>
        <Money
          id="opening"
          label="Argent dans la caisse maintenant"
          value={v}
          on={set}
          required
          hint={last ? `Dernier comptage : ${dt(last)}` : undefined}
        />
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Ouvrir la caisse</button>
        </div>
      </form>
    </Dialog>
  );
}

function Move({ kind, onClose, onDone }: { kind: OutKind; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState('');
  const [label, setLabel] = useState('');
  const id = useRef(crypto.randomUUID());
  const save = useSave();
  return (
    <Dialog title={KIND[kind]} size="sm" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          const amount = parseDt(v);
          if (!amount) throw new Error('Montant invalide');
          await post('/cash/movements', { id: id.current, kind, amount, label });
          onDone();
        });
      }}>
        <Money id="m-amount" label="Montant" value={v} on={set} required />
        <Text
          id="m-label"
          label={kind === 'expense' ? 'Pour quoi ?' : 'Note (facultatif)'}
          value={label}
          on={setLabel}
          required={kind === 'expense'}
          max={200}
        />
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Enregistrer</button>
        </div>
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
    <Dialog
      title="Fermer la caisse"
      description="Comptez réellement les espèces puis saisissez le montant constaté."
      size="sm"
      onClose={onClose}
    >
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          if (n === null) throw new Error('Montant invalide');
          await post('/cash/close', { id: s.id, counted_amount: n, note });
          onDone();
        });
      }}>
        <p>La caisse doit contenir <b>{dt(s.balance)}</b>.</p>
        <Money
          id="counted"
          label="Argent compté"
          value={v}
          on={set}
          required
          hint={n === null ? undefined : gap(n - s.balance)}
        />
        <Text id="close-note" label="Note (facultatif)" value={note} on={setNote} max={500} />
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Fermer la caisse</button>
        </div>
      </form>
    </Dialog>
  );
}
