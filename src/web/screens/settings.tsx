import { demo, get, post } from '../api';
import { today } from '../format';
import { ErrorText, Icon, useSave, useTheme } from '../ui';

export function Settings({
  onLock,
  onLogout,
}: {
  onLock: () => void;
  onLogout?: () => Promise<void>;
}) {
  const save = useSave();
  const { theme, setTheme } = useTheme();

  const download = () => save.run(async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await get('/backup'))], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `fixit-sauvegarde-${today()}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });

  return (
    <div class="stack">
      <div class="title" style="margin-bottom:0">
        <div>
          <h1>Réglages</h1>
          <p>Apparence de l’interface, sauvegarde des données et sécurité de la session.</p>
        </div>
      </div>

      {demo && (
        <div class="notice" style="margin-bottom:0">
          <span>Démonstration avec des données inventées. Tout s’efface quand vous rechargez la page. La sauvegarde, le mot de passe et le PIN sont actifs dans la vraie application.</span>
        </div>
      )}

      <div class="cols">
        <section class="card">
          <div class="card-head">
            <div>
              <h2>Apparence (shadcn-admin)</h2>
              <p>Choisissez le mode d’affichage de l’interface</p>
            </div>
          </div>
          <div class="card-body">
            <div class="actions">
              <button
                type="button"
                class={theme === 'light' ? '' : 'outline'}
                onClick={() => setTheme('light')}
              >
                <Icon n="sun" />Mode clair
              </button>
              <button
                type="button"
                class={theme === 'dark' ? '' : 'outline'}
                onClick={() => setTheme('dark')}
              >
                <Icon n="moon" />Mode sombre
              </button>
            </div>
          </div>
        </section>

        {!demo && (
          <section class="card">
            <div class="card-head">
              <div>
                <h2>Sauvegarde complète</h2>
                <p>Export JSON de toutes les tables de la boutique</p>
              </div>
            </div>
            <div class="card-body">
              <p class="text-muted">
                Télécharge toutes vos données dans un fichier JSON. Il contient les noms et numéros des clients : conservez-le dans un endroit sûr.
              </p>
              <div class="actions">
                <button type="button" disabled={save.busy} onClick={download}>
                  <Icon n="download" />Télécharger la sauvegarde
                </button>
              </div>
            </div>
          </section>
        )}

        {!demo && (
          <section class="card">
            <div class="card-head">
              <div>
                <h2>Sécurité & Session</h2>
                <p>Verrouillage automatique après 15 minutes d’inactivité</p>
              </div>
            </div>
            <div class="card-body">
              <p class="text-muted">
                Verrouillez rapidement l’écran avec votre code PIN ou fermez complètement la session.
              </p>
              <div class="actions">
                <button
                  type="button"
                  class="outline"
                  disabled={save.busy}
                  onClick={() => save.run(async () => { await post('/auth/lock'); onLock(); })}
                >
                  <Icon n="lock" />Verrouiller
                </button>
                <button
                  type="button"
                  class="danger"
                  disabled={save.busy}
                  onClick={() => save.run(async () => {
                    if (onLogout) await onLogout();
                    else { await post('/auth/logout'); onLock(); }
                  })}
                >
                  <Icon n="logout" />Se déconnecter
                </button>
              </div>
            </div>
          </section>
        )}
      </div>

      <ErrorText>{save.error}</ErrorText>
    </div>
  );
}
