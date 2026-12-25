# Service times Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep every dish's timer and show the statistics on a back-office page « Temps de service ».

**Architecture:** `line_stats` gains the missing moments, filled by the listener on saved orders (moved from `team.ts` to `times.ts`). `GET /api/times` reads one station over a range; a pure function builds the figures. The client page draws them. Limits are `late` on a category.

**Tech Stack:** Fastify + Postgres, React + TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-service-times-design.md`

## Global Constraints
- Nothing runs on the Mac: edit and git only. Tests and builds run on the server, in throwaway containers.
- Defaults 20 and 8 minutes; orange at 60 % and 50 %; « très en retard » from 1.5 times the limit; forgotten after 180 minutes; counter 6 minutes.
- Texts in French, kitchen and bar never averaged together.

## Review Focus
- A ticket cancelled and paid again must not reset the times of its dishes (Task 1).
- A line split between two bills counts once (Task 1).
- A cook's phone order must not add the cook to « Performance » (Task 1).
- A dish removed from the menu still shows, under its name, with the station's default limit (Task 1).
- A screen with a wrong clock (ready before sent) must not give negative times (Task 1).

### Task 1: Keep the times, and the figures
**Files:** Create `server/migrations/011_line_times.sql`, `server/src/times.ts`, `server/test/times.test.ts`. Modify `server/src/team.ts` (listener out, `perf` keeps served or cancelled lines only), `server/src/app.ts`.
**Produces:** `summarize(rows: TimeRow[], carte, station: Station, now: number)`; `GET /api/times?from&to&station=cuisine|bar` → the `Times` shape of Task 2.
- [ ] Tests: the review-focus cases, averages, on-time shares, hours, 403 without the reports right
- [ ] Implement, commit

### Task 2: Limits per category
**Files:** Create `client/src/lib/times.ts`, `client/src/lib/times.test.ts`. Modify `client/src/lib/types.ts` (`Category.late?: number`), `client/src/screens/manager/Carte.tsx`, `client/src/screens/kitchen/Kitchen.tsx`.
**Produces:** `limitOf(cat, dest): number`; `levelOf(mins, late, dest): 'ok' | 'warn' | 'bad'`; `fmtMin(m: number | null): string`; `evolution(days)`; `fetchTimes(from, to, station)`.
- [ ] Tests for the default limits, a category's own limit, the formatting and the grouping by week and month
- [ ] Implement: a ticket's timer takes the worst level of its waiting dishes; commit

### Task 3: The page
**Files:** Create `client/src/screens/manager/Times.tsx`, `times.css`. Modify `charts.tsx` (`MinuteChart`), `Manager.tsx`, `AGENTS.md`.
- [ ] Implement, run every test and both builds on the server, look at the page, commit
