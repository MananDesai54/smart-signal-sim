// Draws one junction on a canvas, top-down. World units are metres; north is up.
import { VEHICLES } from "./sim.js";

const LW = 3.2; // lane width
const H = 3 * LW; // half size of the junction box
const R = 46; // metres from centre to canvas edge
const LANE_X = { L: -2.5 * LW, S: -1.5 * LW, R: -0.5 * LW }; // inbound, curb lane first (left-hand traffic)
const EXIT_X = { L: 2.5 * LW, S: 1.5 * LW, R: 0.5 * LW };
const THETA = { S: 0, W: Math.PI / 2, N: Math.PI, E: (3 * Math.PI) / 2 };
const SPEED = 9; // m/s through the box

export const COLORS = {
  bg: "#0d1117",
  ground: "#141a21",
  road: "#262c34",
  box: "#2b323b",
  mark: "#59626e",
  stop: "#c9d1d9",
  text: "#e6edf3",
  dim: "#8b949e",
  green: "#3ddc84",
  red: "#ff4d5e",
  amber: "#ffb020",
  motorbike: "#ffd166",
  car: "#6cb8ff",
  bus: "#ff9b6a",
  truck: "#c3a6ff",
};

function rot([x, y], th) {
  const c = Math.cos(th),
    s = Math.sin(th);
  return [x * c - y * s, x * s + y * c];
}
const local = (side, x, y) => rot([x, y], THETA[side]);

function pathFor(move) {
  const p0 = local(move.side, LANE_X[move.turn], H);
  const p2 = local(move.exit, EXIT_X[move.turn], H);
  const h0 = rot([0, -1], THETA[move.side]);
  const h2 = rot([0, 1], THETA[move.exit]);
  // control point: where the entry line meets the exit line
  const det = h0[0] * -h2[1] - h0[1] * -h2[0];
  let c;
  if (Math.abs(det) < 1e-6) c = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
  else {
    const dx = p2[0] - p0[0],
      dy = p2[1] - p0[1];
    const s = (dx * -h2[1] - dy * -h2[0]) / det;
    c = [p0[0] + h0[0] * s, p0[1] + h0[1] * s];
  }
  const len = Math.hypot(c[0] - p0[0], c[1] - p0[1]) + Math.hypot(p2[0] - c[0], p2[1] - c[1]);
  return { p0, c, p2, h2, len };
}

function along(path, d) {
  if (d < path.len) {
    const u = d / path.len;
    const a = (1 - u) * (1 - u),
      b = 2 * (1 - u) * u,
      e = u * u;
    const x = a * path.p0[0] + b * path.c[0] + e * path.p2[0];
    const y = a * path.p0[1] + b * path.c[1] + e * path.p2[1];
    const tx = 2 * (1 - u) * (path.c[0] - path.p0[0]) + 2 * u * (path.p2[0] - path.c[0]);
    const ty = 2 * (1 - u) * (path.c[1] - path.p0[1]) + 2 * u * (path.p2[1] - path.c[1]);
    return [x, y, Math.atan2(ty, tx)];
  }
  const k = d - path.len;
  return [path.p2[0] + path.h2[0] * k, path.p2[1] + path.h2[1] * k, Math.atan2(path.h2[1], path.h2[0])];
}

function drawVehicle(ctx, type, x, y, ang, color, outline) {
  const v = VEHICLES[type];
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  const l = v.len,
    w = v.wid;
  if (type === "motorbike") {
    ctx.beginPath();
    ctx.ellipse(0, 0, l / 2, w / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.roundRect(-l / 2, -w / 2, l, w, 0.5);
    ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(l / 2 - 1.3, -w / 2 + 0.25, 0.7, w - 0.5); // windscreen, front
  }
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  ctx.restore();
}

function drawRoads(ctx, sim) {
  const sides = new Set(Object.values(sim.J.moves).flatMap((m) => [m.side, m.exit]));
  ctx.fillStyle = COLORS.road;
  for (const side of sides) {
    ctx.save();
    ctx.rotate(THETA[side]);
    ctx.fillRect(-H, H, 2 * H, R + 5);
    // centre line (median)
    ctx.strokeStyle = COLORS.mark;
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    ctx.moveTo(-0.15, H + 1);
    ctx.lineTo(-0.15, R + 5);
    ctx.moveTo(0.15, H + 1);
    ctx.lineTo(0.15, R + 5);
    ctx.stroke();
    // lane dashes
    ctx.setLineDash([2.5, 3]);
    ctx.lineWidth = 0.2;
    for (const x of [-2 * LW, -LW, LW, 2 * LW]) {
      ctx.beginPath();
      ctx.moveTo(x, H + 1);
      ctx.lineTo(x, R + 5);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }
  ctx.fillStyle = COLORS.box;
  ctx.fillRect(-H, -H, 2 * H, 2 * H);
}

function drawCrossings(ctx, sim, lit) {
  const sides = new Set(Object.values(sim.J.moves).map((m) => m.side));
  ctx.fillStyle = lit ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.18)";
  for (const side of sides) {
    ctx.save();
    ctx.rotate(THETA[side]);
    for (let x = -H + 0.4; x < H - 0.4; x += 1.2) ctx.fillRect(x, H + 0.6, 0.6, 2.4);
    ctx.restore();
  }
}

export function drawJunction(ctx, sim, size, opts = {}) {
  const { state, J } = sim;
  const t = state.t;
  const k = size / (2 * R);
  ctx.save();
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  ctx.scale(k, k);

  drawRoads(ctx, sim);
  drawCrossings(ctx, sim, state.stage === "ped");

  const green = new Set(state.green);
  // stop lines, coloured per movement
  for (const m of Object.values(J.moves)) {
    ctx.save();
    ctx.rotate(THETA[m.side]);
    ctx.fillStyle = green.has(m.id) ? COLORS.green : state.stage === "clear" ? COLORS.amber : COLORS.red;
    ctx.fillRect(LANE_X[m.turn] - LW / 2 + 0.2, H + 3.3, LW - 0.4, 0.6);
    // turn arrow painted on the lane
    ctx.translate(LANE_X[m.turn], H + 7);
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(0, -0.5);
    if (m.turn === "L") ctx.quadraticCurveTo(0, -1.5, -1.2, -1.5);
    else if (m.turn === "R") ctx.quadraticCurveTo(0, -1.5, 1.2, -1.5);
    else ctx.lineTo(0, -1.8);
    ctx.stroke();
    ctx.restore();
  }

  // queues
  for (const m of Object.values(J.moves)) {
    const q = state.queues[m.id];
    let s = 4.4; // metres behind the box edge (stop line is at about 3.6)
    let bikeSlot = 0;
    const maxS = R + 4 - H;
    let hidden = 0;
    for (const v of q) {
      const vt = VEHICLES[v.type];
      let lat = 0;
      if (v.type === "motorbike") {
        lat = bikeSlot === 0 ? -0.75 : 0.75;
      }
      const pos = s + vt.len / 2;
      if (pos > maxS) {
        hidden++;
        continue;
      }
      const [x, y] = local(m.side, LANE_X[m.turn] + lat, H + pos);
      const ang = THETA[m.side] - Math.PI / 2;
      drawVehicle(ctx, v.type, x, y, ang, COLORS[v.type]);
      if (v.type === "motorbike") {
        bikeSlot ^= 1;
        if (bikeSlot === 0) s += vt.len + 0.5;
      } else {
        if (bikeSlot === 1) s += 2.5;
        bikeSlot = 0;
        s += vt.len + 0.9;
      }
    }
    if (hidden) {
      const [x, y] = local(m.side, LANE_X[m.turn], R - (m.turn === "S" ? 2 : 4.6));
      ctx.save();
      ctx.fillStyle = COLORS.text;
      ctx.font = "bold 1.9px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`+${hidden}`, x, y);
      ctx.restore();
    }
  }

  // vehicles crossing
  for (const tr of state.transit) {
    const path = pathFor(J.moves[tr.move]);
    const d = (t - tr.t0) * SPEED;
    const [x, y, a] = along(path, d);
    if (Math.abs(x) > R + 6 || Math.abs(y) > R + 6) continue;
    drawVehicle(ctx, tr.v.type, x, y, a, tr.jumped ? COLORS.red : COLORS[tr.v.type], tr.jumped ? "#fff" : null);
  }
  // vehicles stuck in the box
  for (const st of state.stuck) {
    const path = pathFor(J.moves[st.move]);
    const [x, y, a] = along(path, path.len * 0.5);
    drawVehicle(ctx, st.v.type, x, y, a, COLORS.red, "#fff");
  }
  // fines: a tag rises from the stop line where someone jumped
  for (const e of state.events) {
    const m = J.moves[e.move];
    const age = t - e.t;
    if (age < 0 || age > 4) continue;
    const [x, y] = local(m.side, LANE_X[m.turn], H + 2 + age * 1.2);
    const text = e.via === "fastag" ? "₹ FINE · FASTag" : "₹ FINE · plate camera";
    ctx.save();
    ctx.globalAlpha = age < 3 ? 1 : 1 - (age - 3);
    ctx.font = "bold 2.3px system-ui";
    const w = ctx.measureText(text).width + 2;
    ctx.fillStyle = e.via === "fastag" ? "#ff4d5e" : "#ff8a3d";
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 1.9, w, 3.8, 1.9);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 0.1);
    ctx.restore();
  }

  if (state.blockedUntil > t) {
    ctx.fillStyle = "rgba(255,77,94,0.18)";
    ctx.fillRect(-H, -H, 2 * H, 2 * H);
    ctx.fillStyle = COLORS.red;
    ctx.font = "bold 2.6px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(opts.lockedLabel ?? "LOCKED", 0, -H + 3);
  }

  // road ahead full (the jammed exit), drawn on that road's outgoing side
  const jam = sim.cfg.downstreamJam;
  if (jam && state.exits[jam.side] >= jam.cap) {
    const [x, y] = local(jam.side, 1.5 * LW, H + 14);
    ctx.save();
    ctx.font = "bold 2.3px system-ui";
    const text = "ROAD AHEAD FULL";
    const w = ctx.measureText(text).width + 2.4;
    ctx.fillStyle = COLORS.red;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 1.9, w, 3.8, 1.9);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 0.1);
    ctx.restore();
  }

  // optional: camera count badges per road (what the smart signal "sees")
  if (opts.countBadges) {
    const counts = {};
    for (const m of Object.values(J.moves)) counts[m.side] = (counts[m.side] ?? 0) + state.queues[m.id].length;
    for (const [side, n] of Object.entries(counts)) {
      const [x, y] = local(side, -1.5 * LW, H + 11);
      ctx.save();
      ctx.font = "bold 2.6px system-ui";
      const text = `CAM · ${n}`;
      const w = ctx.measureText(text).width + 2.6;
      ctx.fillStyle = "rgba(13,17,23,0.85)";
      ctx.strokeStyle = COLORS.green;
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - 2.1, w, 4.2, 1);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = COLORS.green;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y + 0.1);
      ctx.restore();
    }
  }

  // labels: road name + how long the front vehicle has waited at red
  const waits = sim.headWaits();
  const approachSides = {};
  for (const m of Object.values(J.moves)) approachSides[m.approach] = m.side;
  for (const [ap, side] of Object.entries(approachSides)) {
    const [x, y] = local(side, -H - 7.5, R - 9);
    const name = J.approaches[ap].name;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = COLORS.dim;
    ctx.font = "2.1px system-ui";
    ctx.fillText(name, x, y - 2.6);
    const w = waits[ap];
    if (w != null && w >= 1) {
      const mm = Math.floor(w / 60),
        ss = Math.floor(w % 60);
      ctx.fillStyle = w >= 90 ? COLORS.red : w >= 45 ? COLORS.amber : COLORS.text;
      ctx.font = "bold 3.4px ui-monospace, Menlo, monospace";
      ctx.fillText(`${mm}:${String(ss).padStart(2, "0")}`, x, y + 1);
    }
    ctx.restore();
  }
  ctx.restore();
}
