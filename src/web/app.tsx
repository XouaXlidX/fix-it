
import { useEffect, useState } from 'preact/hooks';
import { demo, onAuthLost } from './api';
import { CashView } from './screens/cash';
import { ClientView, Clients } from './screens/clients';
import { Gate } from './screens/gate';
import { Home } from './screens/home';
import { NewRepair, Repairs, RepairView } from './screens/repairs';
import { Settings } from './screens/settings';
import { ProductView, Stock } from './screens/stock';
import { PaymentTicket, RepairTicket } from './screens/tickets';
import { Icon, useRoute } from './ui';

const NAV = [
  ['accueil', 'Accueil', 'home'],
  ['reparations', 'Réparations', 'wrench'],
  ['clients', 'Clients', 'people'],
  ['stock', 'Stock', 'cash'],
  ['caisse', 'Caisse', 'cash'],
  ['reglages', 'Réglages', 'gear'],
] as const;

const FILTER: Record<string, string> = {
  'en-attente': 'en_attente',
  'en-cours': 'en_cours',
  toutes: '',
};

const ROUTE_PREFIXES = [
  'reparations',
  'reparation',
  'nouvelle',
  'ticket',
  'recu',
  'client',
  'produit',
] as const;

function Screen({
  route,
  onLock,
}: {
  route: string;
  onLock: () => void;
}) {
  const prefix = ROUTE_PREFIXES.find(
    (item) => route.startsWith(`${item}-`),
  );

  const name = prefix ?? route;
  const arg = prefix ? route.slice(prefix.length + 1) : '';

  switch (name) {
    case 'reparations':
      return <Repairs filter={arg ? FILTER[arg] ?? arg : 'actives'} />;

    case 'nouvelle':
      return <NewRepair />;

    case 'reparation':
      return <RepairView key={arg} id={arg} />;

    case 'ticket':
      return <RepairTicket key={arg} id={arg} />;

    case 'recu':
      return <PaymentTicket key={arg} id={arg} />;

    case 'clients':
      return <Clients />;

    case 'client':
      return <ClientView key={arg} id={arg} />;

    case 'stock':
      return <Stock />;

    case 'produit':
      return <ProductView key={arg} id={arg} />;

    case 'caisse':
      return <CashView />;

    case 'reglages':
      return <Settings onLock={onLock} />;

    default:
      return <Home />;
  }
}

const SECTION: Record<string, string> = {
  nouvelle: 'reparations',
  reparation: 'reparations',
  ticket: 'reparations',
  recu: 'reparations',
  client: 'clients',
  produit: 'stock',
};

export function App() {
  const route = useRoute();
  const [open, setOpen] = useState(demo);
  const [ready, setReady] = useState(demo);

  useEffect(() => onAuthLost(() => setOpen(false)), []);

  const lock = () => setOpen(false);
  const prefix = ROUTE_PREFIXES.find(
    (item) => route.startsWith(`${item}-`),
  );
  const base = prefix ?? route;
  const section = SECTION[base] ?? base;

  return (
    <>
      {!open && (
        <Gate
          onOpen={() => {
            setOpen(true);
            setReady(true);
            dispatchEvent(new Event('fixit:refresh'));
          }}
        />
      )}

      {ready && (
        <div class="shell" hidden={!open}>
          <nav class="side" aria-label="Menu">
            <img src="./logo.svg" alt="Fix'it" width="150" />

            {NAV.map(([r, l, i]) => (
              <a
                key={r}
                href={`#${r}`}
                aria-current={section === r ? 'page' : undefined}
              >
                <Icon n={i} />
                <span>{l}</span>
              </a>
            ))}
          </nav>

          <main>
            {demo && (
              <p class="demo noprint">
                Démonstration, données inventées
              </p>
            )}

            <Screen route={route} onLock={lock} />
          </main>
        </div>
      )}
    </>
  );
}
