# Ragdoll MMA Club (backend)

Colyseus + MongoDB game server for `../Ragdoll-mma-club`. The brief is `../GAME_BUILD_PROMPT.md`; the technical plan is `docs/PLAN.md` in the frontend repo.

- `npm start` (tsx watch, port 2567), `npm run build` (tsc -> `build/`), `npm test` (mocha + `@colyseus/testing`; Mongo is faked with `__setPlayersForTest`, all test files share one booted server in `test/server.ts`). Node >= 22.
- **Rule: the server decides.** No client message carries Cash, XP, results or unlocks. Rewards are paid only by `GymRoom.reward()`, which stores the Cash and the thing that earned it in one write.
- **Not safe to deploy yet:** the `userId` is still taken from the client (`setUserId`), so a forged id opens another player's save. Phase 8 replaces it with `/v1/auth/game-token/verify`.

## Room
One room, `gym` (`src/rooms/GymRoom.ts`), joined with `joinOrCreate("gym", { userId, username, pfp, pose?, avatar? })`. `ROOM_MAX_CLIENTS = 16`. No fights yet: they arrive in Phase 8.
- Client -> server: `identify` { userId, username, pfp } (after signing in or out mid-session), `pose` { x, y, z, yaw, speed } (bounds `POSE_BOUNDS`), `setAvatar` { avatar } (opaque JSON, `AVATAR_MAX_LEN`), `claimDaily` { day }, `dailyRefresh`, `spin`.
- Server -> client: `progress` { cash, xp, wins, losses, knockouts, bestStreak, serverTime }, `noProgress` (new account, guest or no database), `serverError` (the save could not be read; rewards stay off so it is never overwritten), `spins`, `spinResult`, `daily`, `dailyResult`, `leaderboard`.
- Paid answers carry `cash` (the prize) and `totalCash`; refusals carry `reason`: `loading`, `none` / `locked`, or `save` (the write failed, nothing was spent).
- A dropped connection has `RECONNECT_SECONDS` (20) to come back. A second live session on the same account in the same room evicts the first.

## Files (`src/`)
- `constants.ts`: all limits, daily and spin prizes (placeholder amounts until Phase 7).
- `db.ts`: `PlayerDoc` and the Mongo connection; degrades to "no persistence" when `MONGODB_URI` is unset or unreachable. Guests (`guest-` ids) are never saved; their progress lasts the session.
- `progress.ts`: `readProgress`, the bounded career numbers of a saved doc.
- `daily.ts`: 7-day calendar on the server's UTC clock. `spin.ts`: free spins and the weighted roll. `presence.ts`: bounds the lobby pose and look. `leaderboard.ts`: cached top lists (`wins`, `knockouts`, `bestStreak`) plus each player's rank.
- `/health` is for Bloxity Legion; `/monitor` and the playground are dev only.

## Deploy
`.github/workflows/deploy.yml` tests pull requests; a push to `main` (prod) or `dev` tests, builds a GHCR image and deploys, so never push without asking. It sends `roomSize` read from `ROOM_MAX_CLIENTS` and never `seatCap`. Needs `LEGION_GAME_ID` (= `ragdoll-mma-club`) and the secret `LEGION_DEPLOY_TOKEN`.
