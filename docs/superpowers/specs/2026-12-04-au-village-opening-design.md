# Au Village: opening-day system design

Date: 2026-12-04 · Owner: Jack · Status: draft for approval

## 1. Intent

Au Village (restaurant, bar and lounge in Togo) opens on **Sunday 6 December 2026**. The repository `balakyf/gestion-resto` holds detailed clickable prototypes of every screen, but they are demos: all data lives in one browser's `localStorage`, so two real devices cannot see each other's orders.

The goal is a system the staff can actually run service on from opening night: a waiter takes an order on a tablet, it appears at the kitchen and the bar, comes back as ready, and is paid at the cashier, with the manager able to fix things live. Everything else in the prototypes (stock, QR menu, reports, payroll, campaigns) follows in the weeks after opening.

## 2. Goals for Sunday

Each screen below is the existing prototype screen, connected to a real server. Features not listed are hidden for opening.

**Waiter tablet** (`Tablette Serveur`)
- Sign in with username and password (session stays open until "Verrouiller").
- Floor plan by zone (Esplanade, Terrasse, Paillote), table status.
- Take an order: categories, items, options, quantity, notes; send (one send splits into kitchen and bar tickets); add more rounds later.
- Takeaway orders.
- Ask for the bill; inbox alerts (item sold out, order ready, table moved or reassigned by the manager).
- Request a cancellation (manager approves).

**Kitchen and bar screens** (`Ecran Cuisine et Bar`, one URL per station)
- Incoming tickets with timers; mark items unavailable while accepting, then Accept, then Ready; recall the waiter.
- Sold-out items disappear from tablets until "Remettre en vente".

**Cashier** (`Caisse`)
- Bills waiting for payment, grouped by waiter.
- Cash payment with amount received and change.
- Simple receipt or VAT invoice (customer name and NIF), printed on the receipt printer.
- Discount or "offert", which needs the manager's password, with a reason.
- Open the till with a float; close it with a cash count by denomination and the gap shown.

**Manager back-office** (`Back-office Manager`), only these tabs:
- Live orders: add or remove items, change quantities, move a table, hand a table to another waiter, approve or refuse cancellation requests. Every change is logged.
- Menu and prices (Carte): categories, items, options, prices, kitchen or bar destination, photo, active or not.
- Staff and accounts: create (role, phone, allowed screens), reset password, suspend.
- Today's sales: real totals from today's payments (replaces the demo figures).

**Everywhere**
- French UI, prices in FCFA including 18% VAT (VAT shown as `total × 18/118` on invoices, as the prototype does).
- A clear "Hors ligne" banner when a device loses the server, and automatic catch-up when it comes back.

## 3. Non-goals for Sunday (planned after opening)

Stock module and recipe deductions, QR menu, reports and Excel/PDF exports, expenses, payroll, SMS/WhatsApp campaigns, reservations, customer and staff tabs (ardoises), mobile money, splitting or merging bills, cash withdrawals during service, editable floor plan, PIN clock-in, multi-restaurant support, a true offline mode.

## 4. Anti-goals (failure even if it "works")

- An order is lost, or sent to the kitchen twice, because of a bad connection or two devices acting at once.
- Any screen shows invented demo data in production: simulated orders, fake sales figures, placeholder staff or menu, "simulated kitchen answers".
- Someone who is not signed in, or not allowed, can change an order, a price or a payment.
- The amount for a table differs between the tablet, the cashier and the back-office.
- A paid bill can be changed afterwards without a trace.

## 5. Constraints

- **Deadline:** usable and tested by Sunday 6 December; about two working days.
- **Hosting:** one VPS, no computer at the restaurant (Jack's decision). The restaurant's internet is therefore required for service. Recommended on-site safeguards: a 4G backup router with automatic failover, and paper order pads at the kitchen pass.
- **Devices** (from the prototype's notes): 10" landscape waiter tablets (1280 × 800); kitchen and bar screens and the cashier touchscreen at 1920 × 1080; receipt printer and cash drawer at the cashier.
- **Frontend:** the prototype screens are kept (Jack's decision). They are written for a design tool runtime (`support.js`, which loads React 18 from unpkg) and share state through `au-village-bus.js`.
- **Architecture:** backend (API + database) separate from the frontend, in one repository (Jack's decision).

## 6. Approaches considered

1. **Wire the prototype screens to a new backend (chosen by Jack).** Keep the screens, replace the in-browser shared state with a server that stores data in PostgreSQL and pushes changes live. Only realistic way to have the designed screens working and tested by Sunday. Trade-off: the screens stay on design-tool code; they get rebuilt as clean React screens one by one after opening.
2. **Rebuild the frontend cleanly now** (React + TypeScript). Better long-term base, but in two days the core would be rougher and less tested; rejected for opening, planned for after.
3. **Sync the whole shared state blob to the server** (smallest change: swap `localStorage` for a server copy of the same JSON). Rejected: with several devices writing at once, last write wins and orders get lost, which is anti-goal #1.

## 7. Design

### 7.1 Repository layout

```
gestion-resto/
  Restaurant Management System Design/   (original prototypes, untouched, for reference)
  server/    Node 22 + TypeScript, Fastify, PostgreSQL, WebSocket
  web/       the prototype screens, cleaned up, plus the new API client
  deploy/    Docker Compose, Caddy config, backup script
  docs/
```

The server also serves `web/` as static files, so one domain hosts everything, e.g. `https://<domain>/tablette`, `/cuisine`, `/bar`, `/caisse`, `/manager`.

### 7.2 Data (PostgreSQL)

The server is the only source of truth. Main tables:

- `staff`: name, short name, username, password hash, role (serveur, cuisine, bar, caisse, manager), allowed screens, status (active or suspended).
- `zones`, `tables`: seeded from the real layout (see section 10).
- `categories`, `menu_items`: name, price, category, destination (cuisine or bar), option groups (stored as JSON, same shape as the prototype), photo, active.
- `sold_out`: items currently unavailable, who set it and when.
- `orders`: table or takeaway code, waiter, guests, kind (table or takeaway), opened at, bill request, discount, revision number, status (open, paid).
- `order_lines`: line id, item, name and unit price at the time of sale, quantity, option detail, note, destination, round, status (`draft`, `sent`, `prep`, `ready`, `served`, `cancelReq`, `cancelled`) and the timestamps the screens use.
- `alerts`: the waiter inbox (sold out, ready, bill, moved, reassigned).
- `shifts`: cashier, opened at, float, closed at, counted by denomination, expected, gap.
- `payments`: order snapshot, total, received, change, receipt or invoice, invoice name and NIF, cashier, shift, ticket number. Ticket numbers come from a database sequence, never from the device.
- `activity_log`: every change with who, when and what (replaces the prototype's `log`).

Paid orders become read-only. A mistake on a paid bill is fixed by a manager-only "annuler le ticket" with a reason: the payment is marked cancelled (never deleted), the shift totals subtract it, and the bill goes back to pending to be paid again with a new ticket number. Reprinting a receipt is allowed for the cashier.

### 7.3 API

- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`: session cookie (httpOnly). Each screen checks the role and the allowed screens.
- `GET /api/state`: one snapshot in the shape the screens already read (`orders`, `inbox`, `menu` for sold-out, `staff` without secrets, `carte`, today's `paid`, current `shift`), filtered by role where needed.
- Writes (builder's choice, 2026-12-04): to keep the ~22 screen actions unchanged, each action sends a *changeset* listing only the records it touched (one table's order, one alert, one staff account, the menu, a payment...), each with the revision it was based on. The server checks revisions, role rules and money rules per record, assigns ticket numbers and totals itself, and rejects with a French message when a rule fails. This is not "save the whole state": two devices changing different tables never collide, and two changing the same table never lose an update. The actions this covers are:
  - waiter: send a round, update a table's draft, request the bill, request a cancellation, mark served, read an alert, create a takeaway order;
  - kitchen and bar: accept a ticket (with unavailable lines), mark ready, recall the waiter, put an item back on sale;
  - cashier: open shift, pay (receipt or invoice), apply a discount (manager password checked on the server), close shift;
  - manager: edit lines, move a table, reassign a waiter, approve or refuse a cancellation, save menu items and categories, create, update, reset or suspend staff.
- Every write that changes an order carries the order's revision; if another device changed it first, the server refuses and the screen refreshes and tells the user.
- Every send from the tablet carries an id generated on the tablet, so a retry after a dropped connection never creates a second ticket.

### 7.4 Live updates

One WebSocket per screen. After each successful write, the server broadcasts what changed (the updated orders, alerts, sold-out list, menu or staff) to all connected screens. The client merges it into its local snapshot and calls the existing subscribers, so the screens re-render exactly as they do today with `AVBus.sub`. On reconnect, the client reloads `GET /api/state`.

### 7.5 Frontend changes

- `au-village-bus.js` keeps its interface (`ensure`, `read`, `sub`) but reads from the server snapshot. `update(fn)` disappears: each of the ~22 call sites in the screens becomes a call to the matching API command.
- Remove all demo behaviour: the guide sidebars, simulated kitchen answers, random arriving orders (`arrive()`), the 90 days of fake sales (`au-village-admin.js`), demo stock and reservations, the "any password works" login.
- Replace hard-coded people ("Sélom A.", "Akossiwa M.", "Edem A.", "Ama K.") with the signed-in user.
- Hide the tabs and buttons for non-goals (stock, QR, reports, expenses, payroll, campaigns, reservations, ardoises).
- Serve React and Babel from the VPS instead of unpkg, so screens load fast and keep working from cache.
- Offline: a banner when the WebSocket is down; the tablet keeps unsent rounds and resends them with their id when the connection returns.
- Printing: the cashier prints the receipt through the browser's print dialog to the default printer (the receipt printer, 80 mm), using a receipt-sized print layout. Opening the cash drawer follows the printer's own setting (most drawers open when the printer prints).

### 7.6 Deployment

- Docker Compose on the VPS: the Node app, PostgreSQL, and Caddy for HTTPS (automatic certificate) on a domain or subdomain.
- Database backup every night (`pg_dump`, kept 14 days on the VPS), plus a copy off the server when possible.
- A seed script loads the menu, staff, zones and tables, and creates the first manager account.

### 7.7 Testing before Sunday

- Server tests for the order lifecycle (send, accept with unavailable item, ready, bill, pay), the revision check, duplicate-send protection, discount authorisation, shift close totals.
- An end-to-end run in separate browsers: tablet sends, kitchen and bar accept and mark ready, cashier pays and closes the till, back-office sees it all; and the same with the tablet's connection cut mid-send.
- A rehearsal on the real devices at the restaurant before opening.

## 8. Decided by Jack

- Opening on 6 December 2026; core service loop first, the rest after opening.
- Deploy on a VPS; no computer at the restaurant; no true offline mode.
- Backend and frontend built separately, one repository.
- Keep the prototype screens for opening, wired to the API; rebuild them cleanly afterwards.

## 9. Calls made by Claude (Jack can overrule)

- **Takeaway** is in for opening (it already exists in the prototype); delivery and reservations are not.
- **One till** for the whole venue, one open cashier shift at a time; bar and lounge bills go through the same cashier.
- **Business day = the cashier shift.** "Today's sales" in the back-office means payments of the current shift (or, when none is open, the last closed one), so a night that runs past midnight stays in one day.
- **Corrections on paid bills:** manager-only cancellation with a reason, as in section 7.2.
- **Kitchen and bar screens** sign in once with a station account (role cuisine or bar) and stay signed in.
- **Certified e-invoicing (OTR, 2026 Finance Law):** it concerns sales between VAT-registered businesses, not sales to consumers, and no start date has been set yet; nothing to build for opening. The receipt and invoice carry the business's NIF and RCCM. Sources: [Edicom](https://edicomgroup.com/fr/blog/facture-electronique-certifiee-togo), [Beancount](https://beancount.io/fr/blog/2026/09/16/togo-finance-law-certified-e-invoicing-b2b-otr-platform-guide).

## 10. Data and deployment (Jack, 2026-12-04)

Jack approved the design on 2026-12-04: "we will add the data when the app is ready, just build and we will deploy".

- **Data is entered through the app.** The database starts empty apart from one first manager account (created by a setup command). So the back-office must also let the manager enter, for opening:
  - the menu (already in scope);
  - staff accounts (already in scope);
  - **zones and tables** in a simple list (zone, table name, seats, shape); the floor plan places them on a grid automatically. Dragging tables around stays a non-goal;
  - **business details** for the receipt and invoice: name, address, phone, NIF, RCCM, footer text.
  The prototype's demo menu, staff and tables are available as an optional demo seed for testing only.
- **Deployment is Jack's.** The build ships a Docker Compose setup and a short deployment guide (VPS, domain, HTTPS, backups, first manager account). No VPS details are needed to build.
- **Receipt printing default:** browser printing to an 80 mm thermal printer set as the cashier device's default printer (Chrome on Windows or Linux, ideally in kiosk-printing mode so no dialog appears). Can be changed once the actual device and printer are known.

## 11. Left to the builder

Library choices within Node + TypeScript + PostgreSQL (e.g. Fastify, a migration tool, a WebSocket library), exact endpoint names, how the snapshot is assembled, password hashing, the receipt print layout, and the order in which screens are wired.
