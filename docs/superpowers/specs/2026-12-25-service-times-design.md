# Service times (« Temps de service »)

Date: 2026-12-25. Approved by the owner in conversation.

## Why
The kitchen and bar screens time every dish, but the times are lost when the table pays. The owner wants
statistics from these timers, to see where customers wait too long and why.

## Goals
- Keep the four moments of every line: sent, accepted, ready, served (and cancelled).
- A back-office page « Temps de service » with a period and a station (Cuisine or Bar).
- One « en retard » limit per category, set in Carte. The timers' colours on the kitchen and bar screens follow it.

## Non-goals (second step, agreed)
- Dishes waiting at the same time, and time per cook.
- No statistics for services before this goes live: the times were not kept.

## Anti-goal
- One average mixing kitchen and bar. A grilled fish and a beer have nothing in common, so the page shows one station at a time.

## Approaches
- **A. Extend `line_stats` (picked).** The table already keeps ready and served times per line. Add the missing moments and what the line is.
- B. Copy the times into the paid ticket. Loses cancelled lines, and paid lines are rebuilt by the server on purpose.
- C. Read them back from the activity log. The log is free text: fragile.

## Rules
- Times are those of the timers (the screens' clocks), never later than the server's clock.
- Limit: `late` on the category, in minutes. Default 20 (cuisine) and 8 (bar). Orange starts at 60 % (cuisine) or 50 % (bar) of it: 12 and 4, as before.
- « À temps »: ready before the limit. « Un peu en retard »: up to 1.5 times the limit. « Très en retard »: beyond.
- Statistics use today's limits and today's category of the dish, for past days too.
- A line never marked « Prêt », or marked after more than 3 hours, is « oublié »: left out of the averages and counted apart.
- « Resté au comptoir »: more than 6 minutes between ready and served (the red of the « Prêts » column).
- Cancelled lines are left out of the times. They have their own figures, with the time already waited.
- Lines split between two bills (`<uid>~x`) and tickets put back to pay (`-R<n>`) are not counted twice.
- A business day runs from 05:00 to 05:00, as in the reports.

## Page
Period and station; four figures (average time, share on time, wait before acceptance, ready to served);
a chart per hour, per weekday or over time; dishes from slowest to fastest (or most irregular); categories;
waiters; the customer's wait by kind of order, first-to-last gap, cancellations; the biggest delays.
