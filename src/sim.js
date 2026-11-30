// Smart signal simulator: the engine. No DOM, so it runs in the browser and in Node.
//
// One junction, four arms (N, E, S, W). India drives on the left, so a left turn is the
// short curb-side turn and a right turn crosses oncoming traffic.
// Two controllers share the same arrivals (same seed), so they can be compared fairly:
//   fixed: the police time-of-day plan, phase by phase, whatever the traffic.
//   smart: the same phases in the same order (the police's safe groupings), but each
//          green ends when its roads are empty, empty phases are skipped, and a green
//          is never longer than the police plan gives it.
// Everything here is a simplified model. The assumptions are listed in README.md.

export const VEHICLES = {
  motorbike: { pcu: 0.4, len: 2.0, wid: 0.8 },
  car: { pcu: 1.0, len: 4.3, wid: 1.8 },
  bus: { pcu: 2.5, len: 10.5, wid: 2.5 },
  truck: { pcu: 2.5, len: 8.0, wid: 2.4 },
};

export const SIDES = ["N", "E", "S", "W"];
const SIDE_INDEX = { N: 0, E: 1, S: 2, W: 3 };
const FROM_WORD = { north: "N", east: "E", south: "S", west: "W" };

// Saturation flow while green, in PCU per second, per movement (one lane-ish each).
export const SAT = { L: 0.45, S: 0.75, R: 0.45 };
const STARTUP_LOST = 2; // seconds lost when a green starts
const CLEAR = 2; // all-red at the end of each phase (part of the police phase time)
const MIN_GREEN = 6;
const GAP = 2.5; // smart: end the green after this long with nobody waiting
const CONFLICT_WINDOW = 3; // a jumper gets stuck if cross traffic moved this recently
const PUSH_IN_PER_SEC = 0.05; // chance per second an impatient jumper pushes in anyway
const LOOKS_EMPTY = 5; // seconds a green road must be empty before it "looks empty"

export function exitSide(fromSide, turn) {
  const f = SIDE_INDEX[fromSide];
  const d = turn === "S" ? 2 : turn === "L" ? 1 : 3;
  return SIDES[(f + d) % 4];
}

// Small seeded random generator (mulberry32) so runs repeat exactly.
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

// Build the list of movements and phases from a junction in data/bengaluru/timings.json.
export function buildJunction(j) {
  const moves = {};
  for (const [ap, info] of Object.entries(j.approaches)) {
    const side = FROM_WORD[info.from];
    for (const p of j.phases) {
      const m = p.moves?.[ap];
      if (!m) continue;
      for (const turn of m) {
        const id = ap + turn;
        moves[id] ??= { id, approach: ap, name: info.name, side, turn, exit: exitSide(side, turn), sat: SAT[turn] };
      }
    }
  }
  const phases = j.phases.map((p, i) => ({
    index: i,
    pedestrian: !!p.pedestrian,
    moves: p.pedestrian ? [] : Object.entries(p.moves).flatMap(([ap, ts]) => [...ts].map((t) => ap + t)),
  }));
  return { id: j.id, name: j.name, approaches: j.approaches, moves, phases };
}

// The microcontroller layer: only the police's phase groupings may be green together.
// Anything else is refused and the signal falls back to the fixed timer.
export function safetyCheck(junction, greenMoves) {
  if (greenMoves.length === 0) return true;
  return junction.phases.some((p) => greenMoves.every((m) => p.moves.includes(m)));
}

export function createSim(cfg) {
  const J = cfg.junction;
  const plan = cfg.plan; // seconds per phase, same order as J.phases
  const cycle = plan.reduce((a, b) => a + b, 0);
  const moveIds = Object.keys(J.moves);
  const mix = cfg.mix; // { motorbike: share, car: share, ... }
  const mixEntries = Object.entries(mix);
  const jumpRate = cfg.jumpRate ?? 0;
  const warmup = cfg.warmup ?? 0;
  // Optional: the road ahead on one side is jammed by the next signal down the road.
  // { side: "N", cap: 25, rate: 1.2, green: 40, red: 50 } -> drains only on its green.
  const jam = cfg.downstreamJam ?? null;

  // Each movement gets its own arrival stream, seeded by name, so both controllers
  // see exactly the same vehicles at exactly the same times.
  const streams = {};
  for (const id of moveIds) {
    const r = rng((cfg.seed ?? 1) ^ hash(id));
    streams[id] = { r, next: 0, rate: cfg.demand[id] ?? 0 };
    streams[id].next = nextGap(streams[id]);
  }
  const pedR = rng((cfg.seed ?? 1) ^ hash("ped"));
  const behave = rng((cfg.seed ?? 1) ^ hash("behaviour"));
  const pedRate = cfg.pedRate ?? 1 / 120;
  let pedNext = pedRate > 0 ? -Math.log(1 - pedR()) / pedRate : Infinity;

  function nextGap(s) {
    return s.rate > 0 ? -Math.log(1 - s.r()) / s.rate : Infinity;
  }

  const state = {
    t: 0,
    queues: Object.fromEntries(moveIds.map((id) => [id, []])),
    credit: Object.fromEntries(moveIds.map((id) => [id, 0])),
    lastRelease: Object.fromEntries(moveIds.map((id) => [id, -1e9])),
    lastQueued: Object.fromEntries(moveIds.map((id) => [id, -1e9])),
    herdUntil: Object.fromEntries(moveIds.map((id) => [id, -1e9])),
    green: [],
    stage: "green",
    phase: 0,
    phaseStart: 0,
    phaseEnd: 0,
    pedCall: false,
    blockedUntil: -1,
    stuck: [], // vehicles stuck in the box: { v, move, until, exit? }
    exits: Object.fromEntries(SIDES.map((x) => [x, 0])), // PCU sitting on each road just past the junction
    transit: [], // vehicles crossing, for drawing: { v, move, t0 }
    aiOn: true,
    fallback: false,
    nextId: 1,
    events: [], // fines shown on screen: { t, move, via: 'fastag' | 'camera' }
    m: {
      served: 0,
      waitSum: 0,
      maxWait: 0,
      jumps: 0,
      stuckJumps: 0,
      finesFastag: 0,
      finesCamera: 0,
      boxBlocks: 0,
      blockedTime: 0,
      emptyRedTime: 0, // vehicle-seconds waiting at red while the green road had nobody
      waits: [],
    },
  };

  // ---------- controllers ----------
  function fixedPhaseAt(t) {
    let pos = t % cycle;
    for (let i = 0; i < plan.length; i++) {
      if (pos < plan[i]) return { i, start: t - pos, end: t - pos + plan[i], inPhase: pos };
      pos -= plan[i];
    }
    return { i: 0, start: t, end: t + plan[0], inPhase: 0 };
  }

  function setPhase(i, start, end) {
    state.phase = i;
    state.phaseStart = start;
    state.phaseEnd = end;
  }

  function stepFixed() {
    const f = fixedPhaseAt(state.t);
    if (f.i !== state.phase || f.start !== state.phaseStart) setPhase(f.i, f.start, f.end);
    const p = J.phases[f.i];
    state.stage = f.inPhase >= plan[f.i] - CLEAR ? "clear" : p.pedestrian ? "ped" : "green";
    state.green = state.stage === "green" ? p.moves : [];
    if (p.pedestrian && state.stage !== "green") state.pedCall = false;
  }

  function demandOf(i) {
    const p = J.phases[i];
    if (p.pedestrian) return state.pedCall ? 1 : 0;
    return p.moves.reduce((a, m) => a + (exitFullNow(m) ? 0 : state.queues[m].length), 0);
  }

  function exitFullNow(id) {
    return jam && J.moves[id].exit === jam.side && state.exits[jam.side] >= jam.cap;
  }

  function anyOtherDemand(i) {
    for (let k = 0; k < J.phases.length; k++) if (k !== i && demandOf(k) > 0) return true;
    return false;
  }

  let smartInit = false;
  function stepSmart() {
    const t = state.t;
    if (!smartInit) {
      smartInit = true;
      setPhase(0, t, t + plan[0]);
      state.stage = "green";
    }
    const p = J.phases[state.phase];
    if (state.stage === "clear") {
      if (t >= state.phaseEnd) {
        // choose the next phase in police order that has someone waiting
        let next = state.phase;
        for (let k = 1; k <= J.phases.length; k++) {
          const i = (state.phase + k) % J.phases.length;
          if (demandOf(i) > 0) {
            next = i;
            break;
          }
        }
        if (next === state.phase && demandOf(next) === 0) next = (state.phase + 1) % J.phases.length;
        const np = J.phases[next];
        setPhase(next, t, t + (np.pedestrian ? plan[next] - CLEAR : plan[next] - CLEAR));
        state.stage = np.pedestrian ? "ped" : "green";
      }
    } else {
      const elapsed = t - state.phaseStart;
      let end = false;
      if (state.stage === "ped") {
        end = elapsed >= plan[state.phase] - CLEAR;
        if (end) state.pedCall = false;
      } else {
        const maxG = plan[state.phase] - CLEAR;
        const quietFor = Math.min(...p.moves.map((m) => t - state.lastQueued[m]));
        const empty = p.moves.every((m) => state.queues[m].length === 0 || exitFullNow(m)) && quietFor >= GAP;
        if (elapsed >= maxG) end = anyOtherDemand(state.phase) || state.pedCall;
        else if (elapsed >= MIN_GREEN && empty) end = anyOtherDemand(state.phase) || state.pedCall;
        // rest in green: nobody else is waiting, so there is no reason to switch
        if (end === false && elapsed >= maxG && !anyOtherDemand(state.phase)) state.phaseStart = t - MIN_GREEN;
      }
      if (end) {
        state.stage = "clear";
        state.phaseEnd = t + CLEAR;
      }
    }
    state.green = state.stage === "green" ? J.phases[state.phase].moves : [];
    if (!safetyCheck(J, state.green)) {
      state.fallback = true; // never happens with this controller; the check is the point
      stepFixed();
    }
  }

  // ---------- one time step ----------
  function step(dt) {
    state.t += dt;
    const t = state.t;

    // arrivals
    for (const id of moveIds) {
      const s = streams[id];
      while (s.next <= t) {
        const r = s.r;
        let u = r(),
          type = mixEntries[0][0];
        for (const [k, share] of mixEntries) {
          if (u < share) {
            type = k;
            break;
          }
          u -= share;
        }
        state.queues[id].push({
          id: state.nextId++,
          type,
          arrive: s.next,
          jumper: r() < jumpRate,
          follower: r() < 0.5,
          patience: 15 + r() * 45,
          blockDur: 6 + r() * 12,
          lane: r(),
        });
        state.lastQueued[id] = t;
        s.next += nextGap(s);
      }
    }
    while (pedNext <= t) {
      state.pedCall = true;
      pedNext += -Math.log(1 - pedR()) / pedRate;
    }
    for (const id of moveIds) if (state.queues[id].length) state.lastQueued[id] = t;

    if (cfg.mode === "smart" && state.aiOn) stepSmart();
    else stepFixed();

    // stuck vehicles leave when their time is up
    state.stuck = state.stuck.filter((s) => {
      if (s.until <= t) {
        state.transit.push({ v: s.v, move: s.move, t0: t - 1.2 });
        return false;
      }
      return true;
    });
    // the road just past the junction drains (only one jammed side is limited)
    for (const side of SIDES) {
      if (jam && side === jam.side) {
        const pos = t % (jam.green + jam.red);
        if (pos < jam.green) state.exits[side] = Math.max(0, state.exits[side] - jam.rate * dt);
      } else state.exits[side] = 0;
    }
    const exitFull = (id) => jam && J.moves[id].exit === jam.side && state.exits[jam.side] >= jam.cap;
    // a vehicle stuck because the road ahead was full leaves when there is room
    for (const s of state.stuck) if (s.exit && state.exits[s.exit] < jam.cap) s.until = Math.min(s.until, t);
    if (state.stuck.some((s) => s.exit)) state.blockedUntil = Math.max(state.blockedUntil, t + dt);
    const blocked = state.blockedUntil > t;
    if (blocked && t > warmup) state.m.blockedTime += dt;
    // smart: while the box is locked, pause the green clock so the road does not lose it
    if (blocked && cfg.mode === "smart" && state.aiOn && state.stage === "green") state.phaseStart += dt;

    // green movements discharge
    const greenSet = new Set(state.green);
    let releasedNow = false;
    for (const id of state.green) {
      const q = state.queues[id];
      if (!q.length) {
        state.credit[id] = 0;
        continue;
      }
      if (blocked || t - state.phaseStart < STARTUP_LOST) continue;
      state.credit[id] += J.moves[id].sat * dt;
      while (q.length && state.credit[id] >= VEHICLES[q[0].type].pcu) {
        if (exitFull(id)) {
          if (cfg.mode === "smart" && state.aiOn) {
            state.credit[id] = Math.min(state.credit[id], VEHICLES[q[0].type].pcu); // hold at the line
            break;
          }
          // fixed timer: it is green, so the car goes, and stops in the middle
          const v = q.shift();
          state.credit[id] -= VEHICLES[v.type].pcu;
          state.stuck.push({ v, move: id, until: Infinity, exit: J.moves[id].exit });
          state.blockedUntil = Math.max(state.blockedUntil, t + dt);
          if (t > warmup) state.m.boxBlocks++;
          record(v);
          break;
        }
        const v = q.shift();
        state.credit[id] -= VEHICLES[v.type].pcu;
        release(v, id, false);
        releasedNow = true;
      }
    }

    // signal jumpers on red
    if (!blocked) {
      for (const id of moveIds) {
        if (greenSet.has(id)) continue;
        const q = state.queues[id];
        if (!q.length) continue;
        const v = q[0];
        const herd = t < state.herdUntil[id] && v.follower && v.jumper;
        if (!(v.jumper && (t - v.arrive >= v.patience || herd))) continue;
        const cross = state.green.filter((g) => J.moves[g].approach !== J.moves[id].approach && J.moves[g].turn !== "L");
        const lastCross = Math.max(-1e9, ...cross.map((g) => state.lastRelease[g]));
        const crossMoving = t - lastCross < CONFLICT_WINDOW;
        // Most jumpers go when the green road has visibly had nobody on it for a while
        // ("khaali hi toh hai"). A few push in anyway (a small chance each second);
        // if cross traffic is moving, those get stuck in the middle.
        const looksEmpty = state.stage === "green" && t - lastCross >= LOOKS_EMPTY && t - state.phaseStart >= LOOKS_EMPTY;
        if (!looksEmpty && !herd && behave() > PUSH_IN_PER_SEC * dt) continue;
        q.shift();
        state.herdUntil[id] = t + 2;
        if (t > warmup) state.m.jumps++;
        // the jump is caught at the stop line: cars, buses and trucks by FASTag, bikes by plate camera
        const via = v.type === "motorbike" ? "camera" : "fastag";
        state.events.push({ t, move: id, via });
        if (t > warmup) state.m[via === "fastag" ? "finesFastag" : "finesCamera"]++;
        if (crossMoving && J.moves[id].turn !== "L") {
          // stuck in the middle: nobody moves until it squeezes out
          state.blockedUntil = Math.max(state.blockedUntil, t + v.blockDur);
          state.stuck.push({ v, move: id, until: t + v.blockDur });
          if (t > warmup) state.m.stuckJumps++;
          record(v);
        } else release(v, id, true);
        break; // one jumper per step
      }
    }

    // waiting at red while the green road is empty
    if (state.stage === "green" && t > warmup) {
      const greenEmpty = state.green.every((g) => state.queues[g].length === 0) && !releasedNow;
      if (greenEmpty) {
        let waiting = 0;
        for (const id of moveIds) if (!greenSet.has(id)) waiting += state.queues[id].length;
        state.m.emptyRedTime += waiting * dt;
      }
    }

    // forget finished crossings
    if (state.transit.length > 400) state.transit.splice(0, state.transit.length - 400);
    state.transit = state.transit.filter((x) => t - x.t0 < 6);
    if (state.events.length) state.events = state.events.filter((e) => t - e.t < 4);
  }

  function record(v) {
    if (v.arrive < warmup) return;
    const w = state.t - v.arrive;
    state.m.served++;
    state.m.waitSum += w;
    state.m.maxWait = Math.max(state.m.maxWait, w);
    state.m.waits.push(w);
  }

  function release(v, id, jumped) {
    state.lastRelease[id] = state.t;
    state.exits[J.moves[id].exit] += VEHICLES[v.type].pcu;
    state.transit.push({ v, move: id, t0: state.t, jumped });
    record(v);
  }

  function run(seconds, dt = 0.25) {
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) step(dt);
  }

  function metrics() {
    const m = state.m;
    const sorted = [...m.waits].sort((a, b) => a - b);
    const pct = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);
    const measured = Math.max(1, state.t - warmup);
    return {
      served: m.served,
      avgWait: m.served ? m.waitSum / m.served : 0,
      p95Wait: pct(0.95),
      maxWait: m.maxWait,
      jumps: m.jumps,
      stuckJumps: m.stuckJumps,
      boxBlocks: m.boxBlocks,
      finesFastag: m.finesFastag,
      finesCamera: m.finesCamera,
      blockedMinutes: m.blockedTime / 60,
      emptyRedVehMinutesPerHour: (m.emptyRedTime / 60) * (3600 / measured),
      waiting: moveIds.reduce((a, id) => a + state.queues[id].length, 0),
    };
  }

  // seconds the vehicle at the front of each approach has been waiting
  function headWaits() {
    const out = {};
    for (const id of moveIds) {
      const ap = J.moves[id].approach;
      const q = state.queues[id];
      if (!q.length || state.green.includes(id)) continue;
      out[ap] = Math.max(out[ap] ?? 0, state.t - q[0].arrive);
    }
    return out;
  }

  return { cfg, J, state, step, run, metrics, headWaits, cycle };
}
