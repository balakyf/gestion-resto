# Au Village: notes for agents

## Accounts, passwords and sign-in
- Server rules: `server/src/auth.ts` (scrypt hashing, `MIN_PASSWORD` = 8, login, sessions, cookie `av_session`).
- Staff accounts are saved through the generic changeset route. The rule is `server/src/rules/staff.ts`: admin only, 8 characters minimum, a new `pw` ends that person's sessions. `pin` is the clock-in PIN.
- Back-office team screen: `client/src/screens/manager/Staff.tsx` (create, edit, suspend, « Nouveaux codes », « Changer le mot de passe »). Journal lines come from the `{ kind: 'staff', text }` returned by `store.update`. Never put a password in that text.
- Sign-in gate for every screen: `client/src/app/Boot.tsx`. The tablet has its own form: `client/src/screens/tablet/Login.tsx`. Both call `login()` in `client/src/lib/store.ts`, which checks that the browser kept the session.
- « Mon compte » in the back office: `client/src/screens/manager/Compte.tsx`, opened by tapping one's own name at the bottom of the menu (`?page=compte`). It changes one's name, username and phone (staff changeset, so admin only) and one's password.
- Changing one's own password goes through `POST /api/auth/password` (asks the current one). It signs out the person's other devices and keeps this one. The form is shared: `client/src/ui/PasswordForm.tsx`, also used by the tablet's Profil > Compte. Never use the staff changeset `pw` for oneself: it ends every session, this one too.
- In production the cookie is https-only (`COOKIE_SECURE=1` in `deploy/Dockerfile`). A page opened with `http://` cannot keep a session. The server sends HSTS for that reason (`server/src/app.ts`).

## Tests
- Server tests live in `server/test/*.test.ts` (helpers in `server/test/helpers.ts`, real Postgres).
- Client tests live next to the code: `client/src/**/*.test.ts` (node environment, `fetch` and `location` are faked by hand).

## Online delivery orders (main address)
- `/` is the public website (no login): `client/src/screens/site/Site.tsx`. Its basket drawer reuses the delivery form and status view from `client/src/screens/qr/Delivery.tsx`; small rules (phone, kept orders, steps) are `deliveryRules.ts`. `/qr` is the table menu, `client/src/screens/qr/QrMenu.tsx`, and it has no delivery mode any more. The staff screen list is at `/equipe` (`Home.tsx`).
- Server: `server/src/online.ts` (hours in Lomé time, pause, `/api/online/menu|order|status`). It reuses the QR helpers exported from `server/src/qr.ts` (`checkLines`, `addAlert`, `tooMany`, `menuItems`). Do not import `rules/money.ts` from it: that creates an import loop that leaves a rule undefined.
- An online order is an `alert:<id>` of kind `web` until the till accepts it. The till code is `client/src/screens/cashier/online.ts` (pure actions, tested) and `OnlineOrders.tsx` (block, accept sheet, pause switch). Accepting makes an `L-00x` order with `web: <alertId>` and a bill mark, so it shows in « À encaisser ».
- Hours are `settings.online` (back-office `Etab.tsx`); the pause is the shared record `online` (rule: caisse or admin).
- On a Mac the disk ignores letter case: never put `Foo.tsx` and `foo.ts` in the same folder.

## Sales typed in afterwards (« Ajouter une vente »)
- For sales the till could not record (no internet). Back office, Ventes & rapports: button « Ajouter une vente » and the card « Ventes ajoutées après coup » (`client/src/screens/manager/LateSales.tsx`). Small rules and server calls: `client/src/lib/lateSales.ts`.
- Server: `server/src/lateSales.ts`, routes `/api/late-sales` (admin only). A late sale is a normal row in `payments`: menu prices (`priced` from `qr.ts`), a ticket number, stock taken out, `paid_at` = the real hour of the sale, and `record.late = { by, at, note }`.
- Cash: it joins the open till only if that till was already open at that hour. Otherwise `shift_id` is null (migration `008_late_sales.sql`), so no till count changes. Only tickets of the open till are pushed live to screens; a ticket with no till must never be pushed, or the till would list it.
- The menu item picker is shared with live orders: `client/src/screens/manager/ItemPicker.tsx`.

## Waiter alerts: sound, banner and phone notifications
- On the tablet screen (`client/src/screens/tablet/Tablet.tsx`): a call, a bill request, a QR order, an unavailable item or a ready dish shows a red banner at the top (`.tab-alarm`). It rings with `ring()` from `client/src/lib/chime.ts` every 10 seconds, at most 6 times, until the waiter taps « Vu ». Other messages stay simple toasts.
- Phone notifications (web push) reach a locked phone. The server part is `server/src/push.ts`. It listens to every saved change (`onApplied`) and compares it with `Applied.prev`, the values before the change, which `changes.ts` fills. `noticesOf()` decides what rings. The rule for who gets it matches `alertForMe` on the tablet: the table's waiter, or every waiter clocked in while the table is free (all waiters if nobody is clocked in).
- Tables (migration `009_push.sql`): `push_subs` holds one row per phone, tied to its session, so locking the tablet stops its notifications. `push_keys` holds the server's key pair, made on first use. The environment variables `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` override it.
- Routes: `/api/push/key`, `/api/push/sub`, `/api/push/unsub`, `/api/push/test`. Only the browsers' own push services are accepted as addresses (`okEndpoint`).
- On by default: a phone never lets a page turn notifications on without asking, and it asks only after a tap. So `askOnTap()` (`notify.ts`, called on the first click in `Tablet.tsx`) asks once each time the app opens, while the phone has not decided yet. Once allowed, `syncPush()` keeps them on at every sign-in.
- Phone side: `client/public/sw.js` shows the notification, and a tap opens `/tablette`. `client/src/lib/notify.ts` asks the phone and subscribes it. `client/src/screens/tablet/PushSetup.tsx` has the card on the floor plan and the « Notifications » card in Profil > Compte, with a test button.
- Notifications need https. An iPhone needs iOS 16.4 or later, and the app must first be added to the home screen. The manifest `client/public/tablette.webmanifest` is added only by the tablet screen, so the customer pages keep none.
- Tests replace the push service with `setSender()` (`server/test/push.test.ts`).

## Phone orders taken in the kitchen (« Commande tél. »)
- A customer phones the kitchen. The cook taps « Commande tél. » on the kitchen or bar screen, picks Livraison or À emporter, then uses the waiter's own forms and menu. The code is `client/src/screens/kitchen/PhoneOrder.tsx`. It reuses `NewDeliverySheet` (`Channels.tsx`), `NewTakeawaySheet` (`Sheets.tsx`) and `OrderScreen` with `phone` set. In that mode the screen hides Séparer and Addition.
- The order belongs to the cook (`w` = the cook's id). Sending uses `sendToTill` (`tablet/actions.ts`). It also puts the bill mark `counter`, so the order waits in « À encaisser » at the till, like an online order. No waiter gets an alert.
- Leaving before anything was sent deletes the order (`dropUnsent`). The server rule (`server/src/rules/order.ts`) lets the kitchen or bar delete only its own order, and only while every line is still a draft.

## Sold out and « pas encore prêt » (kitchen and bar)
- Rules shared by every screen: `client/src/lib/soldout.ts` (tested). A record `soldout:<id>` takes something off sale. An item uses its id. A supplement (a choice in an option group, not a size) uses `opt~<name>` from `optKey()`, so one mark covers every dish that offers it. The server builds the same key in `server/src/qr.ts`.
- A drink at 0 in the store and 0 at the bar goes off sale by itself: `server/src/stockout.ts` writes the same record with `stock: true` after every stock or menu change, and deletes it when stock comes in. Nobody can remove that mark by hand (`soldoutRule`), and the server refuses a waiter's order that sends the drink (`checkStockOut` in `rules/order.ts`). It needs a recipe (« fiche technique ») on the drink: without one, the stock knows nothing of it. Dishes are never stopped by their ingredients. A place below 0 counts as 0, and bottles on their way to the bar count.
- More bottles than are left are refused too: `shortDrink()` in `stockout.ts`, for a waiter's order (`checkStockOut`) and for a customer's (`checkLines` in `qr.ts`). What is left is the store plus the bar, less the drinks ordered on every table that have not left the stock yet (`stock_sold`). The waiter's screen reads `GET /api/stock/left` (`client/src/lib/drinksLeft.ts`) and says so before sending. The till and the manager are not stopped by the server.
- « Pas encore prêt » is the same record with `until`. Past that time `isOut()` says it is on sale again. The kitchen screen (`Kitchen.tsx`) then deletes the expired record.
- Kitchen sheet: `SoldOutSheet` in `client/src/screens/kitchen/Tools.tsx`, with two tabs (Plats complets, Suppléments) and a choice sheet (épuisé, or pas encore prêt for N minutes). Items of a category named « Suppl… » or « Accomp… » go in the Suppléments tab, tied to the choice with the same name.
- Customers: `menuItems()` sends `soldout` (ids, `opt~` included) and `soon` (id → ready time). `checkLines()` refuses an off-sale item or supplement.

## Waiter screen on phones, and « À emporter » per dish
- The waiter screen has no À emporter, Livraison or Réservations buttons any more. Reservations have no screen at all now. The old actions (`saveResa`, `resaToday`) stay in `tablet/actions.ts` only for the data. `NewTakeawaySheet` and `NewDeliverySheet` are still used by the kitchen's « Commande tél. ».
- « À emporter » is a flag on one dish at a table: `Line.take`. The waiter sets it in `OptionsSheet` (at the top) or `LineSheet` (tap a dish on the ticket), with `setLineTake`. It is hidden for orders that are already takeaway or delivery (`o.kind`). Kitchen and bar show it (`TLine.take`, `Kitchen.tsx`), and the printed ticket says « ** À EMPORTER ** ».
- Phones (600 px wide or less): `Plan.tsx` shows two panes, « Salle » and « Mes tables », switched by `.plan-nav` at the bottom. `FloorCanvas` draws tiles instead of the floor drawing when the floor is under 600 px wide. Header buttons with class `ic-btn-sm` keep only their icon under 560 px (their text is in a `.lbl` span).
- No number of guests any more: tapping a free table opens it with `g = 0`. Show guests with `covers()` from `lib/format.ts`, which prints nothing for 0. The quick-note chips (« Sans piment »…) are gone; the free-text note stays.

## Kitchen: one tick per dish
- In « En préparation », tapping a dish saves it as `ready` at once (`tick` in `Kitchen.tsx`). That rings its waiter (tablet banner in `Tablet.tsx`, phone via `push.ts`). A tick is final: the server takes the stock out when a line becomes ready, so undoing would take it twice.
- The kitchen (not the bar) sees the price of one next to each dish, sides included: `TLine.unit`, on the screen and on the printed ticket. The cooks know the portion by its price.
- Ticket texts are small on purpose (15 to 17 px for a dish). On a ticket of 450 px or less, the zone and the waiter go on their own row (`@container` rules in `kitchen.css`). Names wrap; never cut them with an ellipsis.
- Each dish has its own timer (`LineTimer`), from `TLine.sentAt` to `TLine.readyAt` (`lib/tickets.ts`).

## Till and bar on one screen
- One person runs both. The till header has a « Bar | Encaisser » switch (`Cashier.tsx`). Bar is on the left and opens by default; the browser tab remembers the last choice (`av-cash-view` in sessionStorage). « Bar » shows `<Kitchen station="bar" embedded />`, which stays mounted while hidden so new drinks tickets still ring. The till's keypad keys only work in the « Encaisser » view.
- The server lets `caisse` mark items sold out (`soldoutRule` in `rules/basic.ts`) and see the bar's stock (`stationLoc` in `stock.ts`).
- On the bar, the sold-out sheet is one tap: épuisé, tap again to put it back (`SoldOutSheet` in `kitchen/Tools.tsx`). The kitchen keeps « pas encore prêt ».
- Closing the till shows kitchen sales apart from bar sales, on the count sheet, the closed sheet and the printed report: `salesSplit()` and `salesRows()` in `cashier/bills.ts` (tested). Delivery fees and discounts have their own lines, so the lines add up to the cash taken in. The sales reports page still counts delivery fees in the kitchen total.
- The till's three totals sit at the top of the bills list (`.cash-kpis`), not in the header, so the header never overlaps.

## The till manages live orders (« Commandes »)
- The till acts as the manager during service. Its header switch is « Bar | Commandes | Encaisser ». « Commandes » is the back office's own screen, `client/src/screens/manager/Orders.tsx`, with the actions of `manager/actions.ts`. Change one, and both change.
- Shared pure rules: `client/src/lib/orderOps.ts` (tested): requests waiting, `voidOrder` (« Annuler toute la commande »), and `actorOf()`, which says « la caisse » or « le manager » from `Line.till` and `Order.mgrTill`.
- The ring and the badge count: `client/src/screens/cashier/cancelRing.ts`. It rings in every view, then every 2 minutes while a request waits.
- Server (`rules/order.ts`): the access `caisse` is enough, no permission needed. A quantity goes down only if the rest stays on the order as a cancelled line. It goes up only while the line is still `sent`. Prices, fees and new discounts stay closed to the till. A moved table keeps its discount (`carriedDiscount`).
- Cancelling a whole order deletes it and writes an `alert:` record of kind `void`, status `done`. The kitchen, the bar (red band) and the waiter's tablet read it, and `times.ts` counts its dishes as cancelled.
- The till's page loads both `manager.css` and `tablet.css`. The class `ord` belongs to the tablet; the live orders use `ord-live`. Never reuse a class name between the two.
- Browser check of the whole path: `e2e/till-orders.mjs`.

## Receipt: no names, no VAT, random numbers
- The receipt (`receipt()` and `printReceipt()` in `client/src/lib/print.ts`) shows no VAT and no « Facture TVA » any more. It keeps TOTAL, « Espèces reçues » and « Monnaie rendue ». The sub-total shows only with a discount.
- A dish and its sides print on one line, without the size: `lineText()` drops the `variant` (« Grand », « Petit ») from `detail`.
- No staff names on the receipt. It prints « Serveur : 427 », the waiter's `code`. Each staff member has a 3-digit code made by the server (`newStaffCode` in `server/src/codes.ts`, called by `rules/staff.ts` and `createStaff`). The screen never sets it. Migration `010_codes.sql` gave codes to existing staff. The team screen shows it under the username.
- Ticket numbers are random 6-digit numbers (`newTicketNo`, used by `rules/money.ts` and `lateSales.ts`), unique by the index `payments_ticket_no`. `ticket_seq` is no longer used. Never sort tickets by `ticket_no`: sort by `paid_at`.

## Addition printed at the till
- The waiter's « Imprimer à la caisse » (`tablet/Sheets.tsx`) only sets `bill.mode = 'print'`. The open till screen prints it: `useBillAutoPrint` in `client/src/screens/cashier/billPrint.ts` (tested), layout `printAdditions()` in `lib/print.ts` (« ADDITION », no ticket number).
- Printed once per device, keyed by table and `bill.at` (localStorage `av-printed-bills`), so asking again after a change prints again. Bills older than 10 minutes are not printed by themselves. The bill panel also has « Imprimer l'addition ».

## Public website, bookings and event requests
- The website is open at `/` (since 2026-12-16). `/apercu`, its old preview address, still shows it so old links work (`client/src/app/App.tsx`, page list in `server/src/web.ts`). The « Bientôt en ligne » page was removed; it is in git history (commit 3cd55c2).
- The website is `client/src/screens/site/`. `Site.tsx` loads `/api/online/menu` and holds the basket. The sections are in `Sections.tsx`, the menu and basket in `SiteMenu.tsx`, the booking and event forms in `SiteForms.tsx`, small shared pieces in `bits.tsx`. Small rules (days, times, form checks, bar cards) are `siteRules.ts`, tested.
- All fixed texts and the big photos are in `content.ts`. To use the restaurant's own photos, change the `PHOTOS` entries there. Dish photos come from the menu (back office), never from stock photos.
- Only the public site loads Google Fonts and Unsplash photos. Staff screens load nothing from the internet.
- The dish sheet is shared with `/qr`: `client/src/screens/qr/ItemSheet.tsx`. It opens in a portal on `body`, so it takes its look straight from `qr.css`. The basket drawer carries the class `.qr-page` for the delivery form, and `site.css` undoes the page sizing of `.qr-page` there (`.site-drawer.qr-page`).
- The top menu sticks because `.site` uses `overflow-x: clip`. Never change it to `hidden`: that makes `.site` a scroll box and the menu scrolls away.
- Server routes: `server/src/site.ts`. `POST /api/site/booking` and `POST /api/site/event` (no login) save a request as the customer user from `server/src/publicUser.ts` (`CUSTOMER`, checked with `isCustomer()`). Limits: 10 per address per 10 minutes, 30 waiting in total, 3 waiting per phone. `GET /api/site/past` (admin) gives 90 days of history. The pause switch does not stop bookings or events.
- A table booking is a `resa:` record (`server/src/tablet.ts`). A website booking starts with status `request` and `web: true`, and may carry a wished area in `zone`. The Caisse confirms it (`upcoming`, with a table) or refuses it (`refused`).
- An event request is an `event:` record, with its rule and snapshot section in `server/src/events.ts` (9 to 500 guests).
- Caisse: the block under the online orders is `client/src/screens/cashier/BookingRequests.tsx`, with the pure actions in `bookings.ts` (tested). `useBookingRing()` rings for a waiting request and rings again every 10 minutes. The table picker greys out tables booked within 2 hours, but they can still be picked.
- Back office: the « Réservations » page is `client/src/screens/manager/Reservations.tsx` (to handle, coming, past).
- `/api/online/menu` also sends `zones` (tables per area name, from the floor plan) and dish descriptions (`desc`, 140 characters at most, set in `Carte.tsx`).

## Menu photos
- Every dish or drink photo goes through `FitPhoto` (`client/src/ui/ui.tsx`, style `.ph-fit` in `client/src/styles/base.css`). It shows the whole photo and fills the empty sides with a blurred copy of the same photo, so no grey bars. Used by the tablet tiles and options sheet, the back-office Carte, the QR menu and the website menu.
- The screen's own class (`item-ph`, `opt-photo`, `dish-photo`, `qr-ph`, `qr-sheet-ph`) only sets the size and corners. Do not add `background-size` or `object-fit` there.

## Stock: buy alert and transfer alert
- Each article has three thresholds in `min`. `min.mag` is the buy threshold, on the whole stock (magasin + bar + cuisine). `min.bar` and `min.cui` drive the station's transfer request from the magasin (`isLowAt`, `askFor` in `server/src/stock.ts`).
- The rules are in `client/src/lib/stock.ts` (tested): `toBuy` (whole stock under `min.mag`), `toMove` (bar or cuisine under its threshold while the magasin still has some), `buyQty` (enough to reach twice the buy threshold, by whole packs).
- `toBuy` drives the « À acheter » card and filter on the stock page, the red badge in the back-office menu (`stockBadges`), and « Proposer les quantités » on a purchase order (`Supply.tsx`). « À transférer » is a filter only.

## Service times (« Temps de service »)
- The kitchen and bar timers are kept after the table has paid, in the table `line_stats` (one row per line: sent, accepted, ready, served, cancelled). `server/src/times.ts` fills it from every saved order (`changedLines`) and builds the figures (`summarize`, pure and tested). Route: `GET /api/times?from&to&station=cuisine|bar`, for the manager or an account with « Voir ventes et rapports ».
- Nothing exists before migration `011_line_times.sql` went live. The page says since when times are kept.
- Always one station at a time. Never average kitchen and bar together.
- The « en retard » limit is `late` (minutes) on a menu category, set in Carte > Modifier. Default: 20 in the kitchen, 8 at the bar. The default is written twice, in `client/src/lib/times.ts` and `server/src/times.ts`: change both. The timers' colours in `Kitchen.tsx` use the same limit (`levelOf`).
- Left out of the averages: cancelled lines, ticks more than 3 hours after sending (counted as « oubliés »), parts of a split line (`<uid>~x`), and tickets put back to pay (`-R<n>`).
- The page is `client/src/screens/manager/Times.tsx`. Its chart is `MinuteChart` in `charts.tsx`. Not done yet: dishes waiting at the same time, and time per cook.
