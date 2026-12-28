import { useEffect, useState } from 'preact/hooks';
import { get, newSalt, post, stretch } from '../api';
import { ErrorText, Icon, Text, useSave } from '../ui';

type Status = { state: 'setup' | 'login' | 'locked' | 'open'; salt: string | null };

/** Setup, password and PIN screens. The app stays mounted behind, so a half-filled form survives a lock. */
export function Gate({ onOpen }: { onOpen: () => void }) {
  const [st, setSt] = useState<Status>();
  const [a, setA] = useState('');
  const [pin, setPin] = useState('');
  const [token, setToken] = useState('');
  const save = useSave();
  const load = () => save.run(async () => {
    const s = await get<Status>('/auth/status');
    if (s.state === 'open') onOpen(); else setSt(s);
  });
  useEffect(() => { void load(); }, []);

  const submit = (e: Event) => {
    e.preventDefault();
    if (!st) return load();
    return save.run(async () => {
      if (st.state === 'setup') {
        if (a.length < 10) throw new Error('Mot de passe : 10 caractères minimum');
        if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN : 4 à 8 chiffres');
        const salt = newSalt();
        await post('/auth/setup', { setup_token: token.trim(), salt, password_key: await stretch(a, salt, 'pw'), pin_key: await stretch(pin, salt, 'pin') });
      } else if (st.state === 'login') {
        await post('/auth/login', { password_key: await stretch(a, st.salt!, 'pw') });
      } else {
        try {
          await post('/auth/unlock', { pin_key: await stretch(pin, st.salt!, 'pin') });
        } catch (err) {
          setPin('');
          if ((err as { status?: number }).status === 401) setSt({ ...st, state: 'login' });
          throw err;
        }
      }
      onOpen();
    });
  };

  return (
    <main class="gate">
      <div class="gate-card">
        <div class="gate-banner">
          <img src="./logo.svg" alt="Fix’it" />
        </div>
        <form onSubmit={submit}>
          {st?.state === 'setup' && (
            <>
              <h1>Première installation</h1>
              <p class="gate-desc">Configurez votre compte propriétaire pour sécuriser la boutique.</p>
              <Text id="token" label="Code d’installation" value={token} on={setToken} required placeholder="Entrez le code SETUP_TOKEN" />
              <Text id="new-password" label="Nouveau mot de passe" type="password" auto="new-password" value={a} on={setA} required hint="10 caractères minimum" />
              <Text id="new-pin" label="Code PIN rapide" type="password" mode="numeric" value={pin} on={setPin} required hint="4 à 8 chiffres, pour déverrouiller rapidement" />
            </>
          )}
          {st?.state === 'login' && (
            <>
              <h1>Connexion</h1>
              <p class="gate-desc">Entrez votre mot de passe pour accéder à Fix’it Finance.</p>
              <Text id="password" label="Mot de passe" type="password" auto="current-password" value={a} on={setA} required placeholder="••••••••••" />
            </>
          )}
          {st?.state === 'locked' && (
            <>
              <h1>Session verrouillée</h1>
              <p class="gate-desc">Saisissez votre code PIN pour reprendre votre travail.</p>
              <Text id="pin" label="Code PIN" type="password" mode="numeric" value={pin} on={setPin} required placeholder="••••" />
            </>
          )}
          <ErrorText>{save.error}</ErrorText>
          <button type="submit" disabled={save.busy}>
            <Icon n={st?.state === 'locked' ? 'lock' : 'check'} />
            {save.busy ? 'Un instant…' : !st ? 'Réessayer' : st.state === 'setup' ? 'Créer le compte' : st.state === 'locked' ? 'Déverrouiller' : 'Se connecter'}
          </button>
          {st?.state === 'locked' && (
            <button type="button" class="link" onClick={() => setSt({ ...st, state: 'login' })}>
              Utiliser le mot de passe
            </button>
          )}
        </form>
      </div>
    </main>
  );
}
