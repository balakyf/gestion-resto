# Online delivery orders on the main address — design

Date: 2026-12-07. Status: approved by the owner on 2026-12-07.

## Why

Today `https://restaurant-auvillage.com/` opens the staff screen list ("Choisissez l'écran de cet appareil").
Customers have no use for it. The owner wants the main address to be the place where customers order food,
which the restaurant cooks and delivers.

Success: a customer on a phone opens the main address, picks dishes, sends the order, gets a call from the
cashier, and receives the food at home. The cashier never retypes an order.

## Decisions made with the owner

- **Payment:** cash on delivery only, for now. The rider collects the money and hands it to the till, as for
  today's delivery orders. No mobile money, no online payment.
- **Delivery fee:** set by the cashier during the confirmation call (option A). The customer page says the fee
  is confirmed by phone. No fixed fee, no neighbourhood price list.
- **Who handles online orders:** the cashier, on the till screen (`/caisse`). Waiter tablets do not handle them.
- **When the restaurant is closed:** opening hours set in the back-office, plus a pause switch on the till
  (option B). The page takes orders only when both say "open".
- **How it is built:** inside the current app (approach A below).

## Goals

1. The main address shows the customer ordering page.
2. The staff screen list moves to `/equipe`.
3. A customer can build a basket from the live menu and send a delivery order with name, phone, address and
   landmark.
4. The till rings and shows each new online order. The cashier accepts it (setting the fee and leaving out
   items if needed) or refuses it.
5. An accepted order becomes a normal delivery order (L-001…) and goes to the kitchen and the bar like any other.
6. The cashier marks the order "Parti en livraison" when the rider leaves.
7. The customer's page shows where the order stands, without an account.
8. Online ordering follows opening hours and the till's pause switch.

## Non-goals (not now)

- Online payment or mobile money.
- Takeaway pickup ordered online (customers who want pickup can still phone).
- Customer accounts, login, order history across devices.
- Delivery zones with prices, maps or GPS location.
- SMS or WhatsApp messages to the customer.
- Rider app or rider tracking.
- Tablets or the kitchen taking online orders before the cashier accepts them.

## Anti-goals (would count as failure even if it works)

- Food reaching the kitchen before a human has called the customer. Every online order must be accepted at the
  till first.
- The customer choosing or changing a price. The server prices every line from the menu, as the QR menu does.
- Online order traffic slowing down or breaking service screens.
- Customers' phone numbers and addresses shown to anyone outside the staff app.

## Constraints

- Lomé, Togo. Phones on slow 3G. The page must stay light (the QR menu already loads photos one by one and caches them).
- Old Android browsers exist (see the `dvh` fix of 2026-12-07). Use the same CSS fallbacks.
- French everywhere on screen. Prices in F CFA, formatted like the rest of the app.
- The time zone is `Africa/Lome` (UTC+0, no daylight saving). Opening hours are checked on the server in that zone.
- Deployment: one Docker app on atbef-vps behind Apache. No new service, no new domain.

## Approaches considered

- **A. Inside the current app (chosen).** Reuse the QR menu page and the server's QR order path. Online orders
  arrive as a new kind of alert, and the till turns them into normal delivery orders. Least new code, because
  menu, pricing, spam limits, delivery orders, kitchen tickets, bills and reports already exist. Trade-off: one
  app, so a deploy restarts the customer page for a few seconds.
- **B. A separate small website** (for example `commande.restaurant-auvillage.com`) that sends orders to the app.
  Rejected: two things to deploy, menu and pricing code duplicated, and the main address would still need a home.
- **C. Menu page with a WhatsApp button.** Rejected: no ring at the till, no order status, the cashier retypes
  every order.

## How it works today (what this builds on)

- `client/src/app/App.tsx` picks the screen from the address. `/` shows `Home.tsx` (the staff list). `/qr`
  shows the customer QR menu without login.
- `server/src/web.ts` serves `index.html` for a fixed list of addresses (`pages`).
- `server/src/qr.ts` is the customer QR server: menu (`/api/qr/menu`), order (`/api/qr/order`), status
  (`/api/qr/status`), photos. It prices lines from the menu (`priced`), refuses sold-out items, limits requests
  per IP (`tooMany`), and stores a customer order as an `alert:<id>` record of kind `qr` in the shared state
  (`addAlert`, written as the `CUSTOMER` user). Old alerts are cleaned up automatically.
- `client/src/screens/qr/QrMenu.tsx` is the customer menu page: dishes then drinks, item choices, basket, send,
  then a status view that polls `/api/qr/status`.
- On the tablet, `confirmQr` / `refuseQr` in `client/src/screens/tablet/actions.ts` turn a `qr` alert into
  order lines (status `sent`, line uid `<alertId>-<index>`, field `qr: <alertId>`) or refuse it.
- Delivery orders already exist: `createTakeaway(id, w, cust, 'deliv', fee)` makes an order `L-00x` with
  `kind: 'deliv'`, `cust: { name, tel, addr, landmark }` and `fee`. `nextOrderId` picks the number. The till,
  bills (`screens/cashier/bills.ts`), tickets and reports already show the delivery fee.
- The till (`screens/cashier/Cashier.tsx`) has two tabs, "À encaisser" and "Encaissées". The cashier role
  (`caisse`) may change orders (`server/src/rules/order.ts`).
- `settings` can be changed only by `admin` (`server/src/rules/basic.ts`). The back-office edits it in
  `screens/manager/Etab.tsx`.
- The kitchen screen plays a sound for new tickets (`screens/kitchen/Kitchen.tsx`).

## The design

### 1. Addresses

- `/` → the new customer delivery page.
- `/equipe` → the current staff list (`Home.tsx`, unchanged apart from its address).
- Add `/equipe` to `pages` in `server/src/web.ts`.
- `/tablette`, `/cuisine`, `/bar`, `/caisse`, `/manager`, `/stock`, `/qr` do not change.
- The customer page has no link to the staff screens (owner's decision, 2026-12-07). Staff type `/equipe` or
  their screen's address directly.

### 2. Customer page (`/`)

Built from the QR menu. Make the QR menu one shared component with two modes, "table" (today's `/qr`) and
"delivery" (the new page). The table mode must keep working exactly as now.

Flow:

1. Header: logo, "Au Village", "Livraison · paiement en espèces à la livraison". The restaurant's phone number
   from `settings` if there is one, as a tap-to-call link.
2. If online orders are closed: a clear message instead of the send button. The menu stays readable.
   - Outside hours: "Fermé pour le moment. Commandes en ligne de 11:00 à 22:30."
   - Paused at the till: "Nous ne prenons plus de commandes en ligne pour le moment. Réessayez un peu plus tard."
3. Menu: same as the QR menu (dishes then drinks, choices, sold-out items hidden, photos).
4. Basket, then a form: Nom, Téléphone, Quartier et rue, Repère (facultatif), Note pour la commande (facultatif).
   Name, phone and address are required. The phone must have 8 digits after removing spaces and an optional
   `+228` / `228` (reuse `telDigits` from `server/src/customers.ts`).
5. The send step shows: subtotal, "Frais de livraison : confirmés par téléphone", "Paiement en espèces au livreur".
6. After sending: "Commande envoyée. Nous vous appelons pour confirmer." and the status view.
7. The phone keeps the order id and its secret token in `localStorage`, so the customer can close the page and
   come back. The form also remembers name, phone and address on that phone for next time.

Status the customer sees, in order:

| Status | Shown when |
|---|---|
| En attente d'appel | sent, not yet accepted |
| Refusée | the cashier refused it. Text: "Nous n'avons pas pu confirmer votre commande. Appelez-nous au …" |
| Confirmée | accepted, fee known. Shows the fee and the total to pay |
| En préparation | at least one line is being prepared |
| Prête | all kept lines are ready |
| En route | the cashier pressed "Parti en livraison" |
| Livrée | the bill was paid at the till |

| Annulée | the order was accepted, then cancelled at the till (for example, nobody home) |

Items the cashier left out are shown crossed out with "indisponible".

How the server finds the order's state (builder check, 2026-12-07):

- Delivery numbers (`L-001`) start again each day, so the status must not look orders up by number alone.
  Follow the line uids instead: every accepted line has uid `<alertId>-<index>`, and paid tickets keep line uids
  (`PaidLine.uid`). An open order whose lines carry the alert id is "in progress". A paid ticket in the last
  24 hours whose lines carry it is "Livrée" (`status: 'paid'`) or "Annulée" (`status: 'cancelled'`).
- The phone number shown in the refused message is `settings.phone`. If it is empty, the message leaves the
  number out.

### 3. Server (`server/src/qr.ts`, or a new `server/src/online.ts` reusing its helpers)

New public routes (no login), same error style as the QR routes:

- `GET /api/online/menu` → the menu (same shape as `qrMenu` without table and waiter), plus
  `{ open: boolean, reason: 'hours' | 'paused' | null, hours: { from, to }, phone }`.
- `POST /api/online/order` → body `{ lines, name, tel, addr, landmark, note }`.
  - Refuse when closed (status 409 with the French message above).
  - Price and check lines exactly like `qrOrder` (reuse the loop: on sale, not sold out, quantity 1–50, at most
    30 lines, `priced`).
  - Limits: per IP like the QR menu, and per phone number (for example 3 orders waiting at the same time,
    6 per hour).
  - Creates `alert:<id>` with `kind: 'web'`, `status: 'new'`, `at`, `lines`, and
    `cust: { name, tel, addr, landmark }`, `note`. The id is long and random (at least 16 random bytes, base64url).
    It is the customer's secret: whoever knows it can read that order's status.
  - Journal event text: "Commande en ligne reçue · <name>".
  - Returns `{ id }`.
- `GET /api/online/status?id=<id>` → the status table above, the fee once confirmed, the total, and which lines
  were left out. Reads the alert, and once accepted, the order it points to (`alert.order`), or the paid ticket
  once it has been paid.

Alerts of kind `web` must be kept until the order is paid or 24 hours have passed, so the status page keeps
working during the evening. Adjust the cleanup in `oldAlerts` for this kind.

Opening hours and pause:

- Opening hours live in `settings.online = { from: 'HH:MM', to: 'HH:MM', days: number[] }` (days the restaurant
  is open, 0 = Sunday). Edited by the manager in the back-office (`Etab.tsx`). Default when not set: every day,
  11:00–22:30. A closing time before the opening time means it closes after midnight.
- The pause switch is a separate shared record `online` = `{ paused: boolean, by, at }`, because `settings` is
  admin-only. New rule: only `caisse` or `admin` may change it.
- Ordering is open when the time is inside the hours **and** the record is not paused.

### 4. Till (`/caisse`)

- A new block above the bills: "Commandes en ligne · N". Each card shows the time it arrived, name, phone
  (tap to call), address, landmark, note, the lines with their choices, and the subtotal.
- The till plays a sound and shows a toast when a new online order arrives (same approach as the kitchen sound).
  The sound repeats gently while an order waits for more than 2 minutes, so it is not forgotten during a rush.
- Opening a card gives:
  - fee buttons 500 / 1 000 / 1 500 / 2 000 F (same list as `NewDeliverySheet`, shared constant);
  - a tick per line to leave items out;
  - **Accepter et envoyer en cuisine**: one change that creates the delivery order with `nextOrderId(st, 'deliv')`,
    `kind: 'deliv'`, `cust` from the alert, `fee`, waiter = the cashier, and the kept lines as `sent` lines
    (same shape as `confirmQr`: uid `<alertId>-<index>`, `round`, `sentAt`, plus a field naming the alert). The
    order also records the alert id (`web: <alertId>`). The alert becomes `confirmed` with `by` and `order`.
    The bill then appears in "À encaisser" like any delivery.
  - **Refuser**: the alert becomes `refused`.
- On an accepted online delivery's bill, a button **Parti en livraison** sets `out: <time>` on the order. It shows
  "En route depuis 18:42" afterwards. The cashier records payment as today when the rider returns.
- A switch in the till header: **Commandes en ligne : ouvertes / en pause**. It shows "fermées (horaires)" when
  outside hours.

### 5. Other screens

- Waiter tablets ignore alerts of kind `web` in their "À traiter" list. Check `alertForMe` in
  `screens/tablet/Plan.tsx` and the new-alert sound logic in `screens/tablet/Tablet.tsx`.
- Once accepted, the order is a normal `L-00x` delivery: tablets list it, the kitchen and bar get its tickets, the
  manager sees it in orders. The kitchen ticket label shows "Livraison" (check `Kitchen.tsx`, which today labels
  `take` and `qr` tickets).
- The back-office "Établissement" screen gets the opening hours fields.

### 6. Tests

Follow the existing server tests (`server/src/*.test.ts`) and client tests (`client/src/**/*.test.ts`):

- order refused when closed (hours) and when paused;
- prices come from the menu, not from the request;
- sold-out and removed items refused;
- limits per IP and per phone;
- status goes waiting → confirmed (with fee) → preparing → ready → on the way → delivered, and refused;
- status with an unknown or malformed id returns "not found" without leaking anything;
- the accept action creates exactly one delivery order even if pressed twice or replayed;
- the pause record can be changed by `caisse` and `admin`, not by `tablette`;
- the table QR menu still works.

## Left to the builder

- Whether the online server code lives in `qr.ts` or a new `online.ts`.
- How to split `QrMenu.tsx` into shared parts and two modes.
- Exact card layout on the till, within the existing till style.
- Sound file and repeat timing.
- Exact limit numbers.

## Calls I made (not discussed with the owner)

- Staff list moves to `/equipe`.
- Phone number required, 8 digits, Togo format.
- The cashier counts as the waiter of an accepted online order.
- The customer can leave a note. The form is remembered on the phone.
- Default hours 11:00–22:30 every day until the manager sets them.
- "Parti en livraison" lives on the till only.
- An order's status page works for 24 hours.
