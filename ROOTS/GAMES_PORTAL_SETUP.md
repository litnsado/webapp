# ROOTS Games Portal

The Games Arena is a static module inside the existing ROOTS PWA. It reuses the configured Supabase project, Supabase Auth, the existing ROOTS profile table, and the existing admin role convention. It does not require a second database, server, bucket, or service-role key.

## What is included

- Games Hub with The Last Attendance, The Hot Seat, Blind Artist, and 60-Second Challenge.
- Existing ROOTS anonymous session for event guests. ROOTS members can join through their approved profile; guests scan the Game Master QR and enter a display name.
- Separate Game Master sign-in storage so it does not replace the ROOTS participant session.
- Game Master start/end controls, live participants, anonymous question moderation, projector view, and score controls. The existing treasure hunt remains in its own interface and is linked from the hub and control center.
- Projector URL: `games/?display=1`. Game Master URL: `games/?master=1`. Guest QR target: `games/?join=guest`.

## Supabase setup

1. Anonymous sign-ins and new signups are enabled in the connected ROOTS project. Before deploying, confirm the published GitHub Pages URL is allowed in Supabase Auth URL configuration; that URL allowlist was not available through the connected project settings.
2. For a new setup, apply `supabase/games_portal.sql` after its base profile schema is installed. The already-connected ROOTS project has had that migration applied; its follow-up `supabase/games_portal_realtime.sql` also enables scoped Realtime reads and keeps question submitter IDs in a private rate-limit table. Both migrations are additive and leave existing `game_*` treasure-hunt tables untouched.
3. The portal checks the existing `public.admins` table through ROOTS’ `public.is_admin()` function. Keep Game Master membership managed through the same trusted admin process as the ROOTS application; never grant it from browser-editable user metadata.
4. For a ROOTS member, the portal resolves the display name from their approved `profiles` row. QR guests can choose their reunion display name.
5. No Storage bucket change is needed. Blind Artist drawings are size-limited and stored as event submissions in Postgres. For a bigger or recurring art library, move these images to a private Storage bucket in a separately reviewed migration.

The migrations enable RLS throughout. Browser users get no direct write access: submissions and controls go through scoped RPC functions. Read grants are limited by RLS: participants can read sessions, scores, and the projector's current display state; the Game Master can read participant names, moderated questions, drawings, and challenge submissions. Question author IDs are stored separately in a table with no browser grants and are never included in the state response.

The existing treasure hunt setup is independent: follow `GAME_BUILD_PLAN.md`, including its separate schema and seed steps. Existing placeholder clues/codes still need the original event copy before that game can run.

## GitHub Pages deployment

Deploy the contents of the `ROOTS/` site directory at the intended Pages site path. ROOTS page assets and navigation now use relative paths, and the service worker builds cache URLs from its registered scope. After publishing, verify the hub loads at `.../games/`, the guest QR resolves to `.../games/?join=guest`, and the projector URL resolves on that same Pages base path.

## Event-day checks

- Join once as a ROOTS member and once with the guest QR; verify the display names and the Game Master participant list.
- Sign in at `games/?master=1` with a Game Master account and check unauthorized accounts are rejected.
- Start The Hot Seat, send a question from another device, verify it appears anonymously in moderation, approve it, then display it on a projector device.
- Start Blind Artist, draw and submit from a phone, and confirm the drawing appears only in the Game Master view.
- Start the 60-Second Challenge, submit from a participant device, award points, and verify the projector scoreboard updates.
- Confirm The Last Attendance opens the existing treasure hunt participant and admin interfaces.
- Test on the published GitHub Pages URL, since the local route does not verify the deployed base path or Supabase Auth allowlist.
