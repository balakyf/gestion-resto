# Stock buy alert on the whole stock: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** « Il faut acheter » compares the whole stock (magasin + bar + cuisine) to one buy threshold; bar and kitchen thresholds keep driving transfers.

**Architecture:** Client only. Two pure rules in `client/src/lib/stock.ts` (`toBuy`, `toMove`) replace `lowAnywhere`. The stock page, the back-office badge and the purchase-order suggestion switch to them. The buy threshold reuses the stored `min.mag`; no server or database change.

**Tech Stack:** React + TypeScript, vitest (client tests next to the code).

**Spec:** `docs/superpowers/specs/2026-12-16-stock-buy-alert-design.md`

## Global Constraints
- Nothing runs on the Mac: edit and git only. Tests and the build run on the server (atbef-vps), see project memory.
- No server change, no migration. `min.mag` keeps its name; only its meaning (buy threshold on the total) and its label change.
- Bar and kitchen screens (transfer request, stock line under tickets) are untouched.
- Copy: field label « Seuil d'achat · tout le stock »; KPI card « À acheter »; chips « À acheter · n » and « À transférer · n ».

## Review Focus
- Buy threshold 0 (not set): never « à acheter », whatever the stock. Test in Task 1.
- Negative quantity somewhere (sales before a count): the total still counts it, so 30 at the bar and −5 at the magasin is 25. Test in Task 1.
- Bar under its threshold with the magasin empty: not « à transférer » (nothing to send); it shows as « à acheter » only if the total is under the buy threshold. Test in Task 1.
- Archived articles: never counted in either list (the callers already filter `a.active`; keep that).
- Purchase order with a bottle-only article (no crate): the suggestion is in bottles, at least 1. Covered by `buyQty` test in Task 1.

---

### Task 1: Rules `toBuy`, `toMove`, `buyQty`

**Files:**
- Modify: `client/src/lib/stock.ts` (next to `isLow`, line ~91)
- Test: `client/src/lib/stock.test.ts`

**Interfaces:**
- Produces:
  - `toBuy(a: Article): boolean` — `min.mag > 0` and `totalQty(a) < min.mag`.
  - `toMove(a: Article): boolean` — `(qty.mag || 0) > 0` and (`isLow(a, 'bar')` or `isLow(a, 'cui')`).
  - `buyQty(a: Article): number` — stock units to order to reach twice the buy threshold on the total, rounded up to whole packs (`buy.n` when `buy.n > 1`, else 1), at least one pack. Returns 0 when not `toBuy`.
  - Remove `lowAnywhere`. Keep `isLow`.

- [ ] **Step 1: Write the failing test** `describe('buy alert')` in `stock.test.ts`, with an article helper `art(qty, min, buy?)`:
  - `toBuy` false for `qty {mag:0, bar:50, cui:0}`, `min {mag:24, bar:12, cui:0}` (the owner's example).
  - `toBuy` true for `qty {mag:0, bar:20, cui:0}`, same min.
  - `toBuy` false when `min.mag` is 0 and every qty is 0.
  - `toBuy` true for `qty {mag:-5, bar:30, cui:0}`, `min.mag` 26 (total 25).
  - `toMove` true for `qty {mag:24, bar:5}`, `min.bar` 12; false for `qty {mag:0, bar:5}`, `min.bar` 12.
  - `buyQty` with crates of 12, `min.mag` 24, total 20 → 36 (28 needed, rounded up to 3 crates); without crates → 28; when not `toBuy` → 0.
- [ ] **Step 2: Implement** the three functions in `client/src/lib/stock.ts` and remove `lowAnywhere`.
- [ ] **Step 3: Commit** `git add -- client/src/lib/stock.ts client/src/lib/stock.test.ts && git commit -m "Stock: buy alert on the whole stock, transfer alert per station (rules)"`

### Task 2: Stock page, badge, article form

**Files:**
- Modify: `client/src/screens/stock/Stock.tsx`

**Interfaces:**
- Consumes: `toBuy`, `toMove` from Task 1.

- [ ] **Step 1:** `stockBadges` (line ~29): `low` counts `a.active && toBuy(a)`. `Manager.tsx` keeps reading `sb.low`; change its `title` to « Articles à acheter ».
- [ ] **Step 2:** KPI card (line ~102): `nLow` = count of `toBuy`; label « À acheter »; small text « article(s) à acheter · voir la liste » / « rien à acheter ». Clicking selects the `low` filter.
- [ ] **Step 3:** Filter chips: `cat === 'low'` filters `toBuy`; add `cat === 'move'` filtering `toMove`, chip « À transférer · n », shown only when n > 0.
- [ ] **Step 4:** Table cell colour (line ~129): magasin cell red when `toBuy(a)`; bar and cuisine cells keep `isLow(a, l)`.
- [ ] **Step 5:** Article form thresholds (line ~496): field label « Seuils minimum (unit) »; the Magasin input's small title reads « Achat · tout le stock », Bar and Cuisine keep their names; add `hint` « Achat : alerte quand tout le stock passe en dessous. Bar et cuisine : demande de transfert en dessous. »
- [ ] **Step 6: Commit** `git add -- client/src/screens/stock/Stock.tsx client/src/screens/manager/Manager.tsx && git commit -m "Stock page: « À acheter » on the whole stock, « À transférer » filter"`

### Task 3: Purchase order suggestion

**Files:**
- Modify: `client/src/screens/stock/Supply.tsx` (lines ~104–123)

**Interfaces:**
- Consumes: `toBuy`, `buyQty` from Task 1.

- [ ] **Step 1:** `low = theirs.filter(toBuy)`; `suggest` adds each with `buyQty(a) / perPack(a)` packs.
- [ ] **Step 2:** Note text: « n article(s) de ce fournisseur sous le seuil d'achat. »
- [ ] **Step 3: Commit** `git add -- client/src/screens/stock/Supply.tsx && git commit -m "Purchase order: suggest from the whole stock"`

### Task 4: Check on the server, notes

- [ ] **Step 1:** Push, then on atbef-vps run the client tests (`vitest run` in `client`) and the Docker build. Expected: all pass, build succeeds.
- [ ] **Step 2:** Add a short « Stock: buy alert and transfer alert » section to `AGENTS.md` (rules in `lib/stock.ts`, `min.mag` = buy threshold on the total). Commit by path.
