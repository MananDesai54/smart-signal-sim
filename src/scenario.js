// Turns the data files into simulator settings: which plan, how much traffic, which mix.
import { buildJunction, SAT } from "./sim.js";

// Vehicle mix from the Pune police CCTV counts, 9:00-12:00, 11-18 Jan 2023
// (470,653 vehicles over 8 cameras). See tools/pune_profile.py.
export const PUNE_MIX = { car: 0.494, motorbike: 0.379, bus: 0.043, truck: 0.084 };

// Traffic levels. "Rush" is the morning level the Pune counts cover; the others are
// assumptions (the Pune data has no evening or night hours). Value = share of capacity
// the police plan gives each road that is actually used.
export const LEVELS = {
  quiet: { label: "Quiet (assumed)", load: 0.2 },
  normal: { label: "Normal (assumed)", load: 0.5 },
  rush: { label: "Rush, 9-12 am (Pune level)", load: 0.85 },
};

export function planFor(j, slotIndex, sunday) {
  const p = j.plans[slotIndex];
  return (sunday && p.sunday) || p.weekday;
}

// Assumption: the police gave each road green time in proportion to its traffic.
// So each movement's demand = load x the capacity its green time provides.
export function demandFor(J, plan, load, mix = PUNE_MIX, perApproachScale = {}) {
  const cycle = plan.reduce((a, b) => a + b, 0);
  const avgPcu = mix.car * 1 + mix.motorbike * 0.4 + mix.bus * 2.5 + mix.truck * 2.5;
  const demand = {};
  for (const [id, m] of Object.entries(J.moves)) {
    let g = 0;
    J.phases.forEach((p, i) => {
      if (p.moves.includes(id)) g += Math.max(0, plan[i] - 2 - 2);
    });
    const capPcuPerSec = (SAT[m.turn] * g) / cycle;
    const scale = perApproachScale[m.approach] ?? 1;
    demand[id] = (load * scale * capPcuPerSec) / avgPcu; // vehicles per second
  }
  return demand;
}

export async function loadTimings(base = ".") {
  if (typeof window === "undefined") {
    const fs = await import("node:fs");
    return JSON.parse(fs.readFileSync(new URL("../data/bengaluru/timings.json", import.meta.url)));
  }
  const r = await fetch(`${base}/data/bengaluru/timings.json`);
  return r.json();
}

export function junctionById(data, id) {
  const j = data.junctions.find((x) => x.id === id);
  return { raw: j, J: buildJunction(j) };
}

// Presets used in the video.
export const PRESETS = {
  emptyRoad: {
    label: "Empty road",
    note: "Only BDA Junction road has traffic. Morning plan.",
    slot: 1,
    level: "quiet",
    jumpRate: 0,
    scale: { A: 0, B: 0, C: 0, D: 1.5 },
  },
  jumpers: {
    label: "Signal jumpers",
    note: "Rush traffic, 15% of drivers jump red if they wait long (assumed).",
    slot: 1,
    level: "rush",
    jumpRate: 0.15,
    scale: {},
  },
};
