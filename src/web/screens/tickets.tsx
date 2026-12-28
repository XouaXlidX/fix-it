import type { ComponentChildren } from 'preact';
import { demo, type Payment, type Repair } from '../api';
import { date, dateTime, dt, SHOP, STATUS, tel } from '../format';
import { ErrorText, Icon, useLoad } from '../ui';

function Paper({ back, children }: { back: string; children: ComponentChildren }) {
  return (
    <>
      <div class="title noprint">
        <a class="back" style="margin-bottom:0" href={back}><Icon n="back" />Retour à la réparation</a>
        <div class="actions">
          {demo
            ? <small>L’impression fonctionne dans la vraie application.</small>
            : <button type="button" onClick={() => print()}><Icon n="print" />Imprimer ou PDF</button>}
        </div>
      </div>
      <article class="ticket">
        <img src="./logo-print.svg" alt="Fix’it" width="150" />
        <p>{SHOP.address}<br />{SHOP.phone}</p>
        {children}
      </article>
    </>
  );
}

const Line = ({ k, v, big }: { k: string; v: string; big?: boolean }) => (
  <div class={big ? 'big' : ''}><dt>{k}</dt><dd>{v}</dd></div>
);

export function RepairTicket({ id }: { id: string }) {
  const { data: r, error } = useLoad<Repair>(`/repairs/${id}`);
  if (!r) return <ErrorText>{error}</ErrorText>;
  return (
    <Paper back={`#reparation-${id}`}>
      <h1>{r.ref}</h1>
      <dl>
        <Line k="Reçue le" v={dateTime(r.received_at)} />
        <Line k="Client" v={r.client_name} />
        {r.client_phone && <Line k="Tél." v={tel(r.client_phone)} />}
        <Line k="Appareil" v={[r.brand, r.model].filter(Boolean).join(' ')} />
        {r.imei && <Line k="IMEI" v={r.imei} />}
        <Line k="Panne" v={r.issue} />
        {r.device_state && <Line k="État" v={r.device_state} />}
        {r.accessories && <Line k="Laissé avec" v={r.accessories} />}
        {r.promised_at && <Line k="Prévue pour le" v={date(r.promised_at)} />}
        {r.status !== 'en_attente' && <Line k="Statut" v={STATUS[r.status]} />}
      </dl>
      <dl>
        <Line k="Prix total" v={dt(r.total)} />
        <Line k="Payé" v={dt(r.paid)} />
        <Line k="Reste" v={dt(r.remaining)} big />
      </dl>
      <p>Gardez ce ticket pour retirer votre appareil.</p>
    </Paper>
  );
}

export function PaymentTicket({ id }: { id: string }) {
  const { data: p, error } = useLoad<Payment>(`/payments/${id}`);
  if (!p) return <ErrorText>{error}</ErrorText>;
  return (
    <Paper back={`#reparation-${p.repair_id}`}>
      <h1>Reçu {p.ref}</h1>
      {p.voided_at && <p class="stamp">Paiement annulé</p>}
      <dl>
        <Line k="Date" v={dateTime(p.created_at)} />
        <Line k="Client" v={p.client_name ?? ''} />
        <Line k="Réparation" v={p.repair_ref ?? ''} />
        <Line k="Appareil" v={[p.brand, p.model].filter(Boolean).join(' ')} />
      </dl>
      <dl>
        <Line k="Reçu en espèces" v={dt(p.amount)} big />
        <Line k="Prix total" v={dt(p.repair_total ?? 0)} />
        <Line k="Reste aujourd’hui" v={dt(p.repair_remaining ?? 0)} />
      </dl>
      <p>Merci de votre confiance.</p>
    </Paper>
  );
}
