// Headless runs: same traffic through the fixed police timer and the smart signal.
// These are the numbers the video quotes. Usage: node tools/run.mjs [seeds]
import { createSim } from "../src/sim.js";
import { loadTimings, junctionById, planFor, demandFor, LEVELS, PUNE_MIX } from "../src/scenario.js";

const SEEDS = Number(process.argv[2] ?? 10);
const HOURS = 2;
const WARMUP = 600;

const data = await loadTimings();
const { raw, J } = junctionById(data, "water-tank");

function runPair({ slot = 1, level = "rush", jumpRate = 0, scale = {}, downstreamJam = null }) {
  const plan = planFor(raw, slot, false);
  const demand = demandFor(J, plan, LEVELS[level].load, PUNE_MIX, scale);
  const res = { fixed: [], smart: [] };
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const mode of ["fixed", "smart"]) {
      const sim = createSim({ junction: J, plan, demand, mix: PUNE_MIX, jumpRate, seed, mode, warmup: WARMUP, downstreamJam });
      sim.run(WARMUP + HOURS * 3600);
      res[mode].push(sim.metrics());
    }
  }
  const vph = Object.values(demand).reduce((a, b) => a + b, 0) * 3600;
  return { res, vph };
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const range = (xs) => `${Math.min(...xs).toFixed(0)}-${Math.max(...xs).toFixed(0)}`;

const cases = [
  ["Rush, nobody jumps", { level: "rush" }],
  ["Rush, 15% jumpers", { level: "rush", jumpRate: 0.15 }],
  ["Normal, nobody jumps", { level: "normal" }],
  ["Normal, 15% jumpers", { level: "normal", jumpRate: 0.15 }],
  ["Quiet, nobody jumps", { level: "quiet" }],
  ["Normal, road ahead (north) jammed", { level: "normal", downstreamJam: { side: "N", cap: 25, rate: 1.2, green: 40, red: 50 } }],
  ["Empty road (only road D)", { level: "quiet", scale: { A: 0, B: 0, C: 0, D: 1.5 } }],
];

console.log(`Koramangala Water Tank, weekday 8-11 plan, ${SEEDS} seeds x ${HOURS} h each\n`);
for (const [name, c] of cases) {
  const { res, vph } = runPair(c);
  const row = (mode) => {
    const r = res[mode];
    return `${mode.padEnd(5)} avg wait ${mean(r.map((x) => x.avgWait)).toFixed(0).padStart(4)} s (${range(r.map((x) => x.avgWait))})  p95 ${mean(r.map((x) => x.p95Wait)).toFixed(0).padStart(4)} s  max ${mean(r.map((x) => x.maxWait)).toFixed(0).padStart(4)} s  jumps/h ${(mean(r.map((x) => x.jumps)) / HOURS).toFixed(0).padStart(3)}  stuck/h ${(mean(r.map((x) => x.stuckJumps)) / HOURS).toFixed(1).padStart(4)}  box-blocks/h ${(mean(r.map((x) => x.boxBlocks)) / HOURS).toFixed(1).padStart(4)}  locked ${(mean(r.map((x) => x.blockedMinutes)) / HOURS).toFixed(1).padStart(4)} min/h  still waiting ${mean(r.map((x) => x.waiting)).toFixed(0)}`;
  };
  console.log(`${name}  (~${vph.toFixed(0)} vehicles/h)`);
  console.log("  " + row("fixed"));
  console.log("  " + row("smart"));
}
