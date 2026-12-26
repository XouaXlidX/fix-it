import { demo, get, post } from '../api';
import { today } from '../format';
import { ErrorText, useSave } from '../ui';

export function Settings({ onLock }: { onLock: () => void }) {
  const save = useSave();
  const download = () => save.run(async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await get('/backup'))], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `fixit-sauvegarde-${today()}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  return (
    <>
      <div class="title"><h1>Réglages</h1></div>
      {demo ? <p class="notice">Démonstration avec des données inventées. Tout s’efface quand vous rechargez la page. La sauvegarde, le mot de passe et le PIN sont dans la vraie application.</p> : <>
        <section><h2>Sauvegarde</h2><p>Télécharge toutes vos données dans un fichier. Il contient les noms et numéros des clients : gardez-le dans un endroit sûr.</p>
          <div class="actions"><button disabled={save.busy} onClick={download}>Télécharger la sauvegarde</button></div></section>
        <section><h2>Sécurité</h2><p>L’application se verrouille seule après 15 minutes sans utilisation.</p>
          <div class="actions"><button class="ghost" onClick={() => save.run(async () => { await post('/auth/lock'); onLock(); })}>Verrouiller</button>
            <button class="ghost" onClick={() => save.run(async () => { await post('/auth/logout'); onLock(); })}>Se déconnecter</button></div></section>
        <ErrorText>{save.error}</ErrorText></>}
    </>
  );
}
