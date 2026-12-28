import type { ComponentChildren } from 'preact';
import type { CashSession, Repair } from '../api';
import { date, dt } from '../format';
import { Badge, ErrorText, Icon, useLoad } from '../ui';

type Dash = {
  cash: CashSession | null;
  day: { income: number; expenses: number };
  month: { income: number; expenses: number };
  debts: { total: number; n: number };
  late: Repair[];
  counts: Partial<Record<Repair['status'], number>>;
};

export function Home({ onNewRepair }: { onNewRepair?: () => void }) {
  const { data: d, error } = useLoad<Dash>('/dashboard');
  const { data: active } = useLoad<Repair[]>('/repairs?status=actives');

  if (!d) {
    return (
      <>
        <div class="title"><div><h1>Tableau de bord</h1><p>Chargement des indicateurs…</p></div></div>
        <ErrorText>{error}</ErrorText>
      </>
    );
  }

  const ready = active?.filter((r) => r.status === 'terminee') ?? [];

  return (
    <div class="stack">
      <div class="title" style="margin-bottom:0">
        <div>
          <h1>Tableau de bord</h1>
          <p>Vue d’ensemble de la caisse, des réparations et des urgences du jour.</p>
        </div>
        <div class="actions">
          <a class="button outline" href="#caisse"><Icon n="cash" />Caisse</a>
          {onNewRepair ? (
            <button type="button" onClick={onNewRepair}><Icon n="plus" />Nouvelle réparation</button>
          ) : (
            <a class="button" href="#nouvelle"><Icon n="plus" />Nouvelle réparation</a>
          )}
        </div>
      </div>

      <ErrorText>{error}</ErrorText>

      <section class="till" aria-label="Résumé financier">
        <div>
          <span>{d.cash ? 'Solde de la caisse' : 'Caisse fermée'}</span>
          <strong>{d.cash ? dt(d.cash.balance) : '—'}</strong>
          <a href="#caisse">{d.cash ? 'Gérer la caisse →' : 'Ouvrir la caisse →'}</a>
        </div>
        <dl>
          <div>
            <dt>Encaissé aujourd’hui</dt>
            <dd class="in">{dt(d.day.income)}</dd>
          </div>
          <div>
            <dt>Encaissé ce mois</dt>
            <dd>{dt(d.month.income)}</dd>
          </div>
          <div>
            <dt>Dépenses ce mois</dt>
            <dd class={d.month.expenses > 0 ? 'out' : ''}>{dt(d.month.expenses)}</dd>
          </div>
          <div>
            <dt>Dettes clients ({d.debts.n})</dt>
            <dd><a href="#reparations-dettes">{dt(d.debts.total)}</a></dd>
          </div>
        </dl>
      </section>

      <nav class="stages" aria-label="Réparations par statut" style="margin-bottom:0">
        {([
          ['en_attente', 'En attente', 'À diagnostiquer ou démarrer'],
          ['en_cours', 'En cours', 'Sur l’établi actuellement'],
          ['terminee', 'À retirer', 'Prêtes pour remise client'],
        ] as const).map(([s, label, sub]) => (
          <a key={s} href={`#reparations-${s.replace('_', '-')}`}>
            <div class="stage-meta">
              <span class={`badge ${s}`}>{label}</span>
              <small>{sub}</small>
            </div>
            <strong>{d.counts[s] ?? 0}</strong>
          </a>
        ))}
      </nav>

      <div class="cols">
        <section class="card">
          <div class="card-head">
            <div>
              <h2>Réparations en retard</h2>
              <p>Date prévue dépassée</p>
            </div>
            <span class={`badge ${d.late.length ? 'badge-danger' : 'badge-neutral'}`}>{d.late.length}</span>
          </div>
          <div class="card-body flush">
            {d.late.length ? (
              <ul class="rows">
                {d.late.map((r) => (
                  <Row key={r.id} r={r} end={<span class="late">Prévu le {date(r.promised_at!)}</span>} />
                ))}
              </ul>
            ) : (
              <p class="empty">Aucune réparation en retard.</p>
            )}
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <h2>Prêtes, à retirer</h2>
              <p>Appareils terminés en attente du client</p>
            </div>
            <span class={`badge ${ready.length ? 'badge-success' : 'badge-neutral'}`}>{ready.length}</span>
          </div>
          <div class="card-body flush">
            {ready.length ? (
              <ul class="rows">
                {ready.slice(0, 10).map((r) => (
                  <Row
                    key={r.id}
                    r={r}
                    end={
                      r.remaining
                        ? <b class="late">Reste {dt(r.remaining)}</b>
                        : <span class="badge badge-success">Payée</span>
                    }
                  />
                ))}
              </ul>
            ) : (
              <p class="empty">Rien à retirer pour le moment.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export function Row({ r, end, badge }: { r: Repair; end: ComponentChildren; badge?: boolean }) {
  return (
    <li>
      <a href={`#reparation-${r.id}`}>
        <span>
          <b class="row-title">{r.brand} {r.model}</b>
          <small>{r.client_name} · {r.ref}</small>
        </span>
        <span class="end">
          {badge && <Badge s={r.status} />}
          {end}
        </span>
      </a>
    </li>
  );
}
