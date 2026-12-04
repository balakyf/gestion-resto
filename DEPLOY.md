# Deploying Au Village

One VPS runs everything: the database (PostgreSQL 16), the app (API + all screens) and Caddy, which gets the HTTPS certificate. Staff devices only need a browser and the restaurant's internet connection.

The screens need the internet to reach the server. If the connection drops for a moment, a red banner appears and what staff typed is kept on the device and sent when the connection is back. A long outage stops the service, so a 4G backup router is worth having.

## 1. What you need

- A VPS with Ubuntu 24.04 (or any Linux with Docker), 1 vCPU and 2 GB RAM are enough, with ports 80 and 443 open.
- A domain name, for example `caisse.auvillage.tg`, with a DNS **A record** pointing to the VPS's IP address. Wait until `ping caisse.auvillage.tg` answers with that IP before starting, or the certificate can't be issued.
- Docker on the VPS: `curl -fsSL https://get.docker.com | sh`

## 2. Install

```sh
git clone https://github.com/balakyf/gestion-resto.git
cd gestion-resto/deploy
cp .env.example .env
nano .env            # DOMAIN=your domain, DB_PASSWORD=$(openssl rand -hex 16)
docker compose up -d --build
docker compose ps    # app, db and caddy should be "running" (app "healthy" after ~20 s)
```

Open `https://YOUR-DOMAIN/api/health`: it should show `{"ok":true}`.

## 3. Create the first manager account

```sh
docker compose exec app node dist/src/cli/create-manager.js jack.m 'a-strong-password' Jack Mensah
```

The username goes first, then a password of 8 characters or more, then the first and last name. This account can open every screen. Create the other accounts from the back-office.

## 4. Enter the restaurant's data (back-office)

Open `https://YOUR-DOMAIN/manager` and sign in with the manager account, then fill in, in this order:

1. **Établissement**: name, address, phone, NIF, RCCM and the footer line. They are printed on every ticket and VAT invoice.
2. **Salle**: create the zones (Esplanade, Terrasse, Paillote…), then their tables with the number of seats.
3. **Carte & prix**: categories first (each one is sent to the kitchen or the bar), then dishes and drinks with their options. A group marked "Fixe le prix" sets the price per choice (Petit / Grand…).
4. **Équipe & comptes**: one account per person. Pick the role, and the screens and rights it needs. The temporary password is shown once: give it to the person, who can change it on the tablet (Mon profil › Compte). "Suspendre le compte" signs the person out of every device at once.
5. **Stock** (can wait until after opening): create each article you buy and store (Pils 65 cl in crates of 12, whisky served by the 4 cl glass, chickens, rice…) with what is at the store, the bar and the kitchen today, and a minimum for the low-stock alert. Then in **Carte & prix**, open each dish or drink and fill its **Fiche technique**: from then on, what the bar or the kitchen marks « Prêt » (or, at the latest, what the cashier is paid for) leaves their stock by itself. Receptions, losses, transfers from the store and the nightly count are recorded in Stock, each one as a dated, signed movement.

## 5. Set up each device

| Device | Address | Signs in with |
| --- | --- | --- |
| Waiter tablets | `https://YOUR-DOMAIN/tablette` | each waiter's account. "Verrouiller" hands the tablet to the next waiter. |
| Kitchen screen | `https://YOUR-DOMAIN/cuisine` | a kitchen account |
| Bar screen | `https://YOUR-DOMAIN/bar` | a bar account |
| Cashier | `https://YOUR-DOMAIN/caisse` | the cashier's account |
| Manager | `https://YOUR-DOMAIN/manager` | a manager account |
| Storekeeper | `https://YOUR-DOMAIN/stock` | an account with the « Stock » screen (role Magasinier); managers reach it too |

- Tablets (Android): open the address in Chrome, then menu › "Add to home screen". It opens full screen from the icon.
- Kitchen and bar TVs or PCs: open the address in Chrome and press F11 for full screen. The screen scales to fill any size.
- Sessions last 90 days on a device, so each screen is signed in once.

### Cashier printing (80 mm thermal printer)

1. Install the printer's driver on the cashier PC and make it the **default printer**, with 80 mm paper and no margins.
2. Start Chrome with silent printing so tickets print without a dialog. On Windows, make a desktop shortcut with this target:

   ```
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk --kiosk-printing https://YOUR-DOMAIN/caisse
   ```

   Close every other Chrome window before using the shortcut, or the options are ignored. Without `--kiosk-printing` the print dialog appears: pick the thermal printer, set margins to "None" and print.
3. The ticket prints by itself after each payment, "Réimprimer" prints a copy, and closing the till prints the Z report.

### Backup kitchen and bar tickets

If a kitchen or bar screen fails during service, its tickets can come out on paper:

- on the kitchen or bar screen itself (if a ticket printer is plugged in): « Bons papier » → turn on « Imprimer chaque nouveau bon », or print one ticket with the printer button on its card;
- at the cashier: « Bons de secours » → pick Cuisine or Bar → turn it on. Each new ticket for that station then prints at the cashier's printer.

The same `--kiosk-printing` shortcut makes them print without a dialog.

### QR codes on the tables (menu QR)

In the back-office, page **Salle** → **QR codes**: print one code per table (« Tout imprimer » or one at a time) and put each on its table. Customers scan it to read the menu, order, call a waiter or ask for the bill; a waiter confirms each order on the tablet before it goes to the kitchen and the bar. Each code only works for its own table. A table that is deleted and created again keeps the same code.

Each service: the cashier opens the till with the float ("Ouvrir la caisse"), and at the end counts the drawer note by note in "Clôturer la caisse". The gap is shown to the manager on the dashboard.

## 6. Backups

`deploy/backup.sh` saves the database to `deploy/backups/` and keeps 14 days. Run it every night at 4 AM:

```sh
mkdir -p /root/gestion-resto/deploy/backups   # the log below is written there from the first night
crontab -e
# add this line (adapt the path):
0 4 * * * /root/gestion-resto/deploy/backup.sh >> /root/gestion-resto/deploy/backups/backup.log 2>&1
```

Copy the backups off the VPS from time to time (for example `scp` to a laptop), since a backup on the same server doesn't help if the server is lost.

To restore a backup (this replaces the current data):

```sh
cd gestion-resto/deploy
docker compose stop app
gunzip -c backups/auvillage-20261206-0400.sql.gz | docker compose exec -T db psql -U auvillage auvillage
docker compose start app
```

## 7. Updating

Outside service hours:

```sh
cd gestion-resto
git pull
cd deploy && docker compose up -d --build
```

The app is down for about a minute. Database changes are applied automatically on start. Screens reconnect by themselves.

## 8. When something goes wrong

- `docker compose logs -f app` shows the app's log, `docker compose logs caddy` the certificate log.
- "Le serveur ne répond pas" on a screen: check the restaurant's internet first, then `docker compose ps` on the VPS.
- A forgotten password: the manager opens the person in Équipe & comptes and clicks "Nouveau mot de passe".
- "Trop d’essais. Réessayez dans quelques minutes.": 5 wrong passwords for one account lock it for 10 minutes (30 wrong tries from one address lock that address). Wait, or run `docker compose restart app` to clear it at once.
- A cancelled ticket: its bill comes back in "À encaisser" as the table name followed by `-R` and the ticket number (for example `E2-R2`), to be paid again.
- A forgotten manager password: create another manager account with the command in step 3.

## For developers

- `server/`: Node 22, Fastify, PostgreSQL. `npm test` runs the API tests against a local database (`DATABASE_URL`, default `postgres://postgres@127.0.0.1:5433/av_test`).
- `client/`: the screens, in React and TypeScript (Vite). `npm run build` writes `client/dist`, which the app serves at `/tablette`, `/cuisine`, `/bar`, `/caisse`, `/manager` and `/stock`; the Docker image builds it for you. Fonts and icons are bundled, so no device loads anything from the internet. To work on the screens: start the server on port 3000, then `cd client && npm ci && npm run dev`, which proxies `/api` to it. `npm test` runs the client's unit tests.
- `e2e/`: browser tests of a whole service (`node e2e/service.mjs`) and of edits queued on a slow connection (`node e2e/sync.mjs`); they build `client/dist` if it's missing (`E2E_BUILD=1` rebuilds it), and `E2E_BUILT=1` tests the compiled server.
- `npm run seed-demo` fills a **test** database with the prototype's menu, floor and staff (password `demo1234`). Never run it on the real server.
