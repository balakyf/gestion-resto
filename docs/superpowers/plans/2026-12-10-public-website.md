# Public website Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the plain delivery page at `/` with the full Au Village website of the v2 design, and add table bookings and private event requests that ring the Caisse screen and show in the back office.

**Architecture:** The website is a new lazily loaded React screen (`client/src/screens/site/`) in the existing client app. Ordering reuses today's routes (`/api/online/*`) and components (`DeliveryForm`, `DeliveryStatus`, the dish choice sheet). Bookings reuse the existing `resa:` record with two new statuses; event requests are a new `event:` record. Two public routes in `server/src/site.ts` save them as the customer user. The Caisse gets a « Réservations » block; the back office gets a « Réservations » page.

**Tech Stack:** React 18 + TypeScript + Vite (client), Fastify + PostgreSQL (server), Vitest for both.

**Spec:** `docs/superpowers/specs/2026-12-10-public-website-design.md`. Read it before any task. The visual source is `Restaurant website planning/Au Village v2.dc.html`.

## Global Constraints

- Read `AGENTS.md` first. Its rules apply: no import of `rules/money.ts` from `online.ts`-style public modules; never `Foo.tsx` and `foo.ts` in the same folder (the Mac ignores letter case).
- Nothing runs on the owner's Mac except editing files and git. Every test, type check and build command in this plan runs on the server `atbef-vps`, in a checkout of the branch (`ssh atbef-vps`). Server tests need the Postgres test database (`DATABASE_URL`, default `postgres://postgres@127.0.0.1:5433/av_test`). Never run deploy scripts.
- All customer text is French, copied from the design file where the design has it.
- Phone: 8 digits after `telDigits` (server `server/src/customers.ts`, client `deliveryRules.ts`).
- Dates are `AAAA-MM-JJ` in Lomé time (`Africa/Lome`).
- Booking times: `12:00 12:30 13:00 13:30 19:00 19:30 20:00 20:30 21:00 21:30`. People 1 to 8. Up to 60 days ahead. Only the open days of `settings.online.days`.
- Booking areas: `Sans préférence`, `Esplanade`, `Terrasse`, `Paillote`.
- Event types: `Anniversaire`, `Dot & mariage`, `Entreprise`, `Baptême & famille`. Spaces: `Paillote`, `Terrasse`, `Esplanade`, `Tout le village`. Guests 9 to 500. Date from tomorrow up to 365 days ahead, any weekday.
- Limits: at most 3 requests waiting per phone (bookings and events together); at most 30 waiting in total (`MAX_REQUESTS = 30`).
- The pause switch and the delivery hours do not stop bookings or event requests.
- Staff screens load nothing from the internet. Only the public website may load Google Fonts and the Unsplash photos.
- Commit after each task with the message given, ending with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A booking for today at a time already past, or on a weekday the restaurant is closed: the form does not offer it and the server refuses it (tests in Tasks 2 and 6).
2. A customer posting `status: 'upcoming'`, a table, or an existing id through the public route: the server always saves a fresh `request` with no table, and the customer user can never change an existing record (tests in Tasks 1 and 2).
3. A request left unhandled for days: it still shows at the Caisse and in the back office, whatever its day (snapshot test in Task 1).
4. A request arriving while the Caisse shows the « Bar » view: it still rings (pure test of `freshIds` in Task 4, ring hook mounted in `Cashier.tsx` in Task 5).
5. One phone written as `90 12 34 56`, `+228 90123456` and `22890123456`: counted as one phone for the limits (test in Task 2).

---

### Task 1: Booking and event records on the server

**Files:**
- Create: `server/src/publicUser.ts`
- Create: `server/src/events.ts`
- Modify: `server/src/qr.ts` (import `CUSTOMER` from `publicUser.ts`, delete the local constant)
- Modify: `server/src/tablet.ts` (`resaRule`, the resa snapshot section)
- Modify: `server/src/snapshot.ts` (main query also skips `event:%`)
- Modify: `server/src/app.ts` (import `./events.js` so its rule and section register)
- Test: `server/test/site.test.ts`

**Interfaces:**
- Produces: `CUSTOMER: User` (`server/src/publicUser.ts`, same value as today's in `qr.ts`).
- Produces: resa statuses `'request' | 'upcoming' | 'seated' | 'noshow' | 'cancelled' | 'refused'`; resa fields `zone?: string` (≤ 30 chars), `web?: true`.
- Produces: `EVENT_TYPES`, `EVENT_SPACES`, `EVENT_STATUS = ['request', 'confirmed', 'refused']`, `eventRule` (prefix `event:`) in `server/src/events.ts`.
- Produces: event record `{ id, type, day, space, guests, name, tel, notes, status, staffNote, by, createdAt, doneBy?, doneAt? }`; snapshot field `data.events: Record<string, EventRecord>`.

- [ ] **Step 1: Write the failing tests** in `server/test/site.test.ts` (`describe('booking and event records')`, same setup as `server/test/tablet.test.ts`: `awa` caisse, `kossi` tablette, `ama` cuisine, `selom` all access):

```ts
it('a request needs no table; a confirmed booking does', async () => {
  expect((await post(app, cashier, cs({ 'resa:q1': resa({ table: '', status: 'request', zone: 'Terrasse' }) }, { 'resa:q1': null }))).statusCode).toBe(200);
  expect((await post(app, cashier, cs({ 'resa:q2': resa({ table: '', status: 'refused' }) }, { 'resa:q2': null }))).statusCode).toBe(200);
  expect((await post(app, cashier, cs({ 'resa:q3': resa({ table: '', status: 'upcoming' }) }, { 'resa:q3': null }))).statusCode).toBe(400);
  expect((await state(app, cashier)).data.resa.q1).toMatchObject({ status: 'request', table: '', zone: 'Terrasse' });
});
it('the customer user may only create a request from the site, never change one', async () => {
  const mk = (v: object, base: object = { 'resa:c1': null }) => applyChangeset(CUSTOMER, cs({ 'resa:c1': v }, base as any));
  await expect(mk(resa({ status: 'upcoming', web: true }))).rejects.toMatchObject({ status: 403 });
  await expect(mk(resa({ status: 'request', table: '' }))).rejects.toMatchObject({ status: 403 }); // no web: true
  await mk(resa({ status: 'request', table: '', web: true }));
  const rev = (await state(app, manager)).revs['resa:c1'];
  await expect(mk(resa({ status: 'refused', table: '', web: true }), { 'resa:c1': rev })).rejects.toMatchObject({ status: 403 });
});
it('events: caisse and admin keep them, the kitchen does not; only admin deletes', async () => {
  const ev = { type: 'Anniversaire', day: '2099-03-01', space: 'Paillote', guests: 30, name: 'Afi', tel: '90123456', notes: '', status: 'request', staffNote: '' };
  expect((await post(app, kitchen, cs({ 'event:e1': ev }, { 'event:e1': null }))).statusCode).toBe(403);
  expect((await post(app, cashier, cs({ 'event:e1': ev }, { 'event:e1': null }))).statusCode).toBe(200);
  for (const bad of [{ type: 'Fête' }, { space: 'Cuisine' }, { guests: 8 }, { guests: 501 }, { tel: '9012' }, { day: '01/03' }, { status: 'maybe' }, { name: ' ' }])
    expect((await post(app, cashier, cs({ 'event:e2': { ...ev, ...bad } }, { 'event:e2': null }))).statusCode).toBe(400);
  const s = await state(app, cashier);
  expect(s.data.events.e1).toMatchObject({ status: 'request', by: 'Awa T.' });
  const done = await post(app, cashier, cs({ 'event:e1': { ...s.data.events.e1, status: 'confirmed', staffNote: 'Devis 450 000 F' } }, { 'event:e1': s.revs['event:e1'] }));
  expect(done.statusCode).toBe(200);
  expect((await state(app, cashier)).data.events.e1).toMatchObject({ status: 'confirmed', doneBy: 'Awa T.', staffNote: 'Devis 450 000 F' });
  expect((await post(app, cashier, cs({}, { 'event:e1': (await state(app, cashier)).revs['event:e1'] }, { del: ['event:e1'] }))).statusCode).toBe(403);
});
it('screens get unhandled requests whatever their day, other old records not', async () => {
  await post(app, cashier, cs({ 'resa:old': resa({ day: '2020-01-01', table: '', status: 'request' }), 'resa:gone': resa({ day: '2020-01-01' }),
    'event:old': { ...ev, day: '2020-01-01' }, 'event:done': { ...ev, day: '2020-01-01', status: 'refused' } }, { 'resa:old': null, 'resa:gone': null, 'event:old': null, 'event:done': null }));
  const s = await state(app, cashier);
  expect(Object.keys(s.data.resa)).toEqual(['old']);
  expect(Object.keys(s.data.events)).toEqual(['old']);
});
```

(`ev` is shared at the top of the describe. `applyChangeset` from `../src/changes.js`, `CUSTOMER` from `../src/publicUser.js`.)

- [ ] **Step 2: Run** `cd server && npx vitest run test/site.test.ts test/tablet.test.ts`. Expected: the new tests FAIL (module `publicUser.js` not found); tablet tests PASS.

- [ ] **Step 3: Implement.**
  - `publicUser.ts`: move `CUSTOMER` out of `qr.ts`.
  - `resaRule`: add `'request'` and `'refused'` to `STATUS`. Require `table` only when the status is neither. Keep `zone` (`str(after.zone, 30)`, `''` when missing) and `web` (`true` or absent). When the user is the customer (`ctx.user.id === CUSTOMER.id && !ctx.user.access.length`): allow only `before === undefined && after.status === 'request' && after.web === true`, else 403. The customer check runs before the `has(...)` check.
  - Resa snapshot section: `WHERE key LIKE 'resa:%' AND (value->>'day' >= $1 OR value->>'status' = 'request')`.
  - `events.ts`: `eventRule` modelled on `resaRule` (403 unless `caisse`/`admin`, or the customer creating a `request`; delete admin only; 400 messages in French; `by`/`createdAt` kept from before; `doneBy`/`doneAt` stamped when the status leaves `request`, kept while it stays the same). Section: `data.events = {}`, filled with `key LIKE 'event:%' AND (value->>'day' >= $1 OR value->>'status' = 'request')`, `$1` = `dayOf(Date.now())`.
  - `snapshot.ts`: add `AND key NOT LIKE 'event:%'` to the main query and `events: {}` to the initial `data`.

- [ ] **Step 4: Run** `cd server && npx vitest run test/site.test.ts test/tablet.test.ts test/qr.test.ts test/online.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** spec, plan and code: `git add docs/superpowers server/src server/test && git commit -m "Server: booking requests and event requests as shared records"`.

---

### Task 2: Public routes for bookings, events and past records

**Files:**
- Create: `server/src/site.ts`
- Modify: `server/src/online.ts` (`onlineMenu` also returns `zones`)
- Modify: `server/src/qr.ts` (`menuItems` also returns `desc`)
- Modify: `server/src/app.ts` (`siteRoutes(app)`)
- Test: `server/test/site.test.ts` (new `describe('public routes')`), `server/test/online.test.ts`

**Interfaces:**
- Consumes: `CUSTOMER`, `EVENT_TYPES`, `EVENT_SPACES` (Task 1); `onlineState`, `tooMany`, `telDigits`, `applyChangeset`.
- Produces: `BOOK_TIMES`, `BOOK_ZONES`, `MAX_REQUESTS = 30`, `lomeDay(now: Date): string`, `siteBooking(body: unknown, ip: string, now: Date): Promise<{ id: string }>`, `siteEvent(body: unknown, ip: string, now: Date): Promise<{ id: string }>`, `siteRoutes(app: FastifyInstance, opts?: { now?: () => Date }): void`.
- Produces routes: `POST /api/site/booking` body `{ day, at, n, zone, name, tel }` → `{ id }`; `POST /api/site/event` body `{ type, day, space, guests, name, tel, notes }` → `{ id }`; `GET /api/site/past?days=90` (admin only) → `{ resa: Resa[], events: EventRecord[] }`, records whose day is from today − days to yesterday, newest first.
- Produces: `/api/online/menu` adds `zones: Record<string, number>` (number of floor tables per zone **name**); each item may carry `desc: string`.

- [ ] **Step 1: Write the failing tests** (public app built like the `public API` block of `online.test.ts`, with `siteRoutes(pub, { now: () => clock })`, clock `2026-12-07T12:00:00Z`, a Monday):

```ts
const book = { day: '2026-12-08', at: '19:30', n: 4, zone: 'Terrasse', name: 'Afi', tel: '90 12 34 56' };
const party = { type: 'Anniversaire', day: '2027-01-15', space: 'Paillote', guests: 40, name: 'Kossi', tel: '91000000', notes: 'Gâteau' };
// sendBooking / sendEvent post to the public app with a random remoteAddress, like `send` in online.test.ts;
// setHours(h) saves settings.online through the manager.
it('a booking request is saved for the Caisse, never confirmed by the customer', async () => {
  const r = await sendBooking({ ...book, status: 'upcoming', table: 'E1', id: 'x' });
  expect(r.statusCode, r.body).toBe(200);
  const s = await state(app, till);
  expect(s.data.resa[r.json().id]).toMatchObject({ status: 'request', table: '', zone: 'Terrasse', tel: '90123456', n: 4, web: true, by: 'Client' });
  expect((await pool.query(`SELECT text FROM activity_log ORDER BY id DESC LIMIT 1`)).rows[0].text).toBe('Réservation en ligne reçue · Afi · 4 pers. · 2026-12-08 19:30');
});
it('refuses a past time today, a closed weekday, a wrong size, time or area, and too far ahead', async () => {
  expect((await sendBooking({ ...book, day: '2026-12-07', at: '12:00' })).statusCode).toBe(400); // 12:00 has passed at 12:00
  expect((await sendBooking({ ...book, day: '2026-12-07', at: '19:00' })).statusCode).toBe(200);
  await setHours({ from: '11:00', to: '22:30', days: [1, 2, 3, 4, 5, 6] });
  expect((await sendBooking({ ...book, day: '2026-12-13' })).statusCode).toBe(400); // Sunday
  for (const bad of [{ n: 0 }, { n: 9 }, { at: '18:00' }, { zone: 'Cuisine' }, { day: '2027-02-06' }, { day: '2026-12-06' }, { name: '' }, { tel: '9012' }])
    expect((await sendBooking({ ...book, ...bad, tel: '9' + Math.floor(1e6 + Math.random() * 8e6) })).statusCode).toBe(400);
});
it('bookings are taken while online orders are paused', async () => {
  await post(app, till, cs({ online: { paused: true, by: 'Ama', at: 1 } }, { online: null }));
  expect((await sendBooking(book)).statusCode).toBe(200);
});
it('one phone written three ways has at most 3 requests waiting, bookings and events together', async () => {
  expect((await sendBooking({ ...book, tel: '90 12 34 56' })).statusCode).toBe(200);
  expect((await sendBooking({ ...book, tel: '+228 90123456' })).statusCode).toBe(200);
  expect((await sendEvent({ ...party, tel: '22890123456' })).statusCode).toBe(200);
  expect((await sendBooking({ ...book, tel: '90-12-34-56' })).statusCode).toBe(429);
});
it(`at most ${30} requests wait in total`, async () => { /* 30 different phones → 200, the 31st → 429 */ });
it('an event request is saved; a date today or over a year ahead is refused', async () => {
  const r = await sendEvent(party);
  expect(r.statusCode, r.body).toBe(200);
  expect((await state(app, till)).data.events[r.json().id]).toMatchObject({ status: 'request', guests: 40, space: 'Paillote', by: 'Client' });
  expect((await sendEvent({ ...party, day: '2026-12-07', tel: '91000001' })).statusCode).toBe(400);
  expect((await sendEvent({ ...party, day: '2027-12-08', tel: '91000002' })).statusCode).toBe(400);
  expect((await sendEvent({ ...party, guests: 8, tel: '91000003' })).statusCode).toBe(400);
});
it('past records: admin only, 90 days back', async () => { /* a resa 10 days ago and one 200 days ago; till → 403, manager → only the first */ });
```

In `online.test.ts`, extend `shows the menu on sale…`: after saving a floor `{ zones: [{ id: 'z1', name: 'Terrasse' }], tables: [{ id: 'T1', zone: 'z1', seats: 4 }, { id: 'T2', zone: 'z1', seats: 2 }] }` and a carte where `riz` has `desc: 'Riz au gras'`, expect `m.zones).toEqual({ Terrasse: 2 })` and `m.items[2].desc).toBe('Riz au gras')`. Check how `TableDef.zone` refers to a zone (id or name) in `client/src/screens/manager/Salle.tsx` and count accordingly.

- [ ] **Step 2: Run** `cd server && npx vitest run test/site.test.ts test/online.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** `site.ts` with the signatures above. Rules, in this order (so a bad request never counts against the limits): rate limit by IP `tooMany('site:' + ip, 10, 10 * 60000)`; field checks; total waiting (`resa` and `event` records with status `request`) `>= MAX_REQUESTS` → 429 « Trop de demandes en attente pour le moment. Appelez-nous. »; waiting for this phone `>= 3` → 429 « Vos demandes précédentes attendent notre appel. Nous vous appelons très vite. ». Save with `applyChangeset(CUSTOMER, { id: 'site-' + id, base: { [key]: null }, set: { [key]: record }, del: [], events: [{ kind, text }] })`. Ids: `'s' + randomBytes(12).toString('base64url')`. Event journal text: `'Demande d’événement reçue · ' + type + ' · ' + name + ' · ' + guests + ' invités · ' + day`. A booking on today is refused when its time is not later than the current Lomé minute. The weekday of a `day` string is `new Date(day + 'T12:00:00Z').getUTCDay()`. Open days come from `(await onlineState(now)).hours.days`.

- [ ] **Step 4: Run** `cd server && npx vitest run`. Expected: all PASS.

- [ ] **Step 5: Commit** `git commit -m "Server: public routes for table bookings and event requests"`.

---

### Task 3: Dish description in the back office menu

**Files:**
- Modify: `client/src/lib/types.ts` (`Item.desc?: string`)
- Modify: `client/src/screens/manager/Carte.tsx` (dish form)

**Interfaces:**
- Produces: `Item.desc?: string`, at most 140 characters, saved with the dish (`rec` in `Carte.tsx` line ~160).

- [ ] **Step 1: Implement** a « Description (facultatif) » text input under the name, `maxLength={140}`, placeholder « Ex. : braisé au charbon, accompagnement au choix ». Save `desc: desc.trim()`; omit the key when empty.
- [ ] **Step 2: Verify** `cd client && npx tsc -p tsconfig.json --noEmit`. Expected: no errors.
- [ ] **Step 3: Commit** `git commit -m "Back office: optional short description for a dish"`.

---

### Task 4: Client records and Caisse actions

**Files:**
- Modify: `client/src/lib/types.ts`, `client/src/lib/store.ts` (`entities`, `setKey`)
- Create: `client/src/screens/cashier/bookings.ts`
- Test: `client/src/screens/cashier/bookings.test.ts`

**Interfaces:**
- Produces in `types.ts`: `ResaStatus` adds `'request' | 'refused'`; `Resa` adds `zone?: string; web?: boolean`; `EventStatus = 'request' | 'confirmed' | 'refused'`; `EventReq { id; type; day; space; guests: number; name; tel; notes; status: EventStatus; staffNote: string; by?; createdAt?; doneBy?; doneAt? }`; `State.events: Record<string, EventReq>` (`emptyState` gives `{}`).
- Produces in `bookings.ts`:
  - `type Req = { kind: 'resa'; r: Resa } | { kind: 'event'; e: EventReq }`
  - `waitingRequests(st: State): Req[]` — status `request`, oldest `createdAt` first.
  - `freshIds(seen: Set<string> | null, list: Req[]): Req[]` — the requests not in `seen` (none when `seen` is null: first load does not ring).
  - `REQ_REPEAT = 10 * 60000`
  - `confirmResa(id: string, table: string) => (d: State) => EventInput | void`, `refuseResa(id: string)`, `confirmEvent(id: string, staffNote: string)`, `refuseEvent(id: string, staffNote: string)` — each does nothing when the record is gone or no longer `request`.
  - `todayResas(st: State, today: string): Resa[]` — status `upcoming` or `seated` on that day, by time.
  - `tableClashes(st: State, day: string, at: string, exceptId: string): Record<string, Resa>` — table id → the other `upcoming`/`seated` booking on the same day within 120 minutes (inclusive).

- [ ] **Step 1: Write the failing tests** in `bookings.test.ts` (style of `online.test.ts` next to it):

```ts
it('lists requests oldest first, bookings and events together', () => {
  const d = st({ resa: { a: resa('a', { status: 'request', createdAt: 2 }), b: resa('b', { status: 'upcoming' }) }, events: { e: ev('e', { createdAt: 1 }) } });
  expect(waitingRequests(d).map(x => x.kind === 'resa' ? x.r.id : x.e.id)).toEqual(['e', 'a']);
});
it('rings only for requests not seen before, and not on first load', () => {
  const list = waitingRequests(d);
  expect(freshIds(null, list)).toEqual([]);
  expect(freshIds(new Set(['e']), list).map(...)).toEqual(['a']);
});
it('confirming a booking sets the table; refusing keeps none; twice does nothing', () => {
  const d = st({ resa: { a: resa('a', { status: 'request', table: '' }) } });
  expect(confirmResa('a', 'T4')(d)).toEqual({ kind: 'resa', tid: 'T4', text: 'Réservation confirmée · Afi · 4 pers. · Table T4 · 2026-12-08 19:30' });
  expect(d.resa.a).toMatchObject({ status: 'upcoming', table: 'T4' });
  expect(confirmResa('a', 'T5')(d)).toBeUndefined();
});
it('refuseResa and the event actions', () => { /* refuseResa → status refused, text 'Réservation refusée · Afi'; confirmEvent('e', 'Devis 450 000 F') → status confirmed + staffNote, text 'Événement confirmé · Anniversaire · Kossi'; refuseEvent → 'Événement refusé · Anniversaire · Kossi' */ });
it('a table booked within two hours shows as taken', () => {
  const d = st({ resa: { x: resa('x', { table: 'T4', at: '19:00', status: 'upcoming' }), y: resa('y', { table: 'T5', at: '21:30', status: 'upcoming' }), z: resa('z', { table: 'T6', at: '20:00', status: 'cancelled' }) } });
  d.resa.w = resa('w', { table: 'T7', at: '22:31', status: 'upcoming' });            // 121 min away: free
  d.resa.v = resa('v', { table: 'T8', at: '20:30', status: 'upcoming', day: '2026-12-09' }); // another day: free
  expect(Object.keys(tableClashes(d, '2026-12-08', '20:30', 'a')).sort()).toEqual(['T4', 'T5']);
});
```

- [ ] **Step 2: Run** `cd client && npx vitest run src/screens/cashier/bookings.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the types, `store.ts` wiring (`event:` ↔ `d.events`, like `resa`), and `bookings.ts`. Journal texts exactly as in the tests.
- [ ] **Step 4: Run** `cd client && npx vitest run && npx tsc -p tsconfig.json --noEmit`. Expected: PASS, no type errors (fix any screen that switches on `ResaStatus` exhaustively).
- [ ] **Step 5: Server check:** in `server/test/site.test.ts`, post the record a `caisse` user would send after `confirmResa` (status `upcoming`, table `T4`, same `web`/`zone`) on a request created through `/api/site/booking` → 200. Run `cd server && npx vitest run test/site.test.ts`.
- [ ] **Step 6: Commit** `git commit -m "Client: booking and event records, Caisse actions"`.

---

### Task 5: Caisse « Réservations » block

**Files:**
- Create: `client/src/screens/cashier/Bookings.tsx`
- Modify: `client/src/screens/cashier/Cashier.tsx` (mount the block under `<OnlineOrders>`, call `useBookingRing()` at the top of the component)
- Modify: `client/src/screens/cashier/cashier.css`

**Interfaces:**
- Consumes: everything `bookings.ts` produces (Task 4); `chime`, `wakeAudio` (`lib/chime.ts`); `toast`; `getStore().update`; `Sheet`, `Btn`, `Chip`, `Icon` (`ui/ui`).
- Produces: `Bookings({ now }: { now: number })` (the block) and `useBookingRing(): void`.

- [ ] **Step 1: Implement `useBookingRing`.** Same pattern as the ring in `OnlineOrders.tsx` (a `seen` ref and `freshIds`): a new request → `chime()` and a toast « Nouvelle réservation · {nom} » or « Nouvelle demande d’événement · {nom} »; every `REQ_REPEAT` while a request is older than `REQ_REPEAT`, `chime()` again. It is called in `Cashier.tsx` outside the `view === 'till'` branch, so it rings in the « Bar » view.
- [ ] **Step 2: Implement the block** (only in the « Encaisser » view; hidden when there is nothing to show), in the card style of `.cash-web`:
  - Title « Réservations · {nombre de demandes} ».
  - One card per request: booking → « {nom} · {n} pers. », « {jour en clair} à {heure} · {zone} »; event → « Événement · {type} », « {nom} · {invités} invités · {jour} · {espace} ». The phone is a `tel:` link. A request older than `REQ_REPEAT` gets the `late` style.
  - Tap → sheet. Booking sheet: the table picker (floor tables, tables of the wished zone first; a table in `tableClashes` greyed with « {nom} à {heure} » and still tappable after a confirm step), then « Confirmer » (disabled until a table is picked) and « Refuser ». Event sheet: every field, a « Ce qui a été convenu » textarea, « Confirmer » and « Refuser ». The sheet closes if the request was handled on another screen.
  - Under the requests, « Aujourd’hui » (`todayResas`): time, name, people, table; tap → « Installés », « Absents », « Annulée » using `setResaStatus` from `tablet/actions.ts`.
- [ ] **Step 3: Verify** `cd client && npx vitest run && npx tsc -p tsconfig.json --noEmit`. Expected: PASS. Then, against a dev server on the server machine, send a booking with `curl -X POST localhost:3000/api/site/booking -H 'content-type: application/json' -d '{...}'` while `/caisse` shows « Bar »: it rings; switch to « Encaisser », confirm with a table; the record shows `upcoming`.
- [ ] **Step 4: Commit** `git commit -m "Caisse: booking and event requests ring and are handled at the till"`.

---

### Task 6: Back office « Réservations » page

**Files:**
- Create: `client/src/screens/manager/Reservations.tsx`
- Modify: `client/src/screens/manager/Manager.tsx` (`Page` gets `'resa'`; `PAGES` gets `['resa', 'event_seat', 'Réservations']` after `'orders'`; render the page)

**Interfaces:**
- Consumes: `bookings.ts` actions (Task 4), `saveResa` and `setResaStatus` (`tablet/actions.ts`), `GET /api/site/past?days=90` (Task 2) via `api()` from `lib/api.ts`.
- Produces: `Reservations(): JSX.Element`.

- [ ] **Step 1: Implement** three tabs over bookings and events:
  - « À rappeler »: `waitingRequests`, same sheets as the Caisse (import the sheets from `cashier/Bookings.tsx`; export them there).
  - « À venir »: confirmed bookings (`upcoming`) and confirmed events from today, grouped by day. Each one opens an edit sheet with every field (status included). Button « Nouvelle réservation » creates a booking by hand (`saveResa`, status `upcoming`, table required).
  - « Passées »: loaded once from `/api/site/past?days=90` when the tab opens; read-only list by day, newest first.
- [ ] **Step 2: Verify** `cd client && npx tsc -p tsconfig.json --noEmit`. Expected: no errors. Open `/manager?page=resa` on the dev server: a request sent with curl shows in « À rappeler »; confirming it moves it to « À venir ».
- [ ] **Step 3: Commit** `git commit -m "Back office: Réservations page"`.

---

### Task 7: Website rules, content and the shared dish sheet

**Files:**
- Create: `client/src/screens/qr/ItemSheet.tsx` (moved out of `QrMenu.tsx`, unchanged behaviour; exports `ItemSheet` and `type QItem`)
- Modify: `client/src/screens/qr/QrMenu.tsx` (import it)
- Create: `client/src/screens/site/siteRules.ts`, `client/src/screens/site/content.ts`
- Test: `client/src/screens/site/siteRules.test.ts`

**Interfaces:**
- Produces in `siteRules.ts`:
  - `BOOK_TIMES`, `BOOK_ZONES`, `EVENT_TYPES`, `EVENT_SPACES` (same values as the server).
  - `bookDays(days: number[], today: string, ahead = 60): string[]` — every open day from today to today + ahead.
  - `bookTimes(day: string, today: string, nowMin: number): string[]` — on today only times later than `nowMin`.
  - `eventDays(today: string): { min: string; max: string }` — tomorrow, today + 365.
  - `bookingError(f: { day: string; at: string; n: number; name: string; tel: string }, ctx: { days: number[]; today: string; nowMin: number }): string` — '' when fine, else the French message shown in the form.
  - `eventError(f: { type; day; space; guests: number; name; tel }, today: string): string`.
  - `barCards(cats: { id: string; name: string; dest: string }[], items: QItem[]): { cat: string; title: string; text: string; from: number; photo?: string; itemId?: string }[]` — up to 4 bar categories in menu order; `text` = first 4 item names joined by « , »; `from` = lowest price (an item with a variant group counts its cheapest choice).
  - `dayLabel(day: string): string` — « mardi 8 décembre ».
  - `waLink(phone: string): string` — `https://wa.me/228` + 8 digits, '' when the phone has not 8 digits.
- Produces in `content.ts`: every fixed text and photo of the design (hero slides, services, la maison values, bar intro, spaces with name/description/photo, event types with note/photo, delivery steps, address, footer). Photo URLs copied from `Restaurant website planning/av-extra.js`, `olmo-images.js` and `au-village-photos.js` with their credit line.

- [ ] **Step 1: Write the failing tests** for `bookDays` (closed Sunday skipped, 61 entries when every day is open), `bookTimes` (today at 12:00 → starts at `12:30`; tomorrow → all 10), `bookingError` (9 people → « Plus de 8 personnes ? Faites une demande d’événement. »; bad phone → « Indiquez un numéro de téléphone à 8 chiffres. »), `eventError` (8 guests, today's date), `barCards` (with `TEST`-like data: a Bières category whose Pils has sizes 1000/800/600 → `from: 600`; a cuisine category is skipped; a fifth bar category is dropped), `dayLabel('2026-12-08')` → `'mardi 8 décembre'`, `waLink('+228 70 21 23 23')` → `'https://wa.me/22870212323'`.
- [ ] **Step 2: Run** `cd client && npx vitest run src/screens/site/siteRules.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files and move `ItemSheet` (also show `it.desc` under the photo when present).
- [ ] **Step 4: Run** `cd client && npx vitest run && npx tsc -p tsconfig.json --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Website: booking rules, fixed content, shared dish sheet"`.

---

### Task 8: The website screen

**Files:**
- Create: `client/src/screens/site/Site.tsx` (page, data loading, scroll links), `client/src/screens/site/Sections.tsx` (hero, services, la maison, bar, espaces, comment ça marche, nous trouver, footer), `client/src/screens/site/SiteMenu.tsx` (menu, basket drawer, floating basket button), `client/src/screens/site/SiteForms.tsx` (booking and event forms), `client/src/screens/site/site.css`
- Modify: `client/src/app/App.tsx` (`/` → lazy `Site`; `/qr` → `QrMenu` with no mode)
- Modify: `client/src/screens/qr/QrMenu.tsx` (remove the `delivery` mode and everything only it used)

**Interfaces:**
- Consumes: `/api/online/menu` (with `zones`, `desc`), `/api/site/booking`, `/api/site/event`; `DeliveryForm`, `DeliveryStatus`, `ClosedNote`, `PhoneLink`, `loadSaved` (`qr/Delivery.tsx`); `ItemSheet` (Task 7); `unitFor` (`lib/money.ts`); `siteRules.ts` and `content.ts` (Task 7).
- Produces: `default function Site(): JSX.Element`.

- [ ] **Step 1: Build the page** section by section in the order of the spec's Goals list, matching the design file's layout, colours and fonts. Rules not visible in the design:
  - Fonts: on mount, add one `<link rel="stylesheet">` to Google Fonts (Cormorant Garamond 500/600/700 + italic 500, Kaushan Script, Figtree 400–700); staff screens never load it.
  - Load `/api/online/menu` on mount and every 60 s while the page is visible. While it fails, the fixed sections still show and the menu section shows « Connexion impossible » with « Réessayer ».
  - Menu: « Plats / Boissons » switch, category chips (photo of the first dish), dish cards (photo, name, `desc`, price with « dès » when a variant group exists, « Choisir » when the dish has choices else « + Ajouter »). Sold-out and « pas encore prêt » items behave as in `QrMenu.tsx` (`soldout`, `soon`).
  - Basket drawer: same cart line rules as `QrMenu.tsx` (`addToCart`, `bump`), then `<DeliveryForm>` and, after sending, `<DeliveryStatus>`. Restyle their `qr-*` classes inside `.site-drawer` in `site.css`; do not change their logic. When `loadSaved()` has an order, the top menu shows « Suivre ma commande ».
  - Bar cards from `barCards()`; spaces show `zones[name]` + « tables » only when present.
  - Booking form: date select from `bookDays(menu.hours.days, today, 60)` labelled with `dayLabel`, time select from `bookTimes`, people 1–8, area, name, phone; « Plus de 8 personnes ? Organisez un événement » scrolls to the event form. On success: « Demande envoyée » card (design copy) and « Modifier » reopens an empty form prefilled with name and phone. Server errors show under the button.
  - Event form: type cards, date (`eventDays`), space, guests (9–500), name, phone, notes. Success card as in the design.
  - Hours and phone in « Nous trouver » and the order section come from the menu response; WhatsApp from `waLink`. Map: a block with the address and a « Voir sur Google Maps » link to `https://www.google.com/maps/search/?api=1&query=Djidjol%C3%A9%20Lom%C3%A9`.
  - Phones first: everything works at 360 px wide; the drawer is a bottom sheet under 720 px, a right panel above.
  - `document.title` = « Au Village · Restaurant, bar & lounge à Djidjolé, Lomé ».
- [ ] **Step 2: Remove the delivery mode** from `QrMenu.tsx` and route `/` to `Site` in `App.tsx`.
- [ ] **Step 3: Verify** `cd client && npx vitest run && npx tsc -p tsconfig.json --noEmit && npm run build`. Expected: PASS and the build lists a separate `Site` chunk. On the dev server, at 360 px and 1280 px wide: order a dish with choices and send it (the Caisse rings, the status page shows « En attente d’appel »); send a booking and an event (the Caisse rings); `/qr?t=…` still works as before.
- [ ] **Step 4: Commit** `git commit -m "Website: the full Au Village site at the main address"`.

---

### Task 9: Notes for the next agent

**Files:**
- Modify: `AGENTS.md`

- [ ] **Step 1:** Add a section « Public website, bookings and event requests »: where the website lives (`client/src/screens/site/`, fixed content in `content.ts`, photos to swap there), the routes in `server/src/site.ts`, the `resa` statuses `request`/`refused` and `zone`/`web`, the `event:` record and `server/src/events.ts`, the customer user `server/src/publicUser.ts`, the Caisse block `cashier/Bookings.tsx` and its ring hook, the back-office page `manager/Reservations.tsx`, and that only the public site loads Google Fonts. Update the « Online delivery orders » section: `/` is now `Site.tsx`, `QrMenu.tsx` serves only `/qr`.
- [ ] **Step 2: Commit** `git commit -m "AGENTS.md: notes on the public website and bookings"`.
