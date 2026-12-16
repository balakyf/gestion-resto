# Stock: buy alert on the whole stock

Date: 2026-12-16. Approved by the owner in conversation.

## Why
Today an article is « sous le seuil » as soon as one place (Magasin, Bar, Cuisine) is under its own minimum.
Moving 50 bottles from the magasin to the bar empties the magasin, so the back office says « à réapprovisionner »,
although 50 bottles are still in the house. Nobody needs to buy yet. The buy alert must look at the whole stock.

## Goals
- « Il faut acheter » = total stock (magasin + bar + cuisine) under one buy threshold set by the manager.
- Bar and kitchen thresholds keep their job: they drive the station's transfer request from the magasin. Unchanged.

## Non-goals
- No change to the transfer request on the bar or kitchen screens, nor to the stock line under each ticket.
- No new database column, no migration: the buy threshold reuses `min.mag`.

## Approaches
- **A. One buy threshold set by the manager (picked).** The « Magasin » threshold becomes « Seuil d'achat · tout le stock ». Clear, and the manager keeps control.
- B. Buy alert when total < sum of the three thresholds. No new setting, but hard to tell why the alert fired.

## Design
- Rules in `client/src/lib/stock.ts`:
  - `toBuy(a)`: `min.mag > 0` and `totalQty(a) < min.mag`.
  - `toMove(a)`: bar or cuisine under its own threshold and the magasin still has some (`qty.mag > 0`).
  - `isLow(a, l)` stays for bar and cuisine. For the magasin column of the table, a cell is red only when `toBuy(a)`.
  - `lowAnywhere` goes away; its users switch to `toBuy` / `toMove`.
- Article form (`Stock.tsx`): the thresholds field shows « Seuil d'achat · tout le stock » for what was Magasin, then Bar and Cuisine (« demande de transfert en dessous »).
- Stock page KPI card « Sous le seuil » becomes « À acheter » (count of `toBuy`). Filter chips: « À acheter · n » and « À transférer · n ».
- Back-office menu badge (`stockBadges`, shown in `Manager.tsx`): counts only `toBuy`.
- Purchase order « Proposer les quantités » (`Supply.tsx`): uses `toBuy`, quantity = enough to reach twice the buy threshold on the total, in whole packs. Note text: « sous le seuil d'achat ».
- Server: nothing to change. `min.mag` keeps its name and storage; `isLowAt` / `askFor` are only used for bar and cuisine.

## Left to the builder
- Exact wording of small help texts.
- Tests for `toBuy` / `toMove` in a client test next to `lib/stock.ts`, run on the server per the project's habit.

## Note for the owner
Magasin thresholds already typed in will now count the whole stock. Some may need raising.
