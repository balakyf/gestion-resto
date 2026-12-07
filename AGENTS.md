# Au Village: notes for agents

## Accounts, passwords and sign-in
- Server rules: `server/src/auth.ts` (scrypt hashing, `MIN_PASSWORD` = 8, login, sessions, cookie `av_session`).
- Staff accounts are saved through the generic changeset route. The rule is `server/src/rules/staff.ts`: admin only, 8 characters minimum, a new `pw` ends that person's sessions. `pin` is the clock-in PIN.
- Back-office team screen: `client/src/screens/manager/Staff.tsx` (create, edit, suspend, « Nouveaux codes », « Changer le mot de passe »). Journal lines come from the `{ kind: 'staff', text }` returned by `store.update`. Never put a password in that text.
- Sign-in gate for every screen: `client/src/app/Boot.tsx`. The tablet has its own form: `client/src/screens/tablet/Login.tsx`. Both call `login()` in `client/src/lib/store.ts`, which checks that the browser kept the session.
- In production the cookie is https-only (`COOKIE_SECURE=1` in `deploy/Dockerfile`). A page opened with `http://` cannot keep a session. The server sends HSTS for that reason (`server/src/app.ts`).

## Tests
- Server tests live in `server/test/*.test.ts` (helpers in `server/test/helpers.ts`, real Postgres).
- Client tests live next to the code: `client/src/**/*.test.ts` (node environment, `fetch` and `location` are faked by hand).
