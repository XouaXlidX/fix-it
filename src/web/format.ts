import type { Movement, Status } from './api';

/** Millimes to "1 500 DT" or "30,500 DT". */
export function dt(m: number): string {
  const abs = Math.abs(m);
  const whole = String(Math.floor(abs / 1000)).replace(/\B(?=(\d{3})+$)/g, '\u202f');
  const rest = abs % 1000;
  return `${m < 0 ? '−' : ''}${whole}${rest ? ',' + String(rest).padStart(3, '0') : ''}\u00a0DT`;
}
/** "30", "30,5" or "30.500" to millimes; null when it is not an amount. */
export function parseDt(s: string): number | null {
  const m = /^(\d{1,6})(?:[.,](\d{1,3}))?$/.exec(s.replace(/[\s\u00a0\u202f]/g, ''));
  return m ? Number(m[1]) * 1000 + Number((m[2] ?? '').padEnd(3, '0')) : null;
}
export const dtInput = (m: number) => (m ? String(m / 1000).replace('.', ',') : '');

const TZ = 'Africa/Tunis';
const d1 = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ });
const d2 = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TZ });
export const date = (iso: string) => d1.format(new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso));
export const dateTime = (iso: string) => d2.format(new Date(iso));
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

export const tel = (p: string | null | undefined) =>
  !p ? '' : p.length === 8 ? `${p.slice(0, 2)} ${p.slice(2, 5)} ${p.slice(5)}` : `+${p}`;
export const whatsapp = (p: string, msg: string) => `https://wa.me/${p.length === 8 ? '216' + p : p}?text=${encodeURIComponent(msg)}`;

export const STATUS: Record<Status, string> = {
  en_attente: 'En attente', en_cours: 'En cours', terminee: 'Terminée', livree: 'Livrée', annulee: 'Annulée',
};
export const KIND: Record<Movement['kind'], string> = {
  payment: 'Paiement client', payment_void: 'Remboursement', expense: 'Dépense du magasin', withdrawal: 'Retrait personnel', deposit: 'Ajout en caisse',
};
export const SHOP = { name: 'Fix’it', address: 'Barnoussa, en face de Chahia, El\u00a0Kef\u00a07100', phone: '+216 29 138 489' };
