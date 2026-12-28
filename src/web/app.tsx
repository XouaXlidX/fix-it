import { useEffect, useState } from 'preact/hooks';
import { demo, onAuthLost, post } from './api';
import { CashView } from './screens/cash';
import { ClientView, Clients } from './screens/clients';
import { Gate } from './screens/gate';
import { Home } from './screens/home';
import { NewRepairModal, Repairs, RepairView } from './screens/repairs';
import { Settings } from './screens/settings';
import { ProductView, Stock } from './screens/stock';
import { PaymentTicket, RepairTicket } from './screens/tickets';
import { go, Icon, useRoute, useTheme, type IconName } from './ui';

type NavItem = readonly [route: string, label: string, icon: IconName];
const NAV_GROUPS: { title: string; items: readonly NavItem[] }[] = [
  {
    title: 'Général',
    items: [
      ['accueil', 'Tableau de bord', 'home'],
      ['reparations', 'Réparations', 'wrench'],
      ['clients', 'Clients', 'people'],
    ],
  },
  {
    title: 'Gestion',
    items: [
      ['stock', 'Stock & Ventes', 'box'],
      ['caisse', 'Caisse', 'cash'],
    ],
  },
  {
    title: 'Système',
    items: [
      ['reglages', 'Réglages', 'gear'],
    ],
  },
];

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
  'stock',
] as const;

const SECTION: Record<string, string> = {
  nouvelle: 'reparations',
  reparation: 'reparations',
  ticket: 'reparations',
  recu: 'reparations',
  client: 'clients',
  produit: 'stock',
  achats: 'stock',
  ventes: 'stock',
  fournisseurs: 'stock',
};

const TITLES: Record<string, string> = {
  accueil: 'Tableau de bord',
  reparations: 'Réparations',
  nouvelle: 'Réparations',
  reparation: 'Détail réparation',
  ticket: 'Ticket de dépôt',
  recu: 'Reçu de paiement',
  clients: 'Clients',
  client: 'Fiche client',
  stock: 'Stock & Ventes',
  achats: 'Stock & Ventes',
  ventes: 'Stock & Ventes',
  fournisseurs: 'Stock & Ventes',
  produit: 'Fiche produit',
  caisse: 'Caisse',
  reglages: 'Réglages',
};

function Screen({
  route,
  onLock,
  onLogout,
  onNewRepair,
}: {
  route: string;
  onLock: () => void;
  onLogout: () => Promise<void>;
  onNewRepair: () => void;
}) {
  const prefix = ROUTE_PREFIXES.find((item) => route.startsWith(`${item}-`));
  const name = prefix ?? route;
  const arg = prefix ? route.slice(prefix.length + 1) : '';

  switch (name) {
    case 'reparations':
    case 'nouvelle':
      return <Repairs filter={arg ? FILTER[arg] ?? arg : 'actives'} onNewRepair={onNewRepair} />;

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
      return <Stock initialTab={arg || 'produits'} />;

    case 'achats':
      return <Stock initialTab="achats" />;

    case 'ventes':
      return <Stock initialTab="ventes" />;

    case 'fournisseurs':
      return <Stock initialTab="fournisseurs" />;

    case 'produit':
      return <ProductView key={arg} id={arg} />;

    case 'caisse':
      return <CashView />;

    case 'reglages':
      return <Settings onLock={onLock} onLogout={onLogout} />;

    default:
      return <Home onNewRepair={onNewRepair} />;
  }
}

export function App() {
  const route = useRoute();
  const { theme, toggle: toggleTheme } = useTheme();
  const [open, setOpen] = useState(demo);
  const [ready, setReady] = useState(demo);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [newRepairOpen, setNewRepairOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => onAuthLost(() => setOpen(false)), []);
  useEffect(() => { setMobileOpen(false); }, [route]);

  const lock = () => setOpen(false);

  const handleLock = async () => {
    if (demo || authBusy) return;
    setAuthBusy(true);
    try {
      await post('/auth/lock');
      setOpen(false);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (demo || authBusy) return;
    setAuthBusy(true);
    try {
      await post('/auth/logout');
      setOpen(false);
    } finally {
      setAuthBusy(false);
    }
  };

  const prefix = ROUTE_PREFIXES.find((item) => route.startsWith(`${item}-`));
  const base = prefix ?? route;
  const section = SECTION[base] ?? base;
  const pageTitle = TITLES[base] ?? 'Tableau de bord';
  const showNewRepair = newRepairOpen || base === 'nouvelle';

  const closeNewRepair = () => {
    setNewRepairOpen(false);
    if (base === 'nouvelle') go('reparations');
  };

  const shellClass = `shell${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`;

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
        <div class={shellClass} hidden={!open}>
          <div class="side-backdrop" onClick={() => setMobileOpen(false)} />

          <aside class="side noprint" aria-label="Menu">
            <div class="side-brand">
              <a class="brand-link" href="#accueil">
                {collapsed ? (
                  <div class="brand-mark" aria-label="Fix'it">F<span>’</span>i</div>
                ) : (
                  <>
                    <div class="brand-logo-wrap">
                      <img src="./logo.svg" alt="Fix’it" />
                    </div>
                    <div class="brand-meta">
                      <strong>Fix’it</strong>
                      <span>Finance · El Kef</span>
                    </div>
                  </>
                )}
              </a>
            </div>

            <div class="side-scroll">
              {NAV_GROUPS.map((group) => (
                <div class="side-group" key={group.title}>
                  <div class="side-group-label">{group.title}</div>
                  <nav class="side-nav" aria-label={group.title}>
                    {group.items.map(([r, label, icon]) => (
                      <a
                        key={r}
                        href={`#${r}`}
                        title={collapsed ? label : undefined}
                        aria-current={section === r ? 'page' : undefined}
                      >
                        <Icon n={icon} />
                        <span>{label}</span>
                      </a>
                    ))}
                  </nav>
                </div>
              ))}
            </div>

            <div class="side-footer">
              <div class="side-user">
                <div class="avatar" aria-hidden="true">FX</div>
                <div class="side-user-info">
                  <strong>Propriétaire</strong>
                  <small>{demo ? 'Mode démo' : 'Session active'}</small>
                </div>
              </div>

              {!demo && (
                <div class="side-footer-actions">
                  <button
                    type="button"
                    class="outline"
                    disabled={authBusy}
                    onClick={() => void handleLock()}
                    title="Verrouiller l’écran (PIN)"
                  >
                    <Icon n="lock" />
                    <span>Verrouiller</span>
                  </button>
                  <button
                    type="button"
                    class="danger-outline"
                    disabled={authBusy}
                    onClick={() => void handleLogout()}
                    title="Se déconnecter"
                  >
                    <Icon n="logout" />
                    <span>Déconnexion</span>
                  </button>
                </div>
              )}
            </div>
          </aside>

          <div class="main-wrap">
            <header class="topbar noprint">
              <div class="topbar-left">
                <button
                  type="button"
                  class="subtle icon-btn mobile-menu-btn"
                  onClick={() => setMobileOpen((v) => !v)}
                  aria-label="Ouvrir le menu"
                >
                  <Icon n="menu" />
                </button>
                <button
                  type="button"
                  class="subtle icon-btn desktop-collapse-btn"
                  onClick={() => setCollapsed((v) => !v)}
                  aria-label={collapsed ? 'Déplier la barre latérale' : 'Replier la barre latérale'}
                  title={collapsed ? 'Déplier le menu' : 'Replier le menu'}
                >
                  <Icon n="panel" />
                </button>
                <span class="topbar-sep" aria-hidden="true" />
                <div class="breadcrumb">
                  <span>Fix’it</span>
                  <span>/</span>
                  <strong>{pageTitle}</strong>
                </div>
              </div>

              <div class="topbar-right">
                <button
                  type="button"
                  class="sm"
                  onClick={() => setNewRepairOpen(true)}
                >
                  <Icon n="plus" />
                  <span class="topbar-label">Nouvelle réparation</span>
                </button>
                <button
                  type="button"
                  class="outline icon-btn sm"
                  onClick={toggleTheme}
                  aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
                  title={theme === 'dark' ? 'Thème clair' : 'Thème sombre'}
                >
                  <Icon n={theme === 'dark' ? 'sun' : 'moon'} />
                </button>
                {!demo && (
                  <button
                    type="button"
                    class="danger-outline sm"
                    disabled={authBusy}
                    onClick={() => void handleLogout()}
                    aria-label="Déconnexion"
                    title="Se déconnecter"
                  >
                    <Icon n="logout" />
                    <span class="topbar-label">Déconnexion</span>
                  </button>
                )}
              </div>
            </header>

            <main class="content">
              {demo && (
                <div class="demo-banner noprint">
                  <Icon n="alert" />
                  <span>Mode démonstration — données inventées (réinitialisées au rechargement)</span>
                </div>
              )}

              <Screen
                route={route}
                onLock={lock}
                onLogout={handleLogout}
                onNewRepair={() => setNewRepairOpen(true)}
              />
            </main>
          </div>

          {showNewRepair && (
            <NewRepairModal
              onClose={closeNewRepair}
              onDone={(r) => {
                setNewRepairOpen(false);
                dispatchEvent(new Event('fixit:refresh'));
                go(`ticket-${r.id}`);
              }}
            />
          )}
        </div>
      )}
    </>
  );
}
