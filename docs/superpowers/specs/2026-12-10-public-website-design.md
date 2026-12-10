# Public website (main address): design

Date: 2026-12-10. Status: written, reviewed, waiting for approval.

## Why

Au Village opened in Djidjolé (Lomé) in December 2026. Today the main address `https://restaurant-auvillage.com/` shows only a plain delivery-ordering page. The owner wants a real restaurant website there. It must do three jobs, all equally important:

1. Take delivery orders (this works today; only the look changes).
2. Take table bookings.
3. Take private event requests (birthday, wedding, company meal…).

Bookings and event requests must reach the staff. The **Caisse screen** (`/caisse`, the till and bar screen run by one person) handles both. The **back office** (manager) sees the same lists and can change them.

## Source of the design

`Restaurant website planning/Au Village v2.dc.html` is the design to build. The two « Restaurant Website » files and the first « Au Village » file are older drafts: ignore them.

The design file runs on a design tool's engine (`support.js`, `<x-dc>`, `{{ }}` templates, `image-slot`). That engine is not used in production. The page is rebuilt as React code inside the existing client app. Colours, fonts, spacing and section order follow the design file.

Look of the design, to keep:
- Fonts: Cormorant Garamond (titles), Kaushan Script (the « Village » flourish), Figtree (body). Loaded from Google Fonts like in the design.
- Colours: cream background `#fbf6ec`, dark green ink `#1b231d` / `#1f4a2b`, dark bar section `#14201b`, orange accent `#c0561f`, gold `#d9a43a`, pale green sections `#eaf0e4`.
- The logo is `assets/logo.jpg` in the design folder (the app already serves `/logo.jpg`; check they are the same file).

## Goals

- `/` becomes the full website of the design, section by section:
  1. Sticky top menu: logo, links (La maison, La carte, Nos espaces, Événements, Nous trouver), « Panier » with the count, « Commander ».
  2. Hero: « Restaurant Au Village, Le goût authentique », the intro text, buttons « Commander en livraison » and « Réserver une table », and the rotating photo circle with captions.
  3. Services strip.
  4. La maison (the story, « Nouveau à Djidjolé depuis décembre 2026 »).
  5. La carte with online ordering: food / drinks switch, category chips, dish cards with photo, price and an add button, the choice sheet for a dish (portion, side, chili, extras), the basket drawer, the delivery form, and the order status.
  6. Bar & lounge.
  7. Nos espaces (Paillote, Esplanade, Terrasse) with « Réserver → » and « Privatiser → » links.
  8. Table booking form.
  9. Private events (event type cards and the request form).
  10. « Comment ça marche ? » (delivery steps).
  11. Nous trouver (address, phone, WhatsApp, delivery hours, payment) with a map image.
  12. Footer.
  13. The floating « Voir ma commande » basket button on phones.
- The menu, prices, options, photos, sold-out items, opening hours and the pause switch come from the real data, exactly as today's delivery page does.
- A table booking or an event request sent from the site rings the Caisse screen and shows in a list there. The cashier calls the customer back, then confirms or refuses.
- The back office shows the same bookings and event requests and can change them.
- Works well on phones first (most customers will use a phone), and on computers.

## Non-goals

- The QR menu at `/qr` (customers seated at a table) keeps its current look. It still uses `QrMenu.tsx`.
- No online payment. Cash only, as today.
- No editing of website texts or big photos from the back office. The owner chose to have them fixed in the code ("option A"). Swapping them later means a code change.
- The customer page does not show « booking confirmed » after the call. It shows only « Demande envoyée, on vous rappelle ». The phone call is the confirmation.
- No customer accounts, no emails, no SMS.
- The waiter tablet gets no booking screen back.

## Anti-goals (would be a failure even if it works)

- Ordering logic copied into a second place. Ordering must stay one set of code shared with what works today.
- A booking or event request that nobody sees. If the Caisse screen is closed, the request must still be waiting there when it opens, and the back office must also show it.
- A flood of fake requests burying the Caisse screen. Same protection as online orders: limits per phone, per IP address, and in total.
- Customers' phones downloading the staff screens' code. The website stays its own lazily loaded piece, like today's `QrMenu`.
- Breaking today's online orders while rebuilding the page.

## Constraints

- Read `AGENTS.md` first. Its rules apply (the import loop warning in `server/src/online.ts`, the Mac letter-case rule, sorting tickets by `paid_at`, etc.).
- Nothing runs on the owner's Mac except editing files and git. Tests, type checks and builds run on the server (`atbef-vps`), where the Docker build is the check.
- All customer-facing text is in French, in the tone of the design.
- Phone numbers: 8 digits after taking away spaces and an optional +228 (`telDigits`, same rule as orders).
- The restaurant's clock is Lomé time (`Africa/Lome`).
- The big photos are stock photos from Unsplash for now. Keep the photo credit line, as the design does, until the owner sends real photos.

## Approaches considered

1. **Rebuild the design inside the existing app (chosen by the owner).** A new screen for `/`. The ordering part reuses today's code and server routes. Two new public routes receive bookings and event requests. The Caisse screen and the back office get the new lists. One codebase, one deploy, same tests.
2. **A separate static website built from the design HTML.** Closer to the design pixel for pixel, but the ordering logic would exist twice and drift apart. Rejected.
3. **Serve the design file as it is.** It runs on the design tool's engine, which is not made for a live site. Rejected.

## How it works

### 1. The website screen (client)

- `client/src/app/App.tsx`: `/` loads a new lazily loaded screen, for example `client/src/screens/site/Site.tsx`. `/qr` keeps `QrMenu` in mode `table`. The `delivery` mode of `QrMenu.tsx` is no longer used by any address and is removed, together with the parts of `QrMenu.tsx` only it used, once the new page works.
- The page loads `/api/online/menu` like today (menu, sold-out, `soon`, open/closed, hours, phone) and reloads it every minute while visible.
- Reuse, do not copy:
  - `client/src/screens/qr/Delivery.tsx`: `DeliveryForm` (name, phone, address, landmark, note, send) and `DeliveryStatus` (the order steps, polled every 15 seconds). Restyle them for the new page; keep their logic. If the restyle needs different markup, split each into its logic (hook or pure function) and its look, and keep one logic.
  - `client/src/screens/qr/deliveryRules.ts`: phone rule, saved orders, steps, closed text.
  - The dish choice sheet logic (`ItemSheet` in `QrMenu.tsx`: required choices, sold-out supplements, price with `unitFor`). Move it to a shared file so both `/qr` and `/` use it.
- The menu section follows the design: a « Plats / Boissons » switch (category `dest`: `cuisine` or `bar`), category chips, then a grid of dish cards with a big photo. The owner confirmed every dish and drink has a photo in the back office, so the card is built around the photo. A plain icon stays as a fallback for an item added later without one. Never use stock photos for dishes: a customer could take them for the real plate.
- The design has photos on category chips; real categories have none, so a chip uses the photo of its first dish.
- The design shows a short description under some dishes. Real menu items have no description field. **Builder's call, marked here:** add an optional `desc` text (up to about 140 characters) to a menu item, editable in the back office menu screen (`client/src/screens/manager/Carte.tsx`), sent by `menuItems()` in `server/src/qr.ts`. Dishes without one show nothing there.
- Closed or paused: the menu stays readable, the send button is replaced by the closed text, like today.
- The basket is a drawer (side panel on a computer, bottom sheet on a phone) as in the design. It holds the basket, the delivery form, then the order status after sending.
- Everything else on the page (texts, big photos, spaces, event types, delivery steps, address) is fixed content in the code. Keep it in one data file (for example `client/src/screens/site/content.ts`) so a later swap of photos or words touches one place. Big photos go in `client/public/site/` when the owner sends them; until then use the Unsplash links from the design files (`av-extra.js`, `olmo-images.js`, `au-village-photos.js`).
- **Parts of the fixed text that come from real data** (owner's decision, so customers never see a wrong price or count):
  - Bar & lounge cards: one card per bar category (up to four, in menu order). Title = the category name. Text = the names of its first three or four items. Price = « dès » + the lowest price in that category. Photo = its first item's photo. The design's typed prices and drink names are not used.
  - Nos espaces: the table count of each space (« 15 tables ») is the number of tables of the floor-plan zone with that name. If no zone has that name, show no count.
  - The hero intro text that names dishes (« Banku tilapia, poulet local braisé… ») stays as written in the design.
- Opening hours shown in the « Nous trouver » section and the order section come from the real settings (`hours`), not the design's fixed « 11h – 22h30 ».
- The phone number shown comes from the real settings (`phone`). The WhatsApp link uses the same number (`https://wa.me/228XXXXXXXX`).
- « Nous trouver » map: the design leaves an empty slot. Use a link to Google Maps for Djidjolé with a static image or a plain styled block; no embedded map script.

### 2. Table bookings

**Customer side** (form in the design): date, time, number of people, area wish, name, phone.
- Time choices: those of the design: 12:00 to 13:30 and 19:00 to 21:30, every half hour.
- Area wish: « Sans préférence », « Esplanade », « Terrasse », « Paillote ».
- Date: today up to 60 days ahead. A time already past today is refused.
- Days: only the open days of `settings.online.days`, the same days as delivery (owner's decision: no new setting). Closed days cannot be picked in the form and are refused by the server.
- The pause switch at the Caisse stops food orders only. Bookings and event requests are still taken while online ordering is paused or outside delivery hours.
- The website does not check whether tables are free: the cashier calls back anyway.
- People: 1 to 8. The design sends groups of more than 8 to the event form (« Plus de 8 personnes ? Organisez un événement »).
- After sending: « Demande envoyée. Merci {nom}, on vous rappelle ! » with the summary and a « Modifier » link that reopens a fresh form (it does not edit the request already sent).

**Server**: new public route `POST /api/site/booking` in a new file `server/src/site.ts`.
- Checks every field again (same rules as above, the phone with `telDigits`).
- Limits, like `onlineOrder`: per IP (`tooMany`), per phone (at most 3 bookings still waiting per phone), and in total (at most 30 waiting requests).
- Saves a `resa:<id>` record through `applyChangeset` as the customer user (like `addAlert` does), with:
  `{ id, day, at, name, tel, n, table: '', zone: <wish>, note: '', status: 'request', web: true, by: 'site', createdAt }`.
- Adds a journal event `{ kind: 'resa', text: 'Réservation en ligne reçue · <nom> · <n> pers. · <jour> <heure>' }`.

**Record and rule changes** (`server/src/tablet.ts`, `resaRule`, and `client/src/lib/types.ts`):
- New statuses: `request` (sent from the site, waiting for the call) and `refused`. Existing statuses stay: `upcoming` (confirmed), `seated`, `noshow`, `cancelled`.
- New optional fields: `zone` (the wish), `web` (true when it came from the site).
- A table is required only when the status is not `request` or `refused`. Confirming means picking a table.
- `caisse` and `admin` may change a request. The rule already allows them; keep the tablet allowed for the old data only.
- The snapshot section already sends bookings from yesterday on. Requests in the past that were never handled must stay visible until handled: also send `request` records whatever their day.

**Caisse screen** (`client/src/screens/cashier/`):
- A « Réservations » block next to the online orders block (`OnlineOrders.tsx`), only in the « Encaisser » view, same card style.
- It lists requests waiting for a call, oldest first: name, number of people, day and time, area wish, and the phone as a tap-to-call link.
- A new request rings (`chime()`) and shows a toast, like a new online order. While a request waits more than 10 minutes, the chime comes back every 10 minutes (bookings are less urgent than food orders).
- Tapping a request opens a sheet: « Confirmer » with a table picker (tables of the floor plan, those of the wished area first), or « Refuser ». In the picker, a table already confirmed for another booking within two hours of that time (same day) is greyed out with the other booking's name and time. It stays tappable after a warning, since the cashier knows best. Both are pure actions in a tested file (like `cashier/online.ts`), with a journal line.
- Below the requests, a short « Aujourd'hui » list of today's confirmed bookings (time, name, people, table), so the cashier can greet them. Tapping one lets the cashier mark it « Installés », « Absents » or « Annulée » (the existing `setResaStatus`).
- The « Bar » view must still ring for a new request (the request block stays mounted, like the bar stays mounted in the other view). **Builder's call:** the ring logic lives in a small hook mounted by `Cashier.tsx` itself, not inside the block, so it rings whatever view is shown.

**Back office** (`client/src/screens/manager/`):
- A « Réservations » page: tabs « À rappeler » (requests), « À venir » (confirmed, by day), « Passées ». Same actions as the Caisse, plus editing every field and creating a booking by hand (for phone bookings).
- « Passées » covers the last 90 days, for bookings and events. The shared snapshot keeps sending only yesterday onward; past records come from a new admin-only route (for example `GET /api/site/past?days=90`).

### 3. Private event requests

**Customer side** (form in the design): event type (Anniversaire, Dot & mariage, Entreprise, Baptême & famille), date, space (Paillote, Terrasse, Esplanade, « Tout le village »), number of guests, name, phone, notes.
- Date: from tomorrow up to one year ahead, any day of the week (events are arranged on the phone). Guests: 9 to 500.
- After sending: « Demande envoyée. Merci {nom}, on s'en occupe ! » with the summary and « Nouvelle demande ».

**Server**: `POST /api/site/event` in `server/src/site.ts`. Same checks and limits as bookings (at most 3 waiting per phone; they count in the same total of 30).
- New record `event:<id>`: `{ id, type, day, space, guests, name, tel, notes, status: 'request', createdAt, by: 'site' }`, then after the call `status: 'confirmed' | 'refused'`, `staffNote` (what was agreed, the quote), `doneBy`, `doneAt`.
- New rule `eventRule` (prefix `event:`): `caisse` and `admin` may change it; only `admin` may delete it. Fields checked like `resaRule`.
- Snapshot: send events whose day is today or later, plus every `request` whatever its day.
- Store and types: add `events: Record<string, EventReq>` to the client state, wired like `resa` in `client/src/lib/store.ts`.

**Caisse screen**: event requests show in the same « Réservations » block, marked « Événement », and ring the same way. The sheet shows every field, a « Ce qui a été convenu » note box, and « Confirmer » / « Refuser ».

**Back office**: an « Événements » tab on the same page (or its own page): to call back, upcoming confirmed events, past ones. Editable.

### 4. Push and other screens

- No phone notifications (web push) for bookings or events in this work. The Caisse screen's sound is enough.
- Kitchen and waiter screens are unchanged.

## Tests

Following the project's habits:
- Server (`server/test/site.test.ts`): booking and event routes accept good input, refuse each bad field, apply the limits; the `resa` rule accepts `request` without a table and refuses `upcoming` without one; the `event` rule allows `caisse` and `admin` only; the snapshot sends old unhandled requests.
- Client: the pure Caisse actions (confirm, refuse, set note) and the booking form rules (dates, times, people) as `*.test.ts` files next to the code.
- Existing online order tests must still pass unchanged.
- All of this runs on the server, not on the Mac.

## Docs

Add a section to `AGENTS.md` once built: where the website lives, the content file, the two new routes, the `resa` statuses, the `event:` record, and the Caisse block.

## Left to the builder

- Exact component split of the website screen and its CSS file names (keep the Mac letter-case rule in mind).
- How to load the design's fonts (a `<link>` added by the site screen only, so staff screens do not load them).
- Image sizes and lazy loading for the big photos.
- The look of the Caisse « Réservations » block and the back-office page, in the style of the existing screens.
