# THE LAST ATTENDANCE — 2007 BATCH

## Participant flow
- Each person signs in with their own verified mobile number using Supabase SMS OTP.
- Each verified person selects an existing team or creates a team. Team capacity defaults to 6 (admin configurable from 2 to 12).
- Members of a team share the same route progress, collected letters, clue and final Sudoku. Progress is stored once per team, not per phone.
- A participant can change teams only before their current team has completed a station and before its scheduled start time.
- Team membership and route operations are enforced through authenticated Postgres RPCs. Browser input never supplies a phone verification status or team member list.

## Route and stations
The seven primary stations are in the fixed circular order:
1. Library (நூலகம்) — P
2. Cycle Stand (மிதிவண்டி நிறுத்துமிடம்) — R
3. Ball Badminton Court (பால் பேட்மிண்டன் மைதானம்) — S
4. Computer Lab (கணினி ஆய்வகம்) — E
5. Flag Post (கொடிக்கம்பம்) — T
6. Water Tank (நீர்த்தேக்கத் தொட்டி) — N
7. Auditorium (அரங்கம்) — E

Each team is assigned a starting station and staggered start time. The route wraps around and every team completes the seven primary stations exactly once. QR tokens are unique to each station and remain server-side. A valid station scan unlocks its letter and the next Tamil clue. On the seventh scan, the final Sudoku unlocks.

## Game Master
- Approve teams and assign any of the seven starting stations.
- Set one shared base time and assign 0–20 minute offsets in 2-minute increments.
- Teams may share a starting station if their start times are staggered.
- Configure maximum team capacity (2–12).
- Monitor team members, station count, last activity and completion.
- Print the seven primary QR station signs.

## Supabase setup
The connected ROOTS Supabase project already contains the base `game_teams`, `game_stages`, `game_progress`, scan-attempt and finish-attempt tables and their original RPCs. The original base schema/seed files are not currently present in this repository, so this upgrade migration is not a fresh-project installer.

1. Back up the database and review `supabase/last_attendance_participants.sql`.
2. Apply that migration to the intended Supabase environment after the base treasure-hunt schema and seven stage rows exist.
3. Enable Phone sign-in in Supabase Auth and configure an SMS provider. Use Supabase dashboard settings for provider credentials; never commit provider secrets.
4. Ensure the deployed GitHub Pages origin/path is allowed in Supabase Auth URL configuration.
5. Test SMS OTP, new team creation, joining a team from a second phone, shared scan progress, team switching before start, switch lock after first scan/start, admin approval, all seven start stations, start staggering, Sudoku and finish.
6. Only after testing, merge the GitHub pull request and deploy the site.

## Security and operational notes
- Participant SMS authentication uses a separate browser storage key and does not replace ROOTS' existing anonymous session.
- Admin permissions continue to use the trusted existing `game_is_admin()` role check.
- Team size, membership uniqueness, start lock, scan order, QR token validation, rate limits and final answer checks are enforced server-side.
- SMS provider setup and production migration are intentionally not automated by this repository change.
