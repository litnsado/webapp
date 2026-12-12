# ROOTS Games Portal

The Games Arena is a static module inside the existing ROOTS PWA. It reuses the configured Supabase project, Supabase Auth, the existing ROOTS profile table, and the existing admin role convention. It does not require a second database, server, bucket, or service-role key.

## What is included

- Games Hub with The Last Attendance, The Hot Seat, Blind Artist, and 60-Second Challenge.
- Tamil Music Quiz with participant song-title answers, optional four-movie clues, final answer review, and Game Master audio-round management.
- Existing ROOTS anonymous session for event guests. ROOTS members can join through their approved profile; guests scan the Game Master QR and enter a display name.
- Separate Game Master sign-in storage so it does not replace the ROOTS participant session.
- Game Master dual-screen workspace (control room and the exact participant view side by side), lobby initiation, manual participant selection/deselection, confirmation, start, pause/resume, end, results, and ROOTS leaderboard publishing. The compact two-column workspace is retained on mobile so the desktop control layout can be used on a phone. The existing treasure hunt remains in its own interface and is linked from the hub and control center.
- Projector URL: `games/?display=1`. Game Master URL: `games/?master=1`. Guest QR target: `games/?join=guest`.

## Supabase setup

1. Anonymous sign-ins and new signups are enabled in the connected ROOTS project. Before deploying, confirm the published GitHub Pages URL is allowed in Supabase Auth URL configuration; that URL allowlist was not available through the connected project settings.
2. For a new setup, apply `supabase/games_portal.sql` after its base profile schema is installed, then apply `supabase/games_portal_workflow_v2.sql`. The already-connected ROOTS project has had that migration applied; its follow-up `supabase/games_portal_realtime.sql` also enables scoped Realtime reads and keeps question submitter IDs in a private rate-limit table. Both migrations are additive and leave existing `game_*` treasure-hunt tables untouched.
3. The portal checks the existing `public.admins` table through ROOTS’ `public.is_admin()` function. Keep Game Master membership managed through the same trusted admin process as the ROOTS application; never grant it from browser-editable user metadata.
4. For a ROOTS member, the portal resolves the display name from their approved `profiles` row. QR guests can choose their reunion display name.
5. No Storage bucket change is needed. Blind Artist drawings are size-limited and stored as event submissions in Postgres. For a bigger or recurring art library, move these images to a private Storage bucket in a separately reviewed migration.

The migrations enable RLS throughout. Browser users get no direct write access: submissions and controls go through scoped RPC functions. Read grants are limited by RLS: participants can read sessions, scores, and the projector's current display state; the Game Master can read participant names, moderated questions, drawings, and challenge submissions. Question author IDs are stored separately in a table with no browser grants and are never included in the state response.

For the Tamil Music Quiz, apply `supabase/tamil_music_quiz.sql` once. Its private `roots-music-quiz` bucket and tables are additive. Only joined participants can fetch audio for published rounds; only ROOTS admins can upload or manage audio and answer keys. The participant RPC never returns song answers until all published rounds have been answered and the final review is requested. The Game Master tools are at `games/music-quiz/?master=1`; rounds and audio can be added without another site deployment.

The existing treasure hunt setup is independent: follow `GAME_BUILD_PLAN.md`, including its separate schema and seed steps. Existing placeholder clues/codes still need the original event copy before that game can run.

## GitHub Pages deployment

Deploy the contents of the `ROOTS/` site directory at the intended Pages site path. ROOTS page assets and navigation now use relative paths, and the service worker builds cache URLs from its registered scope. After publishing, verify the hub loads at `.../games/`, the guest QR resolves to `.../games/?join=guest`, and the projector URL resolves on that same Pages base path.

## Event-day checks

- Join once as a ROOTS member and once with the guest QR; verify the display names and the Game Master participant list.
- Sign in at `games/?master=1` with a Game Master account and check unauthorized accounts are rejected.
- Initiate a round lobby, join from multiple devices, select/deselect participants in the Game Master list, confirm the roster, start, pause/resume, end, and publish results to the ROOTS leaderboard. Verify an unselected participant cannot submit.\n- Start The Hot Seat, send a question from another device, verify it appears anonymously in moderation, approve it, then display it on a projector device.
- Start Blind Artist, draw and submit from a phone, and confirm the drawing appears only in the Game Master view.
- Start the 60-Second Challenge, submit from a participant device, award points, and verify the projector scoreboard updates.
- Confirm The Last Attendance opens the existing treasure hunt participant and admin interfaces.
- Test on the published GitHub Pages URL, since the local route does not verify the deployed base path or Supabase Auth allowlist.


## The Last Attendance — individual participant update

Apply `supabase/last_attendance_participants.sql` after the existing treasure-hunt schema and seed are installed. It is additive and preserves legacy team rosters for individual re-verification; it does not auto-enrol old anonymous accounts as verified participants. It does not replace the Games Arena tables.

- Each treasure-hunt participant signs in with their own verified mobile number using Supabase SMS OTP. The game has its own auth storage key and does not replace ROOTS' existing anonymous session.
- Each person chooses an existing team or creates a new one. Team capacity defaults to 6 and is configurable by a Game Admin (2–12).
- All verified members of a team see the same clues, route progress, and Sudoku completion. Membership changes are locked when the team has completed a station or its scheduled start time has arrived.
- Admins can assign any of the seven stations and stagger start times in 2-minute increments from 0 to 20 minutes. Multiple teams may share a start station because their actual start times can be staggered.
- The Supabase Auth project must have Phone sign-in and an SMS provider configured. Use the Supabase Auth dashboard to configure the provider; never put provider secrets in this repository.
- Also apply `supabase/last_attendance_aux_stations.sql`, `supabase/last_attendance_phone_security.sql`, and `supabase/last_attendance_schedule_horizon.sql` after the participant migration. The connected event project has these migrations applied.
- Phone OTP UI: accepts a 10-digit Indian mobile number (automatically adds +91) or an international E.164 number, preserves the pending phone through a page refresh, supports resend/change number, and stores the verified participant session separately from ROOTS and Game Master sessions.
- Configure Phone sign-in and the SMS provider in Supabase Auth before testing. The live code cannot send OTP until that dashboard configuration is complete.


## Democracy Chess — ஜனநாயக சதுரங்கம்

The fifth Games Arena module lives at \`games/democracy-chess/\`. It uses the existing ROOTS Supabase project and \`portal_participants\` identities. Participants must first join the Games Arena using a ROOTS member account or the guest QR, then open Democracy Chess and choose White or Black while the match is waiting.

- Participant board: \`games/democracy-chess/\`
- Game Master console: \`games/democracy-chess/?master=1\`
- The Game Master creates a match, participants choose teams, and the Game Master can auto-balance teams before starting.
- Each team votes by selecting a piece and its legal destination directly on the shared board. One active vote per participant per turn; changing a vote replaces it.
- Votes remain private until the turn closes. Majority wins. If multiple moves tie for the highest vote count, the move with the earliest timestamp among the current votes wins. A changed vote receives a new timestamp.
- Voting time defaults to 20 seconds. The Game Master can pause/resume, end the match, or extend a no-vote turn.
- The \`democracy-chess\` Edge Function authenticates the caller and validates each move with chess.js. It also resolves the vote and replays the complete move history for repetition/draw detection. The service-role key remains server-side.
- Apply \`supabase/democracy_chess.sql\` on a fresh project after the Games Portal migration. On the current event project, this migration and the timer/security follow-up migrations have already been applied. The vote-write and move-commit RPCs are restricted to the Edge Function's service role.
- Deploy the Edge Function from \`supabase/functions/democracy-chess/index.ts\` with JWT verification enabled. The deployed function uses the platform-provided \`SUPABASE_URL\`, \`SUPABASE_ANON_KEY\`, and \`SUPABASE_SERVICE_ROLE_KEY\` secrets; never copy the service-role key into browser code.
- The PWA service worker cache version is bumped and includes the new module files.

### Event-day test

1. Join the arena on two devices using separate ROOTS/guest identities.
2. Open the Game Master console, sign in with a ROOTS admin account, and create a match.
3. On both participant devices, select opposite teams. Use auto-balance if needed.
4. Start the match. On the active team's devices, tap a piece then a highlighted legal destination. Change one vote and confirm the new vote replaces the old one.
5. Let the 20-second timer expire. Confirm the majority move is applied on both devices.
6. Test a tie and confirm the earliest still-current vote wins. Test castling, en passant, promotion, checkmate, stalemate and a draw sequence before the reunion.
7. Open the participant link on a projector screen and confirm the board and Tamil status remain synchronized.
