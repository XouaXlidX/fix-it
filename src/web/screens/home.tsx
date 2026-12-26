import type { CashSession, Repair } from '../api';
import { date, dt } from '../format';
import { Badge, ErrorText, Icon, useLoad } from '../ui';

type Dash = {
  cash: CashSession | null; day: { income: number; expenses: number }; month: { income: number; expenses: number };
  debts: { total: number; n: number }; late: Repair[]; counts: Partial<Record<Repair['status'], number>>;
};
export function Home() {
  const { data: d, error } = useLoad<Dash>('/dashboard');
  const { data: active } = useLoad<Repair[]>('/repairs?status=actives');
  if (!d) return <><h1>Accueil</h1><ErrorText>{error}</ErrorText></>;
  const ready = active?.filter((r) => r.status === 'terminee') ?? [];
  return (
    <>
      <div class="title"><h1>Accueil</h1><a class="button" href="#nouvelle"><Icon n="plus" />Nouvelle réparation</a></div>
      <ErrorText>{error}</ErrorText>
      <section class="till">
        <div><span>{d.cash ? 'Solde de la caisse' : 'Caisse fermée'}</span><strong>{d.cash ? dt(d.cash.balance) : '—'}</strong>
          <a href="#caisse">{d.cash ? 'Voir la caisse' : 'Ouvrir la caisse'}</a></div>
        <dl>
          <div><dt>Encaissé aujourd’hui</dt><dd>{dt(d.day.income)}</dd></div>
          <div><dt>Encaissé ce mois</dt><dd>{dt(d.month.income)}</dd></div>
          <div><dt>Dépenses ce mois</dt><dd>{dt(d.month.expenses)}</dd></div>
          <div><dt>Dettes clients</dt><dd><a href="#reparations-dettes">{dt(d.debts.total)}</a></dd></div>
        </dl>
      </section>
      <nav class="stages" aria-label="Réparations par statut">
        {([['en_attente', 'En attente'], ['en_cours', 'En cours'], ['terminee', 'À retirer']] as const).map(([s, label]) =>
          <a key={s} href={`#reparations-${s.replace('_', '-')}`} class={s}><strong>{d.counts[s] ?? 0}</strong>{label}</a>)}
      </nav>
      <div class="cols">
        <section><h2>En retard</h2>
          {d.late.length ? <ul class="rows">{d.late.map((r) => <Row key={r.id} r={r} end={<span class="late">Prévu le {date(r.promised_at!)}</span>} />)}</ul> : <p class="empty">Aucune réparation en retard.</p>}
        </section>
        <section><h2>Prêtes, à retirer</h2>
          {ready.length ? <ul class="rows">{ready.slice(0, 10).map((r) => <Row key={r.id} r={r} end={<b>{r.remaining ? `Reste ${dt(r.remaining)}` : 'Payée'}</b>} />)}</ul> : <p class="empty">Rien à retirer pour le moment.</p>}
        </section>
      </div>
    </>
  );
}
export function Row({ r, end, badge }: { r: Repair; end: preact.ComponentChildren; badge?: boolean }) {
  return (
    <li><a href={`#reparation-${r.id}`}>
      <span><b>{r.brand} {r.model}</b><small>{r.client_name} · {r.ref}</small></span>
      <span class="end">{badge && <Badge s={r.status} />}{end}</span>
    </a></li>
  );
}
