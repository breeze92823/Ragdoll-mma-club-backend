import { GRACE_MAX, INPUT_QUEUE_MAX, READY_SECONDS, RECONNECT_SECONDS, SNAP_EVERY, TICK_MS } from "./constants.js";
import { NO_INPUT, cleanInput, createFight, forfeit, inPress, packState, step, withoutPress, type FightEvent, type FightState } from "./economy.js";

// One online fight, run entirely on the server at 30 ticks a second. Players send inputs, never
// results. This class knows nothing about sockets, so it can be tested on its own.
export interface Snap {
  f: string; // fight id
  a: [number, number]; // last input number used, per corner
  s: unknown[]; // packed state
  e: FightEvent[]; // everything that happened since the previous snapshot
}
export class LiveFight {
  state: FightState;
  started = false;
  over = false;
  readyBy: number;
  ready = [false, false];
  skip = [false, false];
  away = [0, 0]; // epoch ms a player dropped, 0 = here
  awayUsed = [0, 0]; // ms of pause already used, so dropping again does not start over
  forfeited = false;
  private queues: number[][] = [[], []];
  private acks: [number, number] = [0, 0];
  private last = [NO_INPUT, NO_INPUT];
  private lag = [0, 0]; // smoothed round trip, ticks
  private events: FightEvent[] = [];
  private acc = 0;

  constructor(readonly id: string, readonly seats: [string, string], mods: [Record<string, number>, Record<string, number>], now: number, seed = (Math.random() * 2 ** 31) | 0) {
    this.state = createFight({ seed, modsA: mods[0], modsB: mods[1] });
    this.readyBy = now + READY_SECONDS * 1000;
  }
  corner(sessionId: string) {
    return this.seats.indexOf(sessionId);
  }

  // from: number of the first input; inputs: one per tick; seen: the newest server tick on screen.
  input(corner: number, from: unknown, inputs: unknown, seen: unknown) {
    if (!Array.isArray(inputs) || inputs.length > 30 || !Number.isInteger(from)) return;
    const q = this.queues[corner];
    inputs.forEach((raw, k) => {
      const n = (from as number) + k;
      if (n <= this.acks[corner] + q.length) return; // already have it
      q.push(cleanInput(raw as number));
    });
    if (q.length > 60) q.splice(0, q.length - 60);
    if (Number.isInteger(seen)) {
      const rtt = Math.max(0, Math.min(15, this.state.tick - (seen as number)));
      this.lag[corner] += (rtt - this.lag[corner]) * 0.1;
      this.state.f[corner].grace = this.lag[corner] < 1.2 ? 0 : Math.min(GRACE_MAX, Math.ceil(this.lag[corner]));
    }
  }

  private next(corner: number): number {
    const q = this.queues[corner];
    if (!q.length) return (this.last[corner] = withoutPress(this.last[corner])); // late packet: keep moving
    let n = q.shift()!;
    this.acks[corner]++;
    // Catching up after a hiccup: skip old movement but never lose a button press.
    while (q.length > INPUT_QUEUE_MAX && !inPress(n)) {
      n = q.shift()!;
      this.acks[corner]++;
    }
    return (this.last[corner] = n);
  }

  drop(corner: number, now: number) {
    if (!this.away[corner]) this.away[corner] = now;
  }
  back(corner: number, now: number) {
    if (this.away[corner]) this.awayUsed[corner] += now - this.away[corner];
    this.away[corner] = 0;
    this.queues[corner].length = 0;
  }
  // A returning client counts its inputs from here.
  ack(corner: number) {
    return this.acks[corner];
  }
  secondsLeft(corner: number, now: number) {
    return this.away[corner] ? Math.max(0, Math.ceil(RECONNECT_SECONDS - (this.awayUsed[corner] + now - this.away[corner]) / 1000)) : 0;
  }
  quit(corner: number) {
    if (this.over) return;
    this.forfeited = true;
    this.events.push(...forfeit(this.state, corner));
    this.over = true;
  }

  // Runs the time that has passed. Returns a snapshot when there is something to send.
  update(dtMs: number, now: number): Snap | null {
    if (this.over) return this.flush();
    if (!this.started) {
      if ((this.ready[0] && this.ready[1]) || now > this.readyBy) this.started = true;
      else return null;
    }
    // Someone dropped: the fight waits for them, but not for ever.
    for (const c of [0, 1]) {
      if (this.away[c] && this.secondsLeft(c, now) <= 0) {
        this.quit(c);
        return this.flush();
      }
    }
    if (this.away[0] || this.away[1]) return null;

    this.acc = Math.min(this.acc + dtMs, TICK_MS * 6);
    let send = false;
    while (this.acc >= TICK_MS && !this.over) {
      this.acc -= TICK_MS;
      const ev = step(this.state, this.next(0), this.next(1));
      if (ev.length) {
        this.events.push(...ev);
        send = true;
      }
      if (this.state.tick % SNAP_EVERY === 0) send = true;
      if (this.state.phase === "over") this.over = true;
    }
    return send ? this.flush() : null;
  }
  snap(): Snap {
    return { f: this.id, a: [...this.acks], s: packState(this.state), e: [] };
  }
  private flush(): Snap {
    const s = this.snap();
    s.e = this.events;
    this.events = [];
    return s;
  }
}
