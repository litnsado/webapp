# ROOTS Treasure Hunt — Build Plan

## Circular game flow

1. Teams register with a team name and teammate names. An admin verifies each team.
2. The admin chooses a distinct starting station and start offset from one shared start time. The suggested five-team assignments are Red → Library (+0), Blue → Cycle Stand (+2), Green → Auditorium (+4), Yellow → Ball Badminton Court (+6), and Orange → Computer Lab (+8 minutes). Team names may differ; the admin selects the station and offset for each registration.
3. At the scheduled time, each team sees only the opening clue. The team follows it, taps **Scan station QR with camera**, scans the shared station QR. The QR automatically records the visit and unlocks the next clue. The scanner uses the browser's native QR detector when available and a bundled JavaScript decoder otherwise. If camera permission is denied, the phone's camera app can open the QR link.
4. Supabase accepts only the team's next station in the circular sequence: Library → Cycle Stand → Ball Badminton Court → Computer Lab → Flag Post → Water Tank → Auditorium → Library. Starting points differ, but each team completes all seven physical stations once. The station letter and that station's exact Tamil clue are shown only after a valid scan. No station list is shown to teams.
5. On the seventh valid scan, Sudoku unlocks automatically. Teams do not need to return to the Game Master.
6. Teams solve the 4×4 Sudoku, submit the solved grid and the four top-left-to-bottom-right diagonal digits. Supabase validates the full grid, givens, and final code.
7. Admins view approval, assigned route/start time, station count, activity, and finish status on the dashboard. Exactly seven QR signs are generated, one per physical station.

## Files and setup

1. Put `game/` and `supabase/` inside the existing `ROOTS/` site folder. Keep `createGameAdminClient()` in `js/supabase.js`; it gives admin sign-in a separate session store from a team's anonymous session.
2. `supabase/game_seed.sql` contains the Tamil clues supplied for this game. Run `game_schema.sql`, then `game_seed.sql` in Supabase SQL Editor.

3. Keep Supabase Anonymous Sign-Ins enabled for team registration. Assign `app_metadata.role = 'admin'` using a trusted admin process, never from browser-controlled user metadata.
4. Commit the module and schema to the repository. The service worker shell includes the game files and its cache version has been bumped.
5. Deploy the site before printing QR signs. The admin page builds QR destinations from its own deployed URL; QR codes made on localhost work only on the local network/device.
6. Assign all teams against the same shared start time. The database prevents assigning the same starting station to another active team. Offsets are relative to the shared time, not to the moment each admin button is clicked.

## Assumptions

- The seven stations follow the exact fixed order above. Admin assignment is limited to the five supplied opening clue stations: Library, Cycle Stand, Ball Badminton Court, Computer Lab, and Auditorium.
- The station QR itself identifies the station. Scanning it automatically records the visit and returns the next clue; there is no station PIN or printed code slip.
- The assigned start location is not displayed; teams use the opening clue. A successful station scan reveals that station's letter and exact clue to the next location. After the seventh scan, Sudoku opens automatically.
- Legacy station-code values remain in the database but are not used by the game flow. The supplied Tamil clues are used verbatim in the local seed file.
- Admin privileges use protected Supabase `app_metadata.role = 'admin'`. QR tokens, attempt logs, and team membership remain protected by RLS and security-definer RPCs with fixed `search_path`.
- The route staggering reduces simultaneous starts, but the Game Master/coordinators still manage safe movement and inspect the seven tamper-evident signs during the event.

## Supabase and deployment checklist

- [ ] Enable Anonymous Sign-Ins and set the deployed GitHub Pages URL in Supabase Auth site URL/redirect settings.
- [ ] Assign an admin account the trusted app metadata role.
- [x] Store the supplied team opening clues, seven circular-route clues, and final intro in `supabase/game_seed.sql`.
- [x] Run `supabase/game_schema.sql`, then `supabase/game_seed.sql`.
- [ ] Confirm scanning a station QR automatically records that station and reveals its clue.
- [ ] Confirm all seven station rows have correct location, letter (P/R/E/S/E/N/T), clue, and QR token.
- [ ] Deploy first, then open the deployed `/game/admin.html` and print exactly seven QR signs. Verify each QR points to the deployed app, not localhost.
- [ ] Assign five distinct starting stations, one shared base time, and offsets 0/2/4/6/8 minutes.

## Test checklist

- [ ] Pending team cannot see clues or submit scans. Admin assigns its starting station and delay while approving it.
- [ ] Team sees only its first station, not the complete location list; clue is hidden until its start time.
- [ ] A scan at the wrong station is rejected even when its QR token is valid.
- [ ] Scanning the expected station QR automatically reveals its letter and exact station clue, without a PIN.
- [ ] Each team can complete the circular sequence from its own assigned start and cannot repeat, skip, or re-solve a station.
- [ ] Five teams can be assigned distinct starts and staggered times using one common base time.
- [ ] After the seventh station, Sudoku unlocks automatically without a Game Master visit.
- [ ] A non-admin cannot read stages, legacy station-code values, other teams' progress, or admin QR payloads/dashboard.
- [ ] Station scan attempts are rate-limited per team and station; attempts persist in the database.
- [ ] Final attempts are rate-limited; only the full valid Sudoku and its diagonal code are accepted after all seven stations.
- [ ] Tamil text displays correctly on Android Chrome and iOS Safari; a finished team sees its completion after reload.

## QR handling

Each QR identifies the station with a random token. Scanning the QR automatically validates the expected circular route and records the station in Supabase. There is no station PIN; the older database code column is retained for compatibility and is not used by player or admin flows.