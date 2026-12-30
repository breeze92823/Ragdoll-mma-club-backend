// A stand-in for Bloxity's API, for trying the whole game locally:
//   node test/mockBloxity.mjs            (port 4999)
//   BLOXITY_API_URL=http://localhost:4999 BLOXITY_REPORT_TOKEN=local BLOXITY_GAME_ID=ragdoll-mma-club npm start
//   http://localhost:5174/?mock=<name>   (the page then uses src/mockSdk.js)
// GET /log shows every call the server made. POST /knobs sets live event values.
import { createServer } from "node:http";

const log = [];
const used = new Set();
let knobs = {};
let version = 1;
createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const data = body ? JSON.parse(body) : {};
  const url = req.url.split("?")[0];
  const send = (o, status = 200) => {
    res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*" });
    res.end(JSON.stringify(o));
  };
  if (req.method === "OPTIONS") return send({});
  if (url === "/log") return send(log);
  if (url === "/knobs") return (version++, (knobs = data), send({}));
  if (url === "/v1/auth/game-token/verify") {
    const t = (req.headers.authorization ?? "").replace("Bearer mock-token-", "");
    return t.startsWith("Bearer") ? send({}, 401) : send({ valid: true, user: { _id: `id-${t}`, username: t, displayName: t, pfp: "", outfitKey: "" } });
  }
  if (url === "/v1/ads/reward/verify") {
    if (used.has(data.rewardToken)) return send({ valid: false, reason: "unknown" });
    used.add(data.rewardToken);
    const [who, placement] = String(data.rewardToken).split("|");
    return send({ valid: true, userId: `id-${who}`, placement });
  }
  if (url === "/v1/avatar/emotes") return send([{ id: "wave00000000000000000000", name: "Wave", clip: { len: 1, loop: true, tracks: { ArmR1: [[0, 0, 0, -140], [0.5, 0, 0, -165], [1, 0, 0, -140]] } } }]);
  log.push({ url, data });
  if (url.endsWith("/active")) return send({ version, knobs, events: [], pollSeconds: 15 });
  if (url.endsWith("/owned")) return send({ owned: {} });
  if (url.startsWith("/v1/video-rewards/") && req.method === "GET") return send({ config: null });
  send({ ok: true, accepted: 1, dropped: 0, active: [], rejected: {} });
}).listen(4999, () => console.log("mock bloxity on 4999"));
