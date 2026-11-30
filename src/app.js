import { createSim } from "./sim.js";
import { drawJunction } from "./render.js";
import { loadTimings, junctionById, planFor, demandFor, LEVELS, PUNE_MIX } from "./scenario.js";

const REPO_URL = "https://github.com/MananDesai54/smart-signal-sim";
const JAM = { side: "N", cap: 25, rate: 1.2, green: 40, red: 50 };
const PRESETS = {
  emptyRoad: { slot: 1, day: "weekday", level: "quiet", jump: 0, scale: { A: 0, B: 0, C: 0, D: 1.5 }, jam: null },
  jumpers: { slot: 1, day: "weekday", level: "normal", jump: 15, scale: {}, jam: null },
  jammed: { slot: 1, day: "weekday", level: "normal", jump: 0, scale: {}, jam: JAM },
};

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
if (params.get("clean")) document.body.classList.add("clean");
// ?view=fixed or ?view=smart shows one junction only (for recording 9:16 video)
if (params.get("view") === "fixed") document.getElementById("panel-smart").hidden = true;
if (params.get("view") === "smart") document.getElementById("panel-fixed").hidden = true;
$("repo-link").href = REPO_URL;

const data = await loadTimings(".");
const { raw, J } = junctionById(data, "water-tank");

for (const [i, p] of raw.plans.entries()) $("slot").add(new Option(`${p.from} to ${p.to}`, i));
for (const [k, l] of Object.entries(LEVELS)) $("level").add(new Option(l.label, k));
$("slot").value = "1";
$("level").value = "normal";

let current = { scale: {}, jam: null };
let paused = false;
if (window.matchMedia("(max-width: 760px)").matches) $("settings").open = false;
let sims = null;
let acc = 0;

function settings() {
  const slot = Number($("slot").value);
  const sunday = $("day").value === "sunday";
  return {
    slot,
    sunday,
    plan: planFor(raw, slot, sunday),
    level: $("level").value,
    jumpRate: Number($("jump").value) / 100,
    speed: Number($("speed").value),
  };
}

function start() {
  const s = settings();
  const demand = demandFor(J, s.plan, LEVELS[s.level].load, PUNE_MIX, current.scale);
  const seed = Number(params.get("seed") ?? Math.floor(Math.random() * 1e6));
  const base = { junction: J, plan: s.plan, demand, mix: PUNE_MIX, jumpRate: s.jumpRate, seed, warmup: 0, downstreamJam: current.jam };
  sims = { fixed: createSim({ ...base, mode: "fixed" }), smart: createSim({ ...base, mode: "smart" }) };
  $("unplug").classList.remove("off");
  $("unplug").textContent = "Unplug AI";
  acc = 0;
  for (const b of document.querySelectorAll("[data-preset]")) b.classList.remove("active");
}

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  $("slot").value = String(p.slot);
  $("day").value = p.day;
  $("level").value = p.level;
  $("jump").value = String(p.jump);
  $("jumpOut").textContent = `${p.jump}%`;
  current = { scale: p.scale, jam: p.jam };
  start();
  document.querySelector(`[data-preset="${name}"]`)?.classList.add("active");
}

for (const b of document.querySelectorAll("[data-preset]")) b.addEventListener("click", () => applyPreset(b.dataset.preset));
for (const id of ["slot", "day", "level"])
  $(id).addEventListener("change", () => {
    current = { scale: {}, jam: null };
    start();
  });
$("jump").addEventListener("input", () => {
  $("jumpOut").textContent = `${$("jump").value}%`;
});
$("jump").addEventListener("change", start);
$("restart").addEventListener("click", start);
$("play").addEventListener("click", () => {
  paused = !paused;
  $("play").textContent = paused ? "▶" : "❚❚";
  $("play").setAttribute("aria-label", paused ? "Play" : "Pause");
});
$("unplug").addEventListener("click", () => {
  const st = sims.smart.state;
  st.aiOn = !st.aiOn;
  $("unplug").classList.toggle("off", !st.aiOn);
  $("unplug").textContent = st.aiOn ? "Unplug AI" : "AI unplugged: fixed timer";
});

if (params.get("speed")) $("speed").value = params.get("speed");
if (params.get("preset")) applyPreset(params.get("preset"));
else start();

// ---------- drawing ----------
const canvases = { fixed: $("cv-fixed"), smart: $("cv-smart") };
function fit(cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth;
  if (cv.width !== Math.round(w * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(w * dpr);
  }
  return cv.width;
}

function fmt(sec) {
  const m = Math.floor(sec / 60),
    s = Math.round(sec % 60);
  return m ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}

function phaseStrip(el, sim) {
  const { state, J, cfg } = sim;
  const parts = J.phases.map((p, i) => {
    const on = state.phase === i && state.stage !== "clear";
    const label = p.pedestrian ? "Walk" : `P${i + 1}`;
    let extra = `${cfg.plan[i]}s`;
    if (on) {
      const fixedLike = cfg.mode === "fixed" || !state.aiOn;
      extra = fixedLike ? `${Math.max(0, Math.ceil(state.phaseStart + cfg.plan[i] - state.t))}s left` : `${Math.floor(state.t - state.phaseStart)}s`;
    }
    return `<span class="${on ? "on" : ""}">${label} · ${extra}</span>`;
  });
  const html = parts.join("");
  if (el.__html !== html) {
    el.innerHTML = html;
    el.__html = html;
  }
}

function stats(el, sim) {
  const m = sim.metrics();
  el.innerHTML = [
    ["Average wait", fmt(m.avgWait), "big"],
    ["Longest wait", fmt(m.maxWait), ""],
    ["Time lost at red, other road empty", fmt(sim.state.m.emptyRedTime), ""],
    ["Jumped red", `${m.jumps}`, ""],
    ["Fined: FASTag / camera", `${m.finesFastag} / ${m.finesCamera}`, ""],
    ["Junction locked", fmt(m.blockedMinutes * 60), ""],
  ]
    .map(([k, v, c]) => `<div><dt>${k}</dt><dd class="${c}">${v}</dd></div>`)
    .join("");
}

function clockText(sec) {
  const h = Math.floor(sec / 3600),
    m = Math.floor((sec % 3600) / 60),
    s = Math.floor(sec % 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function scoreboard() {
  const f = sims.fixed.metrics(),
    s = sims.smart.metrics();
  $("clock").textContent = clockText(sims.fixed.state.t);
  if (f.served < 5 || s.served < 5) {
    for (const id of ["score-fixed", "score-smart", "score-saving"]) $(id).textContent = "…";
    return;
  }
  $("score-fixed").textContent = fmt(f.avgWait);
  $("score-smart").textContent = fmt(s.avgWait);
  const saved = f.avgWait > 0 ? Math.round((1 - s.avgWait / f.avgWait) * 100) : 0;
  $("score-saving").textContent = saved > 0 ? `${saved}%` : "≈ same";
}

let last = performance.now();
let lastStats = 0;
function frame(now) {
  const dtReal = Math.min(0.1, (now - last) / 1000);
  last = now;
  const speed = Number($("speed").value);
  if (!paused) acc += dtReal * speed;
  const STEP = 0.25;
  while (acc >= STEP) {
    sims.fixed.step(STEP);
    sims.smart.step(STEP);
    acc -= STEP;
  }
  for (const k of ["fixed", "smart"]) {
    const cv = canvases[k];
    const size = fit(cv);
    drawJunction(cv.getContext("2d"), sims[k], size);
  }
  phaseStrip($("phase-fixed"), sims.fixed);
  phaseStrip($("phase-smart"), sims.smart);
  if (now - lastStats > 200) {
    lastStats = now;
    stats($("stats-fixed"), sims.fixed);
    stats($("stats-smart"), sims.smart);
    scoreboard();
  }
  requestAnimationFrame(frame);
}
window.__sim = { get sims() { return sims; }, pause: (p = true) => { paused = p; } }; // for recording scripts
requestAnimationFrame(frame);
