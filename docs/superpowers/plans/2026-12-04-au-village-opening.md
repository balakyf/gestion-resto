# Au Village opening system Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run real service at Au Village from Sunday 6 Dec 2026: waiter tablet → kitchen/bar screens → cashier, with a manager back-office, on several devices through one server.

**Architecture:** A Node/TypeScript backend owns all data in PostgreSQL and pushes changes over a WebSocket. The prototype screens are kept; their shared-state module (`au-village-bus.js`) is rewritten to load a server snapshot and send *changesets*: the entities a screen action touched, each with the revision it was based on. The server checks revisions (no lost updates), role rules and money rules, assigns ticket numbers, then broadcasts. Demo behaviour is removed from the screens.

**Tech Stack:** Node 22, TypeScript, Fastify 5 (`@fastify/cookie`, `@fastify/static`, `@fastify/websocket`), `pg`, Vitest, PostgreSQL 16, Playwright (pre-installed, plain scripts) for end-to-end, Docker Compose + Caddy for deployment. React 18.3.1, ReactDOM 18.3.1, `@babel/standalone` 7.29.0, Geist fonts and Material Symbols Rounded vendored from npm.

**Spec:** `docs/superpowers/specs/2026-12-04-au-village-opening-design.md`

## Global Constraints

- Deadline: usable and tested by Sunday 6 December 2026.
- UI in French; prices in FCFA including VAT 18 % (VAT on invoice = `round(total × 18 / 118)`).
- No demo data reaches production: no simulated orders, fake sales, placeholder staff/menu/tables, "any password works".
- Database starts empty except one manager created by `npm run create-manager`; a separate `npm run seed-demo` loads the prototype's menu, tables and staff for testing only.
- Original prototypes in `Restaurant Management System Design/` stay untouched; working copies live in `web/`.
- Screens load nothing from the internet (React, Babel, fonts, icons served from `web/vendor/`).
- Out of scope for opening (hide, don't build): stock, QR menu, reports/exports, expenses, payroll, campaigns, reservations, ardoises, mobile money, split bills.
- One till, one open cashier shift at a time. Business day = cashier shift.

## Review Focus

1. Two devices change the same table at the same moment (waiter adds a round while the kitchen accepts): neither change is lost; the loser's action is re-run on fresh data.
2. The tablet loses the connection mid-send and retries: exactly one ticket reaches the kitchen.
3. A cashier records a payment while no shift is open, or with less cash than the total: refused with a French message.
4. A suspended account, or a waiter session, tries to change prices, staff or a paid ticket: refused (403).
5. The kitchen screen is left open all night: after a server restart or Wi-Fi drop it reconnects by itself and shows current tickets, with the "Hors ligne" banner only while disconnected.

Each line has its test in the owning task (marked **[RF n]**).

## File Structure

```
server/
  package.json, tsconfig.json, vitest.config.ts
  migrations/001_init.sql          schema
  src/db.ts                        pool, transaction helper, migrate()
  src/auth.ts                      password hashing, sessions, login/logout/me/verify routes
  src/snapshot.ts                  buildSnapshot(user) → client shape
  src/changes.ts                   applyChangeset(user, cs): revisions, idempotency, dispatch to rules, events
  src/rules/*.ts                   one file per entity kind: order, alert, soldout, carte, floor, settings, staff, paid, shift
  src/live.ts                      WebSocket hub
  src/app.ts                       buildApp(): routes + static web/
  src/index.ts                     listen
  src/cli/create-manager.ts, src/cli/seed-demo.ts
  test/*.test.ts                   Vitest against a real Postgres (TEST_DATABASE_URL)
web/
  tablette.html, cuisine.html (also /bar via ?station=bar), caisse.html, manager.html   cleaned prototype screens
  au-village-data.js               rewritten: AV helpers + data from the server snapshot
  au-village-bus.js                rewritten: snapshot, changesets, live updates, outbox
  app/boot.js                      login gate, loads snapshot, then loads support.js
  app/boot.css                     login overlay, "Hors ligne" banner, receipt print CSS
  support.js                       prototype runtime (unchanged; CDN URLs remapped via window.__resources)
  vendor/                          react, react-dom, babel, fonts, icons
e2e/service.mjs                    multi-browser end-to-end run
deploy/Dockerfile, deploy/docker-compose.yml, deploy/Caddyfile, deploy/backup.sh
DEPLOY.md
```

## Shared contract (used by Tasks 3–9)

Entity keys and the client snapshot field they map to:

| key | snapshot field | value | who may write |
|---|---|---|---|
| `order:<tid>` | `orders[tid]` | prototype order object | tablette, cuisine, bar, caisse, admin; delete: caisse/admin, or tablette if no line was ever sent |
| `alert:<id>` | `inbox[]` (by `id`) | prototype inbox item | any signed-in user |
| `soldout:<itemId>` | `menu[itemId]` | `{out, at, by, station, name}` | cuisine, bar, admin |
| `carte` | `carte` + `carteRev` | `{cats, items}` | admin |
| `floor` | `floor` | `{zones:[{id,name}], tables:[{id,zone,seats,shape}]}` | admin |
| `settings` | `settings` | `{name, address, phone, nif, rccm, footer}` | admin |
| `staff:<id>` | `staff[]` (by `id`) | prototype staff record; `pw`/`pin` write-only | admin |
| `paid:<id>` | `paid[]` (by `id`) | prototype paid bill | create: caisse/admin; update only to cancel: admin |
| `shift` | `shift` | `{id, openedAt, float, closed, closedAt?, counted?, expected?, gap?}` | caisse/admin |

Access comes from the staff record's `access` array (`tablette`, `cuisine`, `bar`, `caisse`, `admin`) and `perms` (`remise`, `annul`, `modif`, …) exactly as in the prototype.

- `GET /api/state` → `{ me: {id, name, short, ini, access, perms}, revs: {[key]: number}, data: {orders, inbox, menu, carte, carteRev, floor, settings, staff, paid, shift, log} }` (`paid` and `log` = current shift only).
- `POST /api/changes` body `{ id: string, base: {[key]: number|null}, set: {[key]: any}, del: string[], events: {kind, text, tid?}[], auth?: {user, password} }`
  → `200 {revs, assigned}` | `409 {error, conflict: string[]}` | `403/400 {error}` (French message). Same `id` sent twice → same 200 response, applied once.
- WebSocket `GET /api/live` → server messages `{type: 'changes', set: {[key]: {value, rev}}, del: string[]}` and `{type: 'hello'}`.
- `POST /api/auth/login {user, password}` → sets `av_session` cookie; `POST /api/auth/logout`; `GET /api/auth/me`; `POST /api/auth/verify {user, password, perm}` → `{ok, name}`.

---

### Task 1: Server skeleton, database, test harness

**Files:** Create `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/migrations/001_init.sql`, `server/src/db.ts`, `server/src/app.ts`, `server/src/index.ts`, `server/test/helpers.ts`, `server/test/db.test.ts`, `.gitignore`.

**Interfaces:**
- Produces: `pool`, `tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T>`, `migrate(): Promise<void>` in `db.ts`; `buildApp(): Promise<FastifyInstance>` in `app.ts`; `resetDb()` and `appForTest()` in `test/helpers.ts`.

Schema (`001_init.sql`): `staff(id text pk, username text unique, password_hash text, pin_hash text, record jsonb, status text, rev int)`, `sessions(token text pk, staff_id text, created_at timestamptz)`, `entities(key text pk, value jsonb, rev int, updated_at timestamptz, updated_by text)`, `payments(id text pk, ticket_no int, shift_id int, total int, status text, record jsonb, rev int, paid_at timestamptz)`, `shifts(id serial pk, opened_at, opened_by, float int, closed_at, counted jsonb, expected int, gap int)`, `activity_log(id bigserial, at timestamptz, staff_id, kind, text, tid, shift_id)`, `applied_changesets(id text pk, response jsonb, at timestamptz)`, `sequence ticket_seq`, `schema_migrations(name text pk)`.

- [ ] Write `db.test.ts`: `migrate()` twice is idempotent; tables exist.
- [ ] Run `cd server && npm test` → FAIL.
- [ ] Implement `db.ts`, migration runner, `app.ts` with `GET /api/health → {ok:true}`.
- [ ] Run → PASS. Local Postgres for tests: `initdb` + `pg_ctl` in the scratchpad, `TEST_DATABASE_URL` env.
- [ ] Commit `feat(server): skeleton, schema, test harness`.

### Task 2: Accounts and sessions

**Files:** Create `server/src/auth.ts`, `server/src/cli/create-manager.ts`, `server/test/auth.test.ts`.

**Interfaces:**
- Produces: `hashSecret(s): Promise<string>`, `checkSecret(s, hash): Promise<boolean>` (node:crypto scrypt); `requireUser(req): Promise<User>` (Fastify preHandler, 401 otherwise); `type User = {id, name, short, ini, access: string[], perms: string[]}`; `verifyCredentials(user, password, perm?): Promise<User|null>`.

- [ ] Tests: login with right password sets cookie and `/api/auth/me` returns the user; wrong password → 401 `"Identifiant ou mot de passe incorrect"`; suspended account → 403 `"Compte suspendu, adressez-vous au manager"`; logout kills the session; `create-manager` creates a user with access all five screens and all perms; `/api/auth/verify` with a waiter's credentials and `perm:'remise'` → `{ok:false}`.
- [ ] Run → FAIL; implement; run → PASS.
- [ ] Commit `feat(server): accounts, sessions, create-manager`.

### Task 3: Snapshot and changeset engine

**Files:** Create `server/src/snapshot.ts`, `server/src/changes.ts`, `server/src/rules/{index,order,alert,soldout,carte,floor,settings}.ts`, `server/test/changes.test.ts`.

**Interfaces:**
- Produces: `buildSnapshot(user): Promise<Snapshot>`; `applyChangeset(user, cs): Promise<Result>`; rule shape `interface Rule { kind: string; canWrite(user, before, after, ctx): string|null /* error or null */; load?(c): Promise<Record<string,{value,rev}>>; save?(c, key, value, user, ctx): Promise<{value, assigned?}> }` — entities without `load/save` live in `entities`.
- `applyChangeset` runs in one transaction with `SELECT … FOR UPDATE` on touched keys; any `base[key]` ≠ current rev → 409 with `conflict`; writes rev+1; appends `events` to `activity_log` with the session user (client `who` ignored); stores the response under `cs.id`; afterwards calls `live.broadcast` (Task 5; a no-op until then).

- [ ] Tests: set `order:E1` with base null → 200 rev 1; second set with base 0/null → 409 **[RF 1]**; same changeset id twice → one write, same response **[RF 2]**; waiter writing `carte` → 403; waiter deleting an order that has a sent line → 403; kitchen writing `soldout:poulet` → 200 and snapshot `menu.poulet.out === true`; order discount change by a waiter without `auth` → 403 `"Mot de passe du manager requis"`, with manager `auth` → 200; snapshot `orders` keyed by table id.
- [ ] Run → FAIL; implement; run → PASS.
- [ ] Commit `feat(server): snapshot and changesets with revisions`.

### Task 4: Staff, payments, shift rules

**Files:** Create `server/src/rules/{staff,paid,shift}.ts`, `server/test/money.test.ts`, `server/test/staff.test.ts`.

**Interfaces:** Consumes the Rule shape (Task 3). `paid` save assigns `{ticket: nextval('ticket_seq'), paidAt, cashier, shiftId, total}` returned in `assigned['paid:<id>']`.

- [ ] Tests: paying with no open shift → 400 `"Ouvrez la caisse avant d’encaisser"` **[RF 3]**; `recv < total` and not on tab → 400 `"Montant reçu insuffisant"` **[RF 3]**; total recomputed server-side = Σ(qty × unit) of non-cancelled lines − discount; ticket numbers 1, 2, 3 in order; paying deletes `order:<tid>` in the same changeset; updating a paid bill other than `{status:'cancelled', cancelReason, cancelledBy}` → 403; cancelled payments excluded from shift expected cash; closing a shift stores `expected = float + Σ cash payments`, `gap = counted − expected`; second open while one is open → 409 `"Une caisse est déjà ouverte"`; staff create hashes `pw`/`pin`, snapshot never contains `pw`, `pin`, `password_hash`; suspended staff cannot log in; non-admin writing `staff:*` → 403 **[RF 4]**.
- [ ] Run → FAIL; implement; run → PASS.
- [ ] Commit `feat(server): payments, till shift, staff accounts`.

### Task 5: Live updates

**Files:** Create `server/src/live.ts`, `server/test/live.test.ts`; modify `server/src/app.ts`, `server/src/changes.ts`.

**Interfaces:** Produces `live.broadcast(msg)`; `/api/live` requires the session cookie (close 4401 otherwise).

- [ ] Test: two WS clients; a changeset from client A arrives at both as `{type:'changes', set:{'order:E1':{value, rev:1}}}`; unauthenticated socket closed with 4401.
- [ ] FAIL → implement → PASS. Commit `feat(server): live updates over WebSocket`.

### Task 6: Web shell (boot, bus, vendor, login, offline)

**Files:** Create `web/app/boot.js`, `web/app/boot.css`, `web/vendor/*` (copied from npm by `server/scripts/vendor.mjs`), rewrite `web/au-village-bus.js`, `web/au-village-data.js`; copy `support.js`; modify `server/src/app.ts` (static + routes `/tablette`, `/cuisine`, `/bar`, `/caisse`, `/manager`, `/` = links page); create `server/src/cli/seed-demo.ts`.

**Interfaces:**
- `boot.js`: sets `window.__resources` to map the three unpkg URLs to `/vendor/...`; `GET /api/auth/me`; if 401 shows the login overlay (French: "Identifiant", "Mot de passe", "Se connecter") unless the page sets `window.AV_OWN_LOGIN = true` (tablet); checks the screen is in `me.access` (else "Accès non autorisé à cet écran"); fetches `/api/state`; builds `window.AV`; then appends `support.js`.
- `window.AV` keeps every field screens read (`cats, items, byId, destByCat, zones, tables, staff, team, notes, roles, access, perms, short, ini`) with data from the snapshot; `tables` get `w,h,x,y` from an automatic grid per zone (5 per row, sizes from the prototype's `S` map); `resa`, `initial` = `{}`; `history/todayClosed/schedule` return empty; `stockSeed/carteSeed` return empty.
- `AVBus` keeps `read, update, ensure, reset, sub, beat, alive, embed, param, recipeOf, toStock, deplete, qtyText, fmtN, r3, unitPl` and adds `me()`, `online()`, `onStatus(fn)`, `call(path, body)`.
  - `update(fn)`: clone snapshot, run `fn`, diff entity values (by key, per the contract table), apply locally, notify subscribers, return the new state synchronously, enqueue `{id, base, set, del, events}`; the queue sends one at a time; on 409 → refetch state, re-run `fn` on fresh data (max 3 times) else toast "La table a été modifiée ailleurs, réessayez"; on 403/400 → refetch and show the server's message; on network failure → keep in `localStorage['av-outbox']`, retry every 3 s.
  - Live messages merge into the snapshot and notify subscribers; on socket close → banner "Hors ligne · les commandes partent dès le retour du réseau", reconnect with backoff 1→10 s, on reopen refetch `/api/state` **[RF 5]**.
  - `beat/alive` become no-ops returning `true` for `alive`.
- `seed-demo` loads the prototype's cats/items, zones/tables and team (password `demo1234`) from `Restaurant Management System Design/au-village-data.js` evaluated in a `vm` sandbox.

- [ ] Write `e2e/shell.mjs`: open `/caisse` → login overlay; sign in as manager → screen renders with no console errors and no request outside the server origin; stop and restart the server → banner appears then disappears **[RF 5]**.
- [ ] FAIL → implement → PASS. Commit `feat(web): boot, server-backed bus, vendor assets`.

### Task 7: Waiter tablet

**Files:** Create `web/tablette.html` from `Tablette Serveur.dc.html`.

- [ ] Changes: guide sidebar off; `doLogin` calls `POST /api/auth/login` then reloads state, errors shown in the existing error slot; `lock()` calls logout; current user = `AVBus.me().id`; remove simulated kitchen/bar answers and demo QR/inbox injections; reservations, QR and delivery entry points hidden; takeaway kept; outbox send ids make retries safe.
- [ ] `e2e/service.mjs` part 1: waiter signs in, opens table E1 (demo seed), adds Poulet braisé (Entier · Attiéké) + 2 Pils 65 cl, sends; the order shows on a second tablet context within 2 s; cut the network for the tablet during a send, restore → exactly one ticket at the kitchen **[RF 2]**.
- [ ] FAIL → implement → PASS. Commit `feat(web): waiter tablet on the server`.

### Task 8: Kitchen and bar screens

**Files:** Create `web/cuisine.html` from `Ecran Cuisine et Bar.dc.html` (`/bar` serves it with `?station=bar`).

- [ ] Changes: guide off; remove `arrive()` and its timer; hide stock transfer button and stock toasts (`deplete` returns `[]` since there is no stock); manager names → `AVBus.me().short`.
- [ ] `e2e/service.mjs` part 2: kitchen accepts with one line unavailable → waiter's tablet gets the "indisponible" alert and the item shows Épuisé; Ready → waiter sees ready; "Remettre en vente" clears it; tablet and kitchen acting on the same table at once lose nothing **[RF 1]**.
- [ ] FAIL → implement → PASS. Commit `feat(web): kitchen and bar screens on the server`.

### Task 9: Cashier

**Files:** Create `web/caisse.html` from `Caisse.dc.html`; receipt print CSS in `web/app/boot.css`.

- [ ] Changes: remove demo `paidLocal` bills and `tabsInit`; hide ardoise buttons; shift comes from `shift` entity (open with float, close with count via changesets); "Ouvrir la caisse" state when no shift; ticket number and date on the receipt come from `assigned`; receipt header from `settings` (name, address, phone, NIF, RCCM, footer); discount sheet sends `auth` with the manager's username + password; "Imprimer" calls `window.print()` with an 80 mm print stylesheet showing only the receipt; manager-only "Annuler le ticket" with reason.
- [ ] `e2e/service.mjs` part 3: no shift → pay refused with message **[RF 3]**; open shift 20 000 F, pay the E1 bill with 20 000 F → change correct, ticket n°1, order gone from tablet; VAT invoice shows name/NIF and TVA 18 %; close shift with exact count → gap 0.
- [ ] FAIL → implement → PASS. Commit `feat(web): cashier on the server`.

### Task 10: Manager back-office

**Files:** Create `web/manager.html` from `Back-office Manager.dc.html`.

- [ ] Changes: keep tabs Commandes en cours, Carte & prix, Équipe et comptes; add "Salle" (zones and tables list: add, rename, seats, shape, delete when no open order) and "Établissement" (settings form) using the back-office's existing form styles; replace the dashboard's `AVM` figures with today's shift totals from `paid` (CA, couverts, tickets, ticket moyen, cuisine/bar split); hide stock, expenses, payroll, reports, campaigns; manager name → `AVBus.me()`.
- [ ] `e2e/service.mjs` part 4: create a category and an item with a variant group → appears on the tablet without reload; create a waiter account → can sign in on the tablet; suspend → next action refused **[RF 4]**; add table T11 → appears on the floor plan; move an open table and reassign a waiter → tablet is told.
- [ ] FAIL → implement → PASS. Commit `feat(web): manager back-office on the server`.

### Task 11: Deployment

**Files:** Create `deploy/Dockerfile`, `deploy/docker-compose.yml` (app, postgres:16 with a volume, caddy:2 with `DOMAIN` env), `deploy/Caddyfile`, `deploy/backup.sh` (nightly `pg_dump`, 14 days), `DEPLOY.md` (VPS prerequisites, DNS, `docker compose up -d`, create the first manager, open each screen on its device, Chrome kiosk-printing for the cashier, backups, updating).
- [ ] Verify: `docker build` succeeds where Docker is available, otherwise `npm run build && node dist/index.js` against local Postgres serves `/api/health`; full `e2e/service.mjs` passes against the built server.
- [ ] Commit `chore: deployment files and guide`.
