// Drives the real app (wrangler dev on :8787, empty database) as the shop owner would.
// Usage: node test/e2e.ts [screenshot folder]   (needs Playwright)
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || '.';
const assert = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok', m); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR' });
  const p = await ctx.newPage();
  const errors: string[] = [];
  p.on('pageerror', (e: Error) => errors.push(String(e)));
  p.on('console', (m: any) => { if (m.type() === 'error' && !/40\d|42\d|INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });
  await p.goto('http://localhost:8787/');
  await p.fill('#token', 'dev-setup-token'); await p.fill('#new-password', 'un mot de passe long'); await p.fill('#new-pin', '4821');
  await p.screenshot({ path: out + '/setup.png' });
  await p.click('text=Créer le compte');
  await p.waitForSelector('.till');
  assert(await p.isVisible('text=Caisse fermée'), 'first run lands on the dashboard');
  await p.click('.side >> text=Caisse'); await p.fill('#opening', '100'); await p.click('button:has-text("Ouvrir la caisse")');
  await p.waitForSelector('text=Doit contenir');
  await p.goto('http://localhost:8787/#nouvelle');
  await p.fill('#phone', '10 555 001'); await p.fill('#name', 'Sami Exemple'); await p.fill('#brand', 'Samsung'); await p.fill('#model', 'A14');
  await p.fill('#issue', 'Écran cassé'); await p.fill('#parts', '85'); await p.fill('#labour', '30,5');
  assert(await p.inputValue('#total') === '115,5', 'total follows parts + labour');
  await p.fill('#deposit', '50');

  // Lock from "another tab" while the form is half filled: nothing typed may be lost.
  await p.evaluate(() => fetch('/api/auth/lock', { method: 'POST' }));
  await p.click('text=Enregistrer et voir le ticket');
  await p.waitForSelector('#pin'); await p.fill('#pin', '0000'); await p.click('text=Déverrouiller');
  await p.waitForSelector('text=PIN incorrect'); await p.fill('#pin', '4821'); await p.click('text=Déverrouiller');
  await p.waitForSelector('#issue:visible');
  assert(await p.inputValue('#issue') === 'Écran cassé', 'form survives the lock');

  // Network drop on save, then retry.
  await ctx.setOffline(true); await p.click('text=Enregistrer et voir le ticket'); await p.waitForSelector('text=Pas de connexion');
  await ctx.setOffline(false); await p.click('text=Enregistrer et voir le ticket');
  await p.waitForSelector('.ticket');
  assert(/R-\d\d-0001/.test(await p.innerText('.ticket')) && /65,500/.test(await p.innerText('.ticket')), 'ticket shows number and remaining');
  const pdf = await p.pdf({ width: '80mm', height: '200mm', printBackground: true }); writeFileSync(out + '/ticket.pdf', pdf);
  await p.click('.back'); await p.waitForSelector('.flow');
  await p.click('.flow >> text=En cours'); await p.waitForSelector('.flow [aria-current]:has-text("En cours")');
  await p.click('.flow >> text=Terminée'); await p.waitForSelector('text=Prévenir le client');
  await p.click('.flow >> text=Livrée'); await p.waitForSelector('dialog'); await p.click('text=Encaisser maintenant');
  await p.waitForSelector('#amount'); assert(await p.inputValue('#amount') === '65,5', 'payment is prefilled with the rest');
  await p.click('dialog button:has-text("Encaisser")'); await p.waitForSelector('dialog', { state: 'detached' });
  await p.waitForSelector('.due:has-text("0 DT")');
  await p.click('.flow >> text=Livrée'); await p.waitForSelector('.flow [aria-current]:has-text("Livrée")');
  await p.click('.side >> text=Caisse'); await p.waitForSelector('.till strong:has-text("215,500")'); assert(true, 'caisse = 100 + 50 + 65,5');
  await p.click('button:has-text("Dépense")'); await p.fill('#m-amount', '12,5'); await p.fill('#m-label', 'Colle'); await p.click('dialog >> text=Enregistrer');
  await p.waitForSelector('.till strong:has-text("203")');
  await p.click('text=Fermer la caisse'); await p.fill('#counted', '200'); await p.waitForSelector('dialog >> text=Manque 3');
  await p.click('dialog button:has-text("Fermer la caisse")'); await p.waitForSelector('text=Fermetures précédentes'); assert(true, 'closing shows the gap');
  await p.goto('http://localhost:8787/#reglages');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('text=Télécharger la sauvegarde')]);
  assert(/fixit-sauvegarde-.*\.json/.test(d.suggestedFilename()), 'backup downloads');
  await p.click('text=Se déconnecter'); await p.waitForSelector('#password'); await p.fill('#password', 'un mot de passe long'); await p.click('text=Se connecter');
  await p.waitForSelector('text=Réglages'); assert(true, 'logs back in');
  console.log('page errors:', errors);
  await b.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
