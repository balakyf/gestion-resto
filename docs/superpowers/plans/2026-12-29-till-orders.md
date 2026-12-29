# Till Orders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The till decides on cancellation requests, cancels and changes waiters' live orders, without the manager.

**Architecture:** The back office's `Orders` screen is mounted in a third till view. The server's order rule gains narrow rights for the `caisse` access. A whole order cancelled leaves an `alert:` record of kind `void`, which tells the kitchen, the bar and the waiter's tablet, and lets the service times count its lines as cancelled.

**Tech Stack:** Fastify and Postgres (server), React (client), vitest.

**Spec:** docs/superpowers/specs/2026-12-29-till-orders-design.md

## Global Constraints
- Nothing runs on the Mac. Tests run on atbef-vps in `~/auvillage-test`, with a throwaway Postgres. Production is not touched.
- Screen texts in French. « la caisse » when the till acted, « le manager » when the manager did.
- The till never changes a price, a fee or a discount, and never brings back a cancelled line.

## Review Focus
- A waiter adds a dish while the till confirms « Annuler toute la commande »: the order is kept and the till is told (Task 2).
- The till lowers a quantity without leaving a cancelled line: refused, so nothing disappears silently (Task 1).
- The till moves a table that has a discount: accepted with no password, but no new discount can slip in (Task 1).
- A till that opens with requests already waiting: badge, no ring for old ones at load (Task 2).
- An order whose lines are all cancelled already: the same button frees the table (Task 2).

### Task 1: Server rights and service times
**Files:** Modify `server/src/rules/order.ts`, `server/src/times.ts`. Test `server/test/till-orders.test.ts`.
**Interfaces:** Produces the accepted shapes used by Task 2: lowering `qty` needs new `cancelled` lines of the same item for the difference; raising `qty` only on a `sent` line; `alert:<id>` `{ kind: 'void', table, status: 'done' }` in the same changeset as the deleted order.
- [ ] Write the failing tests: decide a request, cancel a served line, lower and raise a quantity, add a dish, wrong price 400, price/fee/revival 403, reassign, move with a discount, void counted in `line_stats`
- [ ] Run on the server: `npx vitest run test/till-orders.test.ts`, expect failures (403)
- [ ] Implement in `checkLines`, `computeMoves`, `checkOrder`, `changedLines`
- [ ] Run the whole server suite, expect it to pass. Commit

### Task 2: Shared order actions
**Files:** Create `client/src/lib/orderOps.ts` and `orderOps.test.ts`. Modify `client/src/lib/types.ts`, `client/src/lib/tickets.ts`, `client/src/screens/manager/actions.ts`, `Dashboard.tsx`, `Manager.tsx`.
**Interfaces:** Produces `approvalsOf(st)`, `approvalId(a)`, `freshApprovals(seen: Set<string> | null, list)`, `actorOf(x?: { till?: boolean }): 'la caisse' | 'le manager'`, `voidOrder(tid, uids: string[], reason, me, till, now): (d: State) => EventInput | void`, `decisions(before: Order, after: Order): string[]`, `Order.mgrTill`, `Line.till`, alert kind `void`.
- [ ] Write the failing tests, implement, run `npx vitest run`, commit

### Task 3: Screens
**Files:** Modify `Orders.tsx` (button, reason, confirmation), `Cashier.tsx` and `cashier.css` (third view, badge, ring), `Kitchen.tsx` and `kitchen.css` (« Commande annulée » banner, wording), `Tablet.tsx`, `tablet/Sheets.tsx` (messages, wording), `AGENTS.md`.
- [ ] Implement, then run the client type check, tests and build on the server
- [ ] Look at the till, kitchen and tablet on a test copy of the app. Commit
