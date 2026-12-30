# Ragdoll MMA Club (backend)

Colyseus + MongoDB game server for `../Ragdoll-mma-club`. The brief is `../GAME_BUILD_PROMPT.md`; the technical plan is `docs/PLAN.md` in the frontend repo.

- `npm start` (tsx watch, port 2567), `npm run build`, `npm test` (every test file in parallel on its own port; `node test/run.mjs Fights` runs one). Node >= 22.
- **Rule: the server decides.** Identity, hits, results, Cash, XP and unlocks. Clients send wishes and button presses.
- `src/shared/` is a copy of the frontend's `src/shared/` (combat, bots, economy). **Never edit it here**: change it there and run `npm run sync`. A test fails when the copies differ, and client and server compare `SHARED_VERSION` on joining.

## Files (`src/`)
- `rooms/GymRoom.ts`: the one room, `gym`, 50 players, up to 25 fights. `Seat` holds everything private about a connection. `apply()` is the only way a profile changes: on a copy, saved first, one change after another.
- `liveFight.ts`: one online fight at 30 ticks a second, no sockets. Input queues, lag compensation (`grace`, at most 4 ticks), 20 s to return in total, forfeits.
- `rating.ts`: skill (Glicko-2), losing and winning runs, recent opponents, rivals, sparring level. Saved as `mm` in the profile and **never sent to a client** (`visible()` in `GymRoom.ts` removes it).
- `matching.ts`: pure pairing rules: how wide the search is after how long, the match cost, and waiting for somebody better who is about to be free. It chooses opponents and never changes a fight.
- `matchLog.ts`: one record per online, sparring or cup fight in the `matches` collection, kept 90 days, for tuning. `leave` records say when a new player went away.
- Seasons (`shared/progress.js`): six weeks from 2026-12-28 UTC. Visible rank points (`rp`) follow the hidden skill through `rankTarget` and move only in rated fights; a new season halves them, resets the pass, and pulls the hidden skill a quarter back. **Never move `FIRST_SEASON` or shorten a season once live**, it would end everybody's season early.
- Gym champion: `crown()` keeps the best running online streak (3 or more) in the room state; whoever ends it in a rated fight gets the bounty.
- Prestige only makes career bots react better (`careerLevel`); seasons, mastery, titles and prestige never touch health, damage or anything online.
- `cup.ts`: names and looks of Rookie Cup opponents. The cup is a new player's first 5 quick matches (skippable and resumable, `cupOff`, always ask `inCup`): real players first, after 3 s a bot steps in. By the owner's decision these bots carry a name and **no BOT label** (career and sparring bots keep theirs). Never give them a real player's name or avatar, and never count them as online wins. Their level changes only between fights (`recordCup`).
- Only quick matches, and at most 3 a day against the same person, move skill, online records and boards. Challenges and their rematches never do. From the 4th fight a day against one person the pay drops.
- `identity.ts`: asks Bloxity whose token it is (`/v1/auth/game-token/verify`). Nothing the client says about its account is used. No or refused token = guest with a server-made id, never saved.
- `profiles.ts`: load and save with a revision number, so two servers cannot overwrite each other.
- `bloxity.ts`: leaderboards, ribbons, event knobs, video rewards. All skipped without `BLOXITY_REPORT_TOKEN`. Board, ribbon, knob and video item ids are **permanent** once deployed.
- `legion-room-reporter.ts`: Bloxity's own file for Open Rooms, unchanged.
- `economy.ts`: TypeScript types for the shared rules.

## Messages
- Requests with an answer (`room.request`): `act` (shop, upgrades, crates, dailies), `botStart` {step} or {spar: true} or {cup: true} (the server picks the bot and its level), `botEnd` {log}, `challenge` {to}, `answer` {from, yes}, `rematch`, `watch` {fight}, `video` {token}.
- One-way: `identify` {token}, `queue` {on}, `ready`, `skip`, `i` [first number, inputs, newest tick seen], `quit`, `botQuit`, `pose`, `setAvatar`, `emote`.
- From the server: `hello`, `profile`, `matched`, `snap`, `over`, `reward`, `away`, `offerBot`, `cup`, `dethroned`, `challenge`, `declined`, `rematch`, `skipped`, `wantsSkip`, `free`, `knobs`, `leaderboard`, `trouble`, `replaced`.
- Bot fights run on the client; `botEnd` sends the input log and the server plays it again from its own seed before paying (`shared/replay.js`).

## Deploy
Pushing `main` (prod) or `dev` tests, builds a GHCR image and deploys, so never push without asking. The workflow sends `roomSize` read from `ROOM_MAX_CLIENTS` and never `seatCap`. Needs `LEGION_GAME_ID` (= `ragdoll-mma-club`) and the secret `LEGION_DEPLOY_TOKEN`.
