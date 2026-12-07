# Online Delivery Orders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The main address becomes a customer page for cash-on-delivery orders that the cashier confirms by phone at the till.

**Architecture:** A new public server module (`server/src/online.ts`) reuses the QR menu's pricing, limits and alert writing to store each online order as an `alert:<id>` of kind `web`. The till turns an accepted alert into a normal `L-00x` delivery order through a pure client action. The customer page is the QR menu in a second mode, served at `/`; the staff list moves to `/equipe`.

**Tech Stack:** Fastify + Postgres (server), React 19 + Vite (client), Vitest (both).

**Spec:** `docs/superpowers/specs/2026-12-07-online-delivery-orders-design.md`

## Global Constraints

- French on every screen. Prices formatted with the client's existing `money()` helper (`client/src/lib/format.ts`).
- Cash on delivery only. No payment code.
- The server prices every line from the menu (`priced` in `server/src/qr.ts`). Never trust a price from the request.
- Nothing reaches the kitchen until the cashier accepts.
- Time zone `Africa/Lome`. Default hours: every day, `11:00`–`22:30`. A closing time before the opening time means it closes after midnight.
- Delivery fee choices: `[500, 1000, 1500, 2000]`, one shared constant.
- Any new `dvh` height in CSS gets a `vh` fallback line just before it (old tablet browsers).
- The customer page has no link to the staff screens.
- Server tests live in `server/test/*.test.ts` and use `server/test/helpers.ts` (`resetDb`, `appForTest`, `mkStaff`, `login`, `cs`, `post`, `state`, `TEST_CARTE`). They need the Postgres test database (`npm test` in `server/`, `DATABASE_URL` defaults to `postgres://postgres@127.0.0.1:5433/av_test`). Client tests: `npm test` in `client/`.
- Commit after each task, ending the message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **The same alert accepted twice** (two taps, or an offline replay) must create one delivery order, not two. Tested in Task 3.
2. **A status request with a wrong, short or made-up id** must answer "not found" and reveal nothing about other orders. Tested in Task 2.
3. **Hours that cross midnight** (`18:00`–`02:00`), and a closed day of the week. Tested in Task 1.
4. **Phone numbers written in different ways** (`90 12 34 56`, `+228 90123456`, `22890123456`) count as the same number for the per-phone limit. Wrong lengths are refused. Tested in Task 2.
5. **A waiter tablet must not ring or list `web` alerts**, which carry no table. Tested in Task 3.

---

### Task 1: Opening hours and the pause switch

**Files:**
- Create: `server/src/online.ts` (this task adds only the hours part)
- Modify: `server/src/rules/basic.ts`, `server/src/rules/index.ts`, `server/src/snapshot.ts`
- Modify: `client/src/lib/types.ts`, `client/src/lib/store.ts` (the two places that map `settings` to and from records, around lines 67 and 92)
- Test: `server/test/online.test.ts`

**Interfaces:**
- Produces: `export type Hours = { from: string; to: string; days: number[] }`
- Produces: `export const DEFAULT_HOURS: Hours = { from: '11:00', to: '22:30', days: [0, 1, 2, 3, 4, 5, 6] }`
- Produces: `export function inHours(h: Hours | undefined, now: Date): boolean` (uses `DEFAULT_HOURS` when `h` is missing; reads the hour, minute and weekday in `Africa/Lome`)
- Produces: `export async function onlineState(now?: Date): Promise<{ open: boolean; reason: 'hours' | 'paused' | null; hours: Hours }>` (reads `settings.online` and the `online` record)
- Produces: shared record key `online` with value `{ paused: boolean; by: string; at: number }`. Rule `onlineRule`: only `caisse` or `admin` may write it.
- Produces: client `State.online?: { paused: boolean; by: string; at: number }` and `Settings.online?: Hours`.

- [ ] **Step 1: Write the failing tests** in `server/test/online.test.ts`, `describe('online orders')`:
  - `inHours` with default hours: `2026-12-07T10:59:00Z` → false, `11:00:00Z` → true, `22:29:00Z` → true, `22:30:00Z` → false.
  - Across midnight, `{ from: '18:00', to: '02:00', days: [0..6] }`: `01:30Z` → true, `02:00Z` → false, `17:59Z` → false.
  - Closed day: `{ from: '11:00', to: '22:30', days: [1, 2, 3, 4, 5, 6] }` on Sunday `2026-12-06T12:00:00Z` → false.
  - Pause rule: a `tablette` user posting `cs({ online: { paused: true, by: 'x', at: 1 } }, { online: null })` gets 403; a `caisse` user gets 200; `state()` then has `data.online.paused === true`.
  - `onlineState(new Date('2026-12-07T12:00:00Z'))` returns `{ open: false, reason: 'paused' }` after the pause, `{ open: true, reason: null }` after un-pausing.

- [ ] **Step 2: Run** `cd server && npx vitest run test/online.test.ts`. Expected: FAIL (module `../src/online.js` not found).

- [ ] **Step 3: Implement** `inHours`, `onlineState`, `DEFAULT_HOURS` in `server/src/online.ts`. Add `onlineRule` in `rules/basic.ts` and register it in `rules/index.ts`. Add `online` to `snapshot.ts` (`data.online`, `null` when absent) and to `client/src/lib/store.ts` both directions, next to `settings`. Add the types.

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Commit** `Online orders: opening hours and the till's pause switch`.

---

### Task 2: Public online order API

**Files:**
- Modify: `server/src/qr.ts` (export the helpers below; no behaviour change for `/api/qr/*`)
- Modify: `server/src/online.ts`, `server/src/app.ts` (register `onlineRoutes` next to `qrRoutes`)
- Test: `server/test/online.test.ts`, `server/test/qr.test.ts` (must still pass unchanged)

**Interfaces:**
- Consumes: `onlineState`, `inHours` (Task 1); `telDigits` from `server/src/customers.ts`.
- Produces, exported from `qr.ts`: `checkLines(raw: unknown): Promise<OrderLine[]>` (the line loop of `qrOrder`, moved, used by both); `addAlert`, `tooMany`, `read`, `newId`, `menuItems(): Promise<{ cats, items, soldout }>` (the menu part of `qrMenu`).
- Produces: `type OrderLine = { id: string; name: string; qty: number; unit: number; detail: string; variant?: string; note: string; dest: 'cuisine' | 'bar' }`
- Produces: the `web` alert shape, used by Tasks 3 and 4:
  `{ id: string; kind: 'web'; at: number; status: 'new' | 'confirmed' | 'refused'; lines: OrderLine[]; cust: { name: string; tel: string; addr: string; landmark: string }; note: string; by?: string; order?: string; skip?: number[]; fee?: number }`
  `id` = `'w' + randomBytes(16).toString('base64url')`.
- Produces routes:
  - `GET /api/online/menu` → `{ name, phone, cats, items, soldout, open, reason, hours }`
  - `POST /api/online/order` body `{ lines, name, tel, addr, landmark, note }` → `{ id }`
  - `GET /api/online/status?id=` → `{ status: 'waiting' | 'refused' | 'confirmed' | 'preparing' | 'ready' | 'out' | 'delivered' | 'cancelled', fee: number | null, total: number | null, lines: { name, qty, unit, detail, skipped: boolean }[], phone: string }`

- [ ] **Step 1: Write the failing tests** (`describe('online orders')`, same file):
  - `GET /api/online/menu` lists `poulet` and `pils` like the QR test, with `open: true` when the clock is inside hours. Pass a fixed time through an injectable clock: `onlineRoutes(app, { now?: () => Date })`, and `appForTest` keeps the real clock. In this file build the app with a fixed `now` of `2026-12-07T12:00:00Z`.
  - Order accepted: `POST /api/online/order` with `{ lines: [pouletEntier], name: 'Afi', tel: '90 12 34 56', addr: 'Bè Kpota', landmark: '', note: '' }` → 200. `state(manager).data.inbox` has `{ kind: 'web', status: 'new', cust: { name: 'Afi', tel: '90123456', addr: 'Bè Kpota', landmark: '' } }` and the line `unit: 7800`, the same as the QR test.
  - Refused when paused → 409 with message `Nous ne prenons plus de commandes en ligne pour le moment. Réessayez un peu plus tard.`; outside hours (`now` = `23:00Z`) → 409 with message starting `Fermé pour le moment.`
  - Missing name, address or phone → 400. `tel: '9012'` → 400.
  - Per-phone limit: 3 orders waiting for `90123456` (sent as `'90 12 34 56'`, `'+228 90123456'`, `'22890123456'`) → the 4th is 429.
  - Not on sale, sold out, empty basket, 31 lines → 400 (same cases as the QR test).
  - Status: unknown id `wAAAAAAAAAAAAAAAAAAAAAA` → 404; `id=q123` (a QR id) → 404; a fresh order → `status: 'waiting', fee: null`. The status body never contains the customer's phone or address (`expect(body).not.toContain('90123456')`, `.not.toContain('Bè Kpota')`).
  - Status after the cashier posts a refusal (`alert.status = 'refused'`) → `refused`.
  - Status after acceptance: post as cashier an order `L-001` with `kind: 'deliv'`, `fee: 1000`, `web: id`, lines uid `<id>-0`, status `sent`, and the alert `{ status: 'confirmed', order: 'L-001', fee: 1000 }` → `confirmed`, `fee: 1000`, `total: 8800`. Lines `preparing` → `preparing`; all `ready` → `ready`; order `out: Date.now()` → `out`.
  - After payment (a `paid` ticket in the shared state whose `lines[].uid` start with `<id>-`, `status: 'paid'`) → `delivered`; `status: 'cancelled'` → `cancelled`.
  - The QR tests still pass.

- [ ] **Step 2: Run** `cd server && npx vitest run test/online.test.ts test/qr.test.ts`. Expected: the new tests FAIL, the QR tests PASS.

- [ ] **Step 3: Implement.** Move the line loop and menu building out of `qrOrder` / `qrMenu` into the exported helpers. Write `onlineMenu`, `onlineOrder(body, ip, now)`, `onlineStatus(q)` and `onlineRoutes` in `online.ts`. Limits: per IP `tooMany('ip:' + ip, 20, 10 * 60000)`; per phone `tooMany('tel:' + tel, 6, 60 * 60000)` and at most 3 `web` alerts with `status = 'new'` for the same `cust.tel`. Journal text: `Commande en ligne reçue · <name>`. In `oldAlerts`, keep `web` alerts for 24 hours whatever their status. Status lookup order: alert → open order whose `web` equals the id → `paid` record whose line uids start with `<id>-` and `paidAt` is within 24 hours.

- [ ] **Step 4: Run** the same command. Expected: all PASS.

- [ ] **Step 5: Commit** `Online orders: public menu, order and status API`.

---

### Task 3: Till actions, and tablets ignore online orders

**Files:**
- Create: `client/src/screens/cashier/online.ts`
- Create: `client/src/screens/cashier/online.test.ts`
- Modify: `client/src/lib/types.ts` (`Alert.kind` adds `'web'`; `Alert` gets `cust?`, `note?`, `order?`, `fee?`; `Order` gets `web?: string`, `out?: number`)
- Modify: `client/src/screens/tablet/Channels.tsx` (import `FEES` from the new file instead of its own constant)
- Modify: `client/src/screens/tablet/Tablet.tsx` (`alertForMe` returns false for `kind === 'web'`)

**Interfaces:**
- Consumes: `nextOrderId` from `client/src/screens/tablet/actions.ts`; the `web` alert shape (Task 2).
- Produces:
  - `export const FEES = [500, 1000, 1500, 2000]`
  - `export const acceptWeb = (id: string, me: string, short: string, fee: number, skip: number[]) => (d: State) => LogEvent | void`
  - `export const refuseWeb = (id: string, short: string) => (d: State) => LogEvent | void`
  - `export const markOut = (tid: string, at?: number) => (d: State) => LogEvent | void`
  - `export const setPaused = (paused: boolean, short: string) => (d: State) => LogEvent`
  - `export const waitingWeb = (st: State): Alert[]` (new `web` alerts, oldest first)

- [ ] **Step 1: Write the failing tests** in `online.test.ts` (style of `screens/tablet/split.test.ts`):
  - `acceptWeb('w1', 'ama', 'Ama', 1000, [1])` on a state with a new `web` alert of 2 lines creates `orders['L-001']` with `kind: 'deliv'`, `w: 'ama'`, `fee: 1000`, `web: 'w1'`, `cust` from the alert, one line with uid `w1-0`, `status: 'sent'`, `dest` from the alert line. The alert becomes `{ status: 'confirmed', by: 'Ama', order: 'L-001', fee: 1000, skip: [1] }`. Returns `{ kind: 'web', tid: 'L-001', text: 'Commande en ligne acceptée · Livraison L-001' }`.
  - Calling it a second time on the result changes nothing (still one `L-` order).
  - With `L-001` already used today, the new order is `L-002`.
  - Skipping every line does nothing.
  - `refuseWeb` sets `status: 'refused', by`; it does nothing on a confirmed alert.
  - `markOut('L-001', 5)` sets `out: 5` only when the order has `web`; a second call keeps the first time.
  - `alertForMe` (from `Tablet.tsx`) returns false for a `web` alert.

- [ ] **Step 2: Run** `cd client && npx vitest run src/screens/cashier/online.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement** the functions. `acceptWeb` builds lines the way `confirmQr` does, with `round: 'r' + now` and `sentAt: now`.

- [ ] **Step 4: Run** the same command, then `npx vitest run`. Expected: all PASS.

- [ ] **Step 5: Server check:** add to `server/test/online.test.ts` a test that a `caisse` user can post the change `acceptWeb` produces (new `order:L-001` with sent lines and `web`, the alert update) → 200, and that a later `out` on that order by `caisse` → 200. Run `cd server && npx vitest run test/online.test.ts`. If the order rule refuses `web` or `out`, allow those two fields for `caisse`/`admin` only in `server/src/rules/order.ts`.

- [ ] **Step 6: Commit** `Online orders: till actions; tablets ignore them`.

---

### Task 4: Till screen

**Files:**
- Create: `client/src/screens/cashier/Online.tsx` (the block, the accept sheet, the pause switch)
- Modify: `client/src/screens/cashier/Cashier.tsx` (place the block above the bill tabs, the switch in the header, the "Parti en livraison" button in `BillPanel` for orders with `web`)
- Modify: `client/src/screens/cashier/cashier.css`
- Modify: `client/src/screens/kitchen/Kitchen.tsx` only if its sound helper can be shared; otherwise copy the approach.

**Interfaces:**
- Consumes: everything Task 3 produces; `useAppState`, `getStore` (`client/src/lib`); `Sheet`, `Btn`, `Chip`, `Icon` (`client/src/ui/ui`).
- Produces: `export function OnlineOrders({ me, short }: { me: string; short: string })` and `export function OnlineSwitch({ short }: { short: string })`.

- [ ] **Step 1: Build the block.** The title is `Commandes en ligne · N`, using `waitingWeb`. Each card shows the arrival time, name, a phone link (`tel:` link), address, landmark, note, lines with detail, and the subtotal.
- [ ] **Step 2: Build the accept sheet.** It has fee chips from `FEES` (none picked by default; accept stays disabled until one is picked), a tick per line, `Accepter et envoyer en cuisine` → `store.update(acceptWeb(...))`, and `Refuser` → `store.update(refuseWeb(...))`.
- [ ] **Step 3: Add the sound.** It plays when a new `web` alert appears, and again every 2 minutes while any waits more than 2 minutes. Also show a toast `Nouvelle commande en ligne · <name>`.
- [ ] **Step 4: Add the "Parti en livraison" button.** It goes on the bill panel when the order has `web` and no `out`. Afterwards the panel shows `En route depuis HH:MM`.
- [ ] **Step 5: Add the switch.** It shows `Commandes en ligne : ouvertes` or `en pause`, and `fermées (horaires)` when outside the hours. Check the hours with a client copy of `inHours`: put it in `client/src/lib/hours.ts` and test it with the same three cases as Task 1.
- [ ] **Step 6: Verify.** Run `cd client && npx vitest run && npx tsc -p tsconfig.json --noEmit`. Expected: PASS, no type errors. Then open `/caisse` against a dev server. Send an order with `curl -X POST localhost:3000/api/online/order ...`. Check that the till rings, accept works, a kitchen ticket appears at `/cuisine`, and "Parti en livraison" works.
- [ ] **Step 7: Commit** `Online orders: till block, accept sheet, pause switch`.

---

### Task 5: Customer page at `/`, staff list at `/equipe`

**Files:**
- Modify: `client/src/screens/qr/QrMenu.tsx` (accept a `mode: 'table' | 'delivery'` prop; split out what differs)
- Create: `client/src/screens/qr/Delivery.tsx` (the delivery form and status view)
- Modify: `client/src/screens/qr/qr.css`
- Modify: `client/src/app/App.tsx` (`/` → delivery page, `/equipe` → `Home`)
- Modify: `server/src/web.ts` (add `/equipe` to `pages`)
- Test: `server/test/web.test.ts`

**Interfaces:**
- Consumes: the Task 2 routes and shapes.
- Produces: `export default function QrMenu({ mode }: { mode?: 'table' | 'delivery' })`. With no prop it is `'table'`, and `/qr` works exactly as before.
- localStorage keys: `av.online.orders` (list of `{ id, at }`, keep the last 5 within 24 hours) and `av.online.me` (`{ name, tel, addr, landmark }`).

- [ ] **Step 1: Write the failing test** in `web.test.ts`: `GET /equipe` returns `index.html` with status 200, like the other pages.
- [ ] **Step 2: Run** `cd server && npx vitest run test/web.test.ts`. Expected: FAIL (404).
- [ ] **Step 3: Implement.** Add `/equipe` to `pages`. In `App.tsx`, route `/` to `<QrMenu mode="delivery" />` (no `Boot`, no login) and `/equipe` to `<Home />`. In delivery mode, load `/api/online/menu`. The header reads `Livraison · paiement en espèces à la livraison`, plus the phone as a `tel:` link. When closed, show the spec's message instead of the send button. The form fields are Nom, Téléphone, Quartier et rue, Repère (facultatif), Note pour la commande (facultatif). The summary reads `Frais de livraison : confirmés par téléphone` and `Paiement en espèces au livreur`. After sending, show `Commande envoyée. Nous vous appelons pour confirmer.` Then poll `/api/online/status` every 15 seconds while the page is visible, and stop at `delivered`, `refused` or `cancelled`. Show the status labels from the spec's table. Show skipped lines crossed out with `indisponible`. The refused text is `Nous n'avons pas pu confirmer votre commande. Appelez-nous au <phone>.` (leave out the number when there is no phone).
- [ ] **Step 4: Run** `cd server && npx vitest run test/web.test.ts`, then `cd client && npx vitest run && npx tsc -p tsconfig.json --noEmit`. Expected: PASS.
- [ ] **Step 5: Check by hand** on a phone-sized window (360 px wide) against a dev server. Check `/`, a closed state (pause from the till), send → till accepts → the status moves → "Parti en livraison" → pay at the till → `Livrée`. Check that `/qr?t=…&k=…` is unchanged.
- [ ] **Step 6: Commit** `Online orders: customer page on the main address; staff list at /equipe`.

---

### Task 6: Back-office hours and kitchen label

**Files:**
- Modify: `client/src/screens/manager/Etab.tsx` (a new section `Commandes en ligne`: opening time, closing time, open days)
- Modify: `client/src/screens/kitchen/Kitchen.tsx` (around line 260: label `Livraison · <name>` for tickets of `deliv` orders)

**Interfaces:**
- Consumes: `Settings.online: Hours` (Task 1).

- [ ] **Step 1: Add the section.** Use two time inputs (`HH:MM`) and 7 day chips (`Lun`…`Dim`, mapped to 1…6, 0). Saving writes `settings.online`. When no hours are saved yet, show the defaults.
- [ ] **Step 2: Fix the kitchen label.** Check what the ticket object carries for a `deliv` order. Show `Livraison` (and the customer name if available) instead of `À emporter`.
- [ ] **Step 3: Verify.** Run `cd client && npx vitest run && npx tsc -p tsconfig.json --noEmit`. Expected: PASS. Then change the hours in `/manager`, check that `/api/online/menu` returns the new `hours`, and check that the till switch shows `fermées (horaires)` outside them.
- [ ] **Step 4: Commit** `Online orders: hours in the back-office, delivery label in the kitchen`.
