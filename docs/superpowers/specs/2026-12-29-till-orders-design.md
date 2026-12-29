# The till manages live orders (« Commandes » at the till)

Approved on 2026-12-29.

## Why
The till acts as the manager during service. Today only the back office sees the waiters' cancellation requests, so a table waits for the manager. The till must decide by itself, and also cancel and change orders.

## What the till gets
- A third view in the header switch: « Bar | Commandes | Encaisser ». The badge on « Commandes » counts the requests waiting.
- The view lists every open order (Toutes, À valider, Addition), with the detail of the chosen one. It is the back office's own screen, reused.
- Accept or refuse a request, change a quantity, remove or add a dish, change the waiter or the table.
- New: « Annuler toute la commande ». It asks for a reason and a confirmation, cancels every line, then frees the table. The back office gets it too, since the screen is shared.
- A new request rings and shows a message in every view of the till, « Bar » included.
- Kitchen, bar and the waiter's tablet update at once. Messages say « la caisse » when the till did it, « le manager » when the manager did.

## Rules
- Every account with the « Caisse » access has this right. No new permission. The manager keeps theirs.
- A dish already served can be cancelled by the till alone, with a reason.
- Every action goes in the journal with the person's name. A removal also keeps its reason.
- Discounts and cancelling a ticket already paid still need the manager's password.
- The server enforces this. The till still cannot change prices, the delivery fee or a discount, nor bring back a cancelled line.

## Approaches considered
- **Reuse the back office's order screen in a new till view (chosen).** Same behaviour in both places, little new code.
- Put the requests as a block in « Encaisser », like online orders. Quick for requests, but there is no room to edit an order, and tables with no bill would still be missing.
- Give the till the « admin » access. No code, but it opens the menu, the team and the reports.

## Not included
Changing a paid ticket, new permissions, requests on the manager's phone.
