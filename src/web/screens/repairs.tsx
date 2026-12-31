import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { demo, patch, post, type CashSession, type Client, type Payment, type Repair, type Status } from '../api';
import { date, dateTime, dt, dtInput, parseDt, STATUS, tel, today, whatsapp } from '../format';
import { Badge, Dialog, ErrorText, Icon, Money, Text, useDebounced, useLoad, useSave } from '../ui';

const FILTERS = [
  ['actives', 'Actives'],
  ['en_attente', 'En attente'],
  ['en_cours', 'En cours'],
  ['terminee', 'À retirer'],
  ['livree', 'Livrées'],
  ['dettes', 'Dettes'],
  ['', 'Toutes'],
] as const;

const BRANDS = [
  'Samsung', 'Apple', 'Xiaomi', 'Oppo', 'Infinix', 'Tecno',
  'Huawei', 'Honor', 'Realme', 'Vivo', 'Nokia', 'PC portable',
];

export function Repairs({ filter, onNewRepair }: { filter: string; onNewRepair: () => void }) {
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const { data, error } = useLoad<Repair[]>(`/repairs?status=${query ? '' : filter}&q=${encodeURIComponent(query)}`);

  return (
    <>
      <div class="title">
        <div>
          <h1>Réparations</h1>
          <p>Suivi des dossiers clients, statuts d’atelier et encaissements.</p>
        </div>
        <div class="actions">
          <button type="button" onClick={onNewRepair}>
            <Icon n="plus" />Nouvelle réparation
          </button>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-wrap">
          <Icon n="search" />
          <input
            id="search"
            type="search"
            class="search"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
            placeholder="Nom, téléphone, modèle, IMEI ou numéro…"
            aria-label="Rechercher une réparation"
          />
        </div>
        {!query && (
          <nav class="chips" aria-label="Filtrer par statut">
            {FILTERS.map(([k, l]) => (
              <a
                key={k}
                href={`#reparations-${(k || 'toutes').replace('_', '-')}`}
                aria-current={k === filter ? 'page' : undefined}
              >
                {l}
              </a>
            ))}
          </nav>
        )}
      </div>

      <ErrorText>{error}</ErrorText>

      {data && (
        <div class="card">
          {data.length ? (
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Référence & Appareil</th>
                    <th>Client</th>
                    <th>Statut</th>
                    <th>Reçue / Prévue</th>
                    <th class="num-col">Total</th>
                    <th class="num-col">Reste</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((r) => {
                    const isLate =
                      r.promised_at &&
                      r.promised_at < today() &&
                      (r.status === 'en_attente' || r.status === 'en_cours');
                    return (
                      <tr key={r.id}>
                        <td>
                          <a class="row-link" href={`#reparation-${r.id}`}>
                            <span class="row-title">{r.brand} {r.model}</span>
                            <span class="row-sub">{r.ref} · {r.issue.slice(0, 60)}{r.issue.length > 60 ? '…' : ''}</span>
                          </a>
                        </td>
                        <td>
                          <a class="row-link" href={`#client-${r.client_id}`}>
                            <span class="row-title">{r.client_name}</span>
                            <span class="row-sub">{tel(r.client_phone) || '—'}</span>
                          </a>
                        </td>
                        <td><Badge s={r.status} /></td>
                        <td>
                          <span class="row-sub" style="margin:0;color:var(--fg)">{dateTime(r.received_at)}</span>
                          {r.promised_at && (
                            <span class={`row-sub${isLate ? ' late' : ''}`}>
                              Prévue : {date(r.promised_at)}
                            </span>
                          )}
                        </td>
                        <td class="num-col">{dt(r.total)}</td>
                        <td class="num-col">
                          {r.remaining > 0
                            ? <b class="late">{dt(r.remaining)}</b>
                            : <span class="badge badge-success">Soldée</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div class="empty-state">
              <div class="empty-icon"><Icon n="wrench" /></div>
              <h3>{query ? 'Aucun résultat' : 'Aucune réparation ici'}</h3>
              <p>{query ? 'Essayez avec un autre nom, modèle ou numéro.' : 'Créez un dossier de réparation pour démarrer le suivi.'}</p>
              {!query && (
                <button type="button" class="sm" onClick={onNewRepair}>
                  <Icon n="plus" />Nouvelle réparation
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

const blank = {
  phone: '', name: '', brand: '', model: '', imei: '', device_state: '',
  accessories: '', issue: '', diagnosis: '', parts: '', labour: '',
  total: '', deposit: '', promised_at: '',
};

type LcdSearchResult = {
  lcd_id: string; reference: string; technology: string; brand: string; model: string;
  model_code: string | null; status: 'verified' | 'claimed' | 'needs_check'; source_label: string; source_url: string | null; verified_at: string | null;
  product_id: string | null; sku: string | null; product_name: string | null;
  purchase_price: number | null; sale_price: number | null; stock_quantity: number | null; stock_min: number | null;
};
export function NewRepairModal({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (r: Repair) => void;
}) {
  const [f, setF] = useState(blank);
  const [client, setClient] = useState<Client>();
  const [totalTouched, setTouched] = useState(false);
  const ids = useRef({ repair: crypto.randomUUID(), client: crypto.randomUUID(), deposit: crypto.randomUUID() });
  const save = useSave();

  const set = (k: keyof typeof blank) => (v: string) => setF((o) => {
    const n = { ...o, [k]: v };
    if (!totalTouched && (k === 'parts' || k === 'labour')) {
      n.total = dtInput((parseDt(n.parts) ?? 0) + (parseDt(n.labour) ?? 0));
    }
    return n;
  });

  const lookupName = useDebounced(client ? '' : f.name.trim().length >= 2 ? f.name.trim() : '');
  const lookupPhone = useDebounced(client ? '' : f.phone.replace(/\D/g, '').length >= 4 ? f.phone.replace(/\D/g, '') : '');
  const lookupPath = lookupName || lookupPhone
    ? `/clients?name=${encodeURIComponent(lookupName)}&phone=${encodeURIComponent(lookupPhone)}`
    : null;
  const { data: found } = useLoad<Client[]>(lookupPath);
  const lcdQuery = useDebounced(f.model.trim().length >= 2 ? f.model.trim() : '');
  const { data: lcdMatches, error: lcdError } = useLoad<LcdSearchResult[]>(
    lcdQuery ? `/stock/lcd/search?q=${encodeURIComponent(lcdQuery)}` : null,
  );
  const { data: cash } = useLoad<{ session: CashSession | null }>('/cash');

  const cents = (label: string, v: string) => {
    const n = v.trim() ? parseDt(v) : 0;
    if (n === null) throw new Error(`${label} : montant invalide`);
    return n;
  };

  const submit = (e: Event) => {
    e.preventDefault();
    void save.run(async () => {
      const deposit = cents('Avance', f.deposit);
      const r = await post<Repair>('/repairs', {
        id: ids.current.repair,
        ...(client ? { client_id: client.id } : { client: { id: ids.current.client, name: f.name, phone: f.phone } }),
        brand: f.brand,
        model: f.model,
        imei: f.imei,
        device_state: f.device_state,
        accessories: f.accessories,
        issue: f.issue,
        diagnosis: f.diagnosis,
        parts_price: cents('Pièces', f.parts),
        labour_price: cents('Main-d’œuvre', f.labour),
        total: cents('Total', f.total),
        promised_at: f.promised_at || null,
        ...(deposit ? { deposit: { id: ids.current.deposit, amount: deposit } } : {}),
      });
      onDone(r);
    });
  };

  return (
    <Dialog
      title="Nouvelle réparation"
      description="Renseignez le client, l’appareil et le tarif convenu."
      size="lg"
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div class="form-section">
          <div class="form-section-title">Client</div>
          <div class="grid">
            {client ? (
              <div class="picked wide">
                <span>
                  <b>{client.name}</b>
                  <small>{tel(client.phone)}</small>
                </span>
                <button type="button" class="outline sm" onClick={() => setClient(undefined)}>Changer</button>
              </div>
            ) : (
              <>
                <Text id="phone" label="Téléphone" type="tel" mode="tel" value={f.phone} on={set('phone')} placeholder="ex: 20 123 456" />
                <Text id="name" label="Nom du client" value={f.name} on={set('name')} required max={120} placeholder="Nom complet" />
                {(lookupName || lookupPhone) && !!found?.length && (
                  <ul class="suggest wide">
                    {found.slice(0, 4).map((c) => (
                      <li key={c.id}>
                        <button type="button" onClick={() => setClient(c)}>
                          <b>{c.name}</b>&nbsp;{tel(c.phone)}
                          <small>Déjà client{c.debt ? `, dette ${dt(c.debt)}` : ''}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-title">Appareil</div>
          <div class="grid">
            <Text id="brand" label="Marque" value={f.brand} on={set('brand')} required list={BRANDS} max={60} placeholder="Samsung, Apple…" />
            <Text id="model" label="Modèle" value={f.model} on={set('model')} max={80} placeholder="Galaxy A14, iPhone 13…" />
            {lcdQuery && (
              <div class="wide" style="border:1px solid var(--border);border-radius:10px;padding:12px">
                <b>Correspondances du catalogue LCD</b>
                {lcdError && <p class="text-muted">Recherche LCD momentanément indisponible.</p>}
                {!lcdError && !lcdMatches?.length && <p class="text-muted">Aucune correspondance trouvée dans le catalogue pour ce modèle.</p>}
                {!!lcdMatches?.length && (
                  <ul class="rows">
                    {lcdMatches.map((lcd) => (
                      <li key={lcd.lcd_id + "-" + (lcd.product_id ?? "none")}>
                        <div><span>
                          <b>{lcd.reference} · {lcd.technology}</b>
                          <small>{lcd.status === 'verified' ? 'Vérifié' : lcd.status === 'claimed' ? 'Déclaré par le fournisseur — non testé' : 'À vérifier — non testé'}</small>
                          <small>{lcd.brand} {lcd.model}{lcd.model_code ? ` · ${lcd.model_code}` : ""}</small>
                          <small>{lcd.product_name ?? "Produit stock non lié"} · Stock : {lcd.stock_quantity ?? 0}</small>
                          <small>{lcd.sale_price == null ? "Prix de vente non renseigné" : `Prix : ${dt(lcd.sale_price)}`}</small>
                          <small>Source : {lcd.source_label}</small>
                        </span></div>
                      </li>
                    ))}
                  </ul>
                )}
                <p class="text-muted" style="margin:8px 0 0">La recherche ne modifie pas le stock. Les correspondances déclarées par le fournisseur ne sont pas garanties : vérifiez le modèle et le code avant utilisation. La sortie sera enregistrée uniquement après confirmation de l’utilisation.</p>
              </div>
            )}
            <Text id="issue" label="Panne déclarée" value={f.issue} on={set('issue')} required area wide max={1000} placeholder="Décrivez le problème constaté…" />
            <Text id="device_state" label="État à la réception" value={f.device_state} on={set('device_state')} hint="Rayures, vitre fissurée, ne s’allume pas…" max={500} />
            <Text id="accessories" label="Accessoires laissés" value={f.accessories} on={set('accessories')} hint="Chargeur, coque, carte SIM…" max={200} />
            <Text id="imei" label="IMEI (facultatif)" mode="numeric" value={f.imei} on={set('imei')} max={20} />
            <Text id="promised_at" label="Prévue pour le" type="date" value={f.promised_at} on={set('promised_at')} />
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-title">Tarification & Avance</div>
          <div class="grid four">
            <Money id="parts" label="Pièces" value={f.parts} on={set('parts')} />
            <Money id="labour" label="Main-d’œuvre" value={f.labour} on={set('labour')} />
            <Money id="total" label="Prix total" value={f.total} on={(v) => { setTouched(true); set('total')(v); }} />
            <Money id="deposit" label="Avance reçue" value={f.deposit} on={set('deposit')} />
          </div>
          {cash && !cash.session && (
            <p class="notice" style="margin:4px 0 0">
              <span>La caisse est fermée. Ouvrez-la pour encaisser une avance.</span>
              <a href="#caisse" onClick={onClose}>Ouvrir la caisse</a>
            </p>
          )}
        </div>

        <ErrorText>{save.error}</ErrorText>

        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>
            {save.busy ? 'Enregistrement…' : 'Enregistrer et voir le ticket'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const FLOW: Status[] = ['en_attente', 'en_cours', 'terminee', 'livree'];

export function RepairView({ id }: { id: string }) {
  const { data: r, error, reload } = useLoad<Repair>(`/repairs/${id}`);
  const [modal, setModal] = useState<'pay' | 'edit' | 'deliver' | 'cancel' | Payment | null>(null);
  const save = useSave();

  const move = (status: Status, note?: string) => save.run(async () => {
    try {
      await patch(`/repairs/${id}`, { base: r!.updated_at, status, note });
      setModal(null);
    } finally {
      await reload();
    }
  });

  const done = () => { setModal(null); void reload(); };
  if (!r) return <ErrorText>{error}</ErrorText>;

  const device = [r.brand, r.model].filter(Boolean).join(' ');
  const facts: [string, string | null][] = [
    ['Panne déclarée', r.issue],
    ['Diagnostic', r.diagnosis],
    ['État à la réception', r.device_state],
    ['Accessoires laissés', r.accessories],
    ['IMEI', r.imei],
    ['Reçue le', dateTime(r.received_at)],
    ['Prévue pour le', r.promised_at && date(r.promised_at)],
  ];
  const late = r.promised_at && r.promised_at < today() && (r.status === 'en_attente' || r.status === 'en_cours');

  return (
    <>
      <a class="back" href="#reparations"><Icon n="back" />Retour aux réparations</a>

      <div class="title">
        <div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <h1>{device}</h1>
            <Badge s={r.status} />
          </div>
          <p>
            {r.ref} · <a class="inline-link" href={`#client-${r.client_id}`}>{r.client_name}</a>
            {r.client_phone ? ` · ${tel(r.client_phone)}` : ''}
          </p>
        </div>
        <div class="actions">
          {r.status === 'terminee' && r.client_phone && !demo && (
            <a
              class="button outline"
              target="_blank"
              rel="noopener"
              href={whatsapp(
                r.client_phone,
                `Bonjour ${r.client_name}, votre ${device} est prêt chez Fix’it (${r.ref}).${r.remaining ? ` Reste à payer : ${dt(r.remaining)}.` : ''}`,
              )}
            >
              Prévenir le client (WhatsApp)
            </a>
          )}
          <a class="button outline" href={`#ticket-${r.id}`}><Icon n="print" />Ticket</a>
          <button type="button" class="outline" onClick={() => setModal('edit')}><Icon n="edit" />Modifier</button>
        </div>
      </div>

      {r.status === 'annulee' ? (
        <div class="notice">
          <span>Réparation annulée.</span>
          <button type="button" class="outline sm" disabled={save.busy} onClick={() => move('en_attente')}>Rouvrir</button>
        </div>
      ) : (
        <ol class="flow" aria-label="Statut">
          {FLOW.map((s, i) => (
            <li key={s} class={i < FLOW.indexOf(r.status) ? 'past' : ''}>
              <button
                type="button"
                disabled={save.busy || s === r.status}
                aria-current={s === r.status ? 'step' : undefined}
                onClick={() => (s === 'livree' && r.remaining > 0 ? setModal('deliver') : move(s))}
              >
                {STATUS[s]}
              </button>
            </li>
          ))}
        </ol>
      )}

      {late && <div class="notice"><span>En retard : date prévue le {date(r.promised_at!)}.</span></div>}
      <ErrorText>{save.error || error}</ErrorText>

      <div class="cols-wide">
        <div class="stack">
          <section class="card">
            <div class="card-head">
              <h2>Détails de l’appareil</h2>
            </div>
            <div class="card-body">
              <dl class="facts">
                {facts.filter(([, v]) => v).map(([k, v]) => (
                  <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
                ))}
              </dl>
            </div>
          </section>

          <section class="card">
            <div class="card-head">
              <h2>Historique des statuts</h2>
              {r.status !== 'annulee' && r.status !== 'livree' && (
                <button type="button" class="danger-outline sm" onClick={() => setModal('cancel')}>
                  Annuler cette réparation
                </button>
              )}
            </div>
            <div class="card-body">
              <ul class="history">
                {r.events!.map((e, i) => (
                  <li key={i}>
                    <Badge s={e.status} />
                    <span>{dateTime(e.at)}{e.note && ` · ${e.note}`}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </div>

        <section class="card bill">
          <div class="card-head">
            <h2>Facturation & Paiements</h2>
            {r.remaining > 0 && (
              <button type="button" class="sm" onClick={() => setModal('pay')}>
                <Icon n="cash" />Encaisser
              </button>
            )}
          </div>
          <div class="card-body">
            <dl>
              <div><dt>Pièces</dt><dd>{dt(r.parts_price)}</dd></div>
              <div><dt>Main-d’œuvre</dt><dd>{dt(r.labour_price)}</dd></div>
              <div><dt>Prix total</dt><dd>{dt(r.total)}</dd></div>
              <div><dt>Déjà payé</dt><dd class="in">{dt(r.paid)}</dd></div>
              <div class="due"><dt>Reste à payer</dt><dd>{dt(r.remaining)}</dd></div>
            </dl>

            {r.remaining > 0 && (
              <button type="button" style="width:100%" onClick={() => setModal('pay')}>
                <Icon n="cash" />Encaisser un paiement
              </button>
            )}
          </div>

          {!!r.payments!.length && (
            <div style="border-top:1px solid var(--border)">
              <ul class="rows">
                {r.payments!.map((p) => (
                  <li key={p.id} class={p.voided_at ? 'void' : ''}>
                    <div>
                      <span>
                        <b>{dt(p.amount)}</b>
                        <small>
                          {p.ref} · {dateTime(p.created_at)}
                          {p.voided_at ? ` · annulé : ${p.void_reason}` : p.note ? ` · ${p.note}` : ''}
                        </small>
                      </span>
                      {!p.voided_at && (
                        <span class="end">
                          <a class="inline-link" href={`#recu-${p.id}`}>Reçu</a>
                          <button type="button" class="link danger" onClick={() => setModal(p)}>Annuler</button>
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {modal === 'pay' && <Pay r={r} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'edit' && <Edit r={r} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'deliver' && (
        <Dialog title="Il reste à payer" description="Confirmez la remise de l’appareil avec un solde impayé." size="sm" onClose={() => setModal(null)}>
          <p>Le client doit encore <b>{dt(r.remaining)}</b>.</p>
          <ErrorText>{save.error}</ErrorText>
          <div class="modal-footer">
            <button type="button" class="outline" disabled={save.busy} onClick={() => move('livree')}>
              Livrer et noter la dette
            </button>
            <button type="button" onClick={() => setModal('pay')}>Encaisser maintenant</button>
          </div>
        </Dialog>
      )}
      {modal === 'cancel' && (
        <Reason
          title="Annuler la réparation"
          label="Motif d’annulation"
          action="Annuler la réparation"
          onClose={() => setModal(null)}
          run={async (note) => { await patch(`/repairs/${id}`, { base: r.updated_at, status: 'annulee', note }); done(); }}
        />
      )}
      {modal && typeof modal === 'object' && (
        <Reason
          title={`Annuler le paiement de ${dt(modal.amount)}`}
          label="Motif du remboursement"
          action="Annuler et rendre l’argent"
          onClose={() => setModal(null)}
          run={async (reason) => { await post(`/payments/${modal.id}/void`, { reason }); done(); }}
        >
          <p class="text-muted">L’argent sort de la caisse et le paiement reste visible, barré, dans l’historique.</p>
        </Reason>
      )}
    </>
  );
}

function Reason(p: {
  title: string; label: string; action: string; onClose: () => void;
  run: (v: string) => Promise<void>; children?: ComponentChildren;
}) {
  const [v, set] = useState('');
  const save = useSave();
  return (
    <Dialog title={p.title} size="sm" onClose={p.onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save.run(() => p.run(v)); }}>
        {p.children}
        <Text id="reason" label={p.label} value={v} on={set} required max={200} />
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={p.onClose}>Annuler</button>
          <button type="submit" class="danger" disabled={save.busy}>{p.action}</button>
        </div>
      </form>
    </Dialog>
  );
}

function Pay({ r, onClose, onDone }: { r: Repair; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState(dtInput(r.remaining));
  const id = useRef(crypto.randomUUID());
  const save = useSave();
  return (
    <Dialog title="Encaisser" description={`Dossier ${r.ref} · ${r.client_name}`} size="sm" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          const amount = parseDt(v);
          if (!amount) throw new Error('Montant invalide');
          await post('/payments', { id: id.current, repair_id: r.id, amount });
          onDone();
        });
      }}>
        <Money id="amount" label="Montant reçu en espèces" value={v} on={set} required hint={`Reste à payer : ${dt(r.remaining)}`} />
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <a class="button outline" href="#caisse" onClick={onClose}>Voir la caisse</a>
          <button type="submit" disabled={save.busy}>Encaisser</button>
        </div>
      </form>
    </Dialog>
  );
}

function Edit({ r, onClose, onDone }: { r: Repair; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    brand: r.brand, model: r.model ?? '', imei: r.imei ?? '', issue: r.issue,
    diagnosis: r.diagnosis ?? '', device_state: r.device_state ?? '',
    accessories: r.accessories ?? '', promised_at: r.promised_at ?? '',
    parts: dtInput(r.parts_price), labour: dtInput(r.labour_price), total: dtInput(r.total),
  });
  const auto = useRef(r.total === r.parts_price + r.labour_price);
  const base = useRef(r.updated_at);
  const save = useSave();

  const set = (k: keyof typeof f) => (v: string) => setF((o) => {
    const n = { ...o, [k]: v };
    if (k === 'total') auto.current = false;
    if (auto.current && (k === 'parts' || k === 'labour')) {
      n.total = dtInput((parseDt(n.parts) ?? 0) + (parseDt(n.labour) ?? 0));
    }
    return n;
  });

  const m = (v: string) => {
    const n = v.trim() ? parseDt(v) : 0;
    if (n === null) throw new Error('Montant invalide');
    return n;
  };

  return (
    <Dialog title={`Modifier ${r.ref}`} description="Mettez à jour le diagnostic, les pièces ou le tarif." size="lg" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          const { parts, labour, total, ...rest } = f;
          await patch(`/repairs/${r.id}`, {
            base: base.current, ...rest, promised_at: f.promised_at || null,
            parts_price: m(parts), labour_price: m(labour), total: m(total),
          });
          onDone();
        });
      }}>
        <div class="grid">
          <Text id="e-diagnosis" label="Diagnostic" value={f.diagnosis} on={set('diagnosis')} area wide max={1000} />
          <Money id="e-parts" label="Pièces" value={f.parts} on={set('parts')} />
          <Money id="e-labour" label="Main-d’œuvre" value={f.labour} on={set('labour')} />
          <Money id="e-total" label="Prix total" value={f.total} on={set('total')} />
          <Text id="e-promised" label="Prévue pour le" type="date" value={f.promised_at} on={set('promised_at')} />
          <Text id="e-issue" label="Panne déclarée" value={f.issue} on={set('issue')} area wide required max={1000} />
          <Text id="e-brand" label="Marque" value={f.brand} on={set('brand')} required max={60} />
          <Text id="e-model" label="Modèle" value={f.model} on={set('model')} max={80} />
          <Text id="e-state" label="État à la réception" value={f.device_state} on={set('device_state')} max={500} />
          <Text id="e-acc" label="Accessoires laissés" value={f.accessories} on={set('accessories')} max={200} />
          <Text id="e-imei" label="IMEI" value={f.imei} on={set('imei')} mode="numeric" max={20} />
        </div>
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Enregistrer</button>
        </div>
      </form>
    </Dialog>
  );
}
