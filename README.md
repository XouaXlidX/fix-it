# Fix'it Finance

Shop management for Fix'it (phone repair, El Kef). One web app used by the phone and the PC, French UI.

- **Server:** Cloudflare Worker (Hono) + D1 (SQLite). Free plan: 5 GB, 100,000 rows written per day, 7 days of point-in-time restore.
- **Screens:** Preact, installable on Android (PWA). Needs internet; screens open offline but saving does not.
- **Money** is stored in millimes, never as decimals.

## Rules the server enforces
- A payment needs an open caisse and can never exceed what is left to pay.
- Payments are never deleted. Voiding keeps the row and takes the cash back out.
- Every creation carries an id made on the device, so a retry never duplicates.
- If phone and PC edit the same repair, the second save is refused instead of overwriting.
- Every change is written to `audit_logs`.

## Commands
Needs Node 22.18 or newer.
```
npm install
cp .dev.vars.example .dev.vars      # Windows: copy .dev.vars.example .dev.vars
npm run dev          # http://localhost:8787, setup code: dev-setup-token
npm run check        # types
npm test             # API tests on the real Workers runtime
node test/e2e.ts    # browser run, needs `npm run dev` on an empty database and Playwright
npm run build:demo   # dist-demo/fixit-demo.html: one file, invented data, opens with a double click
```

## First deployment
1. Free Cloudflare account, then `npx wrangler login`.
2. `npx wrangler d1 create fixit-finance`, put the id in `wrangler.jsonc`.
3. `npx wrangler secret put SETUP_TOKEN`, then `APP_SECRET` and `BACKUP_TOKEN` (long random values, keep a copy of APP_SECRET).
4. `npm run deploy`, open the address, create the password and PIN.

## Backup and restore
- `GET /api/backup/nightly` with `Authorization: Bearer <BACKUP_TOKEN>` returns all shop data as JSON (no passwords).
- Restore into an empty, migrated database: `node scripts/restore.ts backup.json > restore.sql`, then
  `npx wrangler d1 execute fixit-finance --remote --file restore.sql`.

## Where things are
- `migrations/` database tables. Add a new numbered file for each change, never edit `0001`.
- `src/worker/shop.ts` all shop rules and API routes, `auth.ts` password and PIN, `backup.ts` export.
- `src/web/screens/` one file per screen, `src/web/ui.tsx` shared pieces, `src/web/style.css` colours and layout.
- `src/web/format.ts` shop address and phone printed on tickets.
- `test/api.test.ts` every money rule has a test. Run them before each deployment.

## Data location
This version keeps the data online (Cloudflare), not only on the shop PC as the first spec said. That is what lets the
phone work with the PC off without syncing two databases. Decide this before entering real client names and numbers.

## Next steps
- Step 2: stock by lot (oldest first, manual override), purchases, suppliers, sales, returns and exchanges, parts used in repairs.
- Step 3: reports, A4 invoices, Arabic, expense categories.
- Not done: nightly copy script on the shop PC, saving while offline.
