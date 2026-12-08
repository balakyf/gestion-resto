# Au Village: notes for agents

## Accounts, passwords and sign-in
- Server rules: `server/src/auth.ts` (scrypt hashing, `MIN_PASSWORD` = 8, login, sessions, cookie `av_session`).
- Staff accounts are saved through the generic changeset route. The rule is `server/src/rules/staff.ts`: admin only, 8 characters minimum, a new `pw` ends that person's sessions. `pin` is the clock-in PIN.
- Back-office team screen: `client/src/screens/manager/Staff.tsx` (create, edit, suspend, « Nouveaux codes », « Changer le mot de passe »). Journal lines come from the `{ kind: 'staff', text }` returned by `store.update`. Never put a password in that text.
- Sign-in gate for every screen: `client/src/app/Boot.tsx`. The tablet has its own form: `client/src/screens/tablet/Login.tsx`. Both call `login()` in `client/src/lib/store.ts`, which checks that the browser kept the session.
- In production the cookie is https-only (`COOKIE_SECURE=1` in `deploy/Dockerfile`). A page opened with `http://` cannot keep a session. The server sends HSTS for that reason (`server/src/app.ts`).

## Tests
- Server tests live in `server/test/*.test.ts` (helpers in `server/test/helpers.ts`, real Postgres).
- Client tests live next to the code: `client/src/**/*.test.ts` (node environment, `fetch` and `location` are faked by hand).

## Online delivery orders (main address)
- `/` is the customer page (no login): `client/src/screens/qr/QrMenu.tsx` in mode `delivery`. Its form and status view are `client/src/screens/qr/Delivery.tsx`; small rules (phone, kept orders, steps) are `deliveryRules.ts`. `/qr` is the same page in mode `table`. The staff screen list is at `/equipe` (`Home.tsx`).
- Server: `server/src/online.ts` (hours in Lomé time, pause, `/api/online/menu|order|status`). It reuses the QR helpers exported from `server/src/qr.ts` (`checkLines`, `addAlert`, `tooMany`, `menuItems`). Do not import `rules/money.ts` from it: that creates an import loop that leaves a rule undefined.
- An online order is an `alert:<id>` of kind `web` until the till accepts it. The till code is `client/src/screens/cashier/online.ts` (pure actions, tested) and `OnlineOrders.tsx` (block, accept sheet, pause switch). Accepting makes an `L-00x` order with `web: <alertId>` and a bill mark, so it shows in « À encaisser ».
- Hours are `settings.online` (back-office `Etab.tsx`); the pause is the shared record `online` (rule: caisse or admin).
- On a Mac the disk ignores letter case: never put `Foo.tsx` and `foo.ts` in the same folder.

## Sales typed in afterwards (« Ajouter une vente »)
- For sales the till could not record (no internet). Back office, Ventes & rapports: button « Ajouter une vente » and the card « Ventes ajoutées après coup » (`client/src/screens/manager/LateSales.tsx`). Small rules and server calls: `client/src/lib/lateSales.ts`.
- Server: `server/src/lateSales.ts`, routes `/api/late-sales` (admin only). A late sale is a normal row in `payments`: menu prices (`priced` from `qr.ts`), a ticket number, stock taken out, `paid_at` = the real hour of the sale, and `record.late = { by, at, note }`.
- Cash: it joins the open till only if that till was already open at that hour. Otherwise `shift_id` is null (migration `008_late_sales.sql`), so no till count changes. Only tickets of the open till are pushed live to screens; a ticket with no till must never be pushed, or the till would list it.
- The menu item picker is shared with live orders: `client/src/screens/manager/ItemPicker.tsx`.
