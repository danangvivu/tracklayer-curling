// TRACKLAYER — every sweep lays a slick rail the next stones ride.
// Canvas game: tournament ladder vs 12 skips, quick match, 2-player,
// 36 trick shots. Physics/rules live in engine.js, content in data.js.
import { RIVALS, SHEETS, STONE_SETS, TRICK_SHOTS, SCALE_STRIP, END_MEDALS, TRICK_STARS_TOTAL } from "./data.js";
import {
  HOUSE_X, HOUSE_R, HOG_X, SIDE_Y, STONE_R, HACK_X,
  newEnd, step, anyMoving, settle, scoreEnd, aiChoose, predictPath, forecastSweepChoice, mulberry, distToButton,
} from "./engine.js";

const W = 1280, H = 720;
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const params = new URLSearchParams(location.search);
const rng = mulberry(Number(params.get("seed") || 7));

// ---------- persistent progress ----------
const save = JSON.parse(localStorage.getItem("tracklayer") || "{}");
save.unlocked ??= 0; save.trickStars ??= {}; save.stoneSet ??= 0; save.wins ??= 0; save.endMedals ??= {};
const persist = () => localStorage.setItem("tracklayer", JSON.stringify(save));

// ---------- audio (generated, no files) ----------
let AC = null, sweepGain = null;
function audio() {
  if (AC) return AC;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const len = AC.sampleRate * 1.5, buf = AC.createBuffer(1, len, AC.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const filt = AC.createBiquadFilter(); filt.type = "bandpass"; filt.frequency.value = 900;
    sweepGain = AC.createGain(); sweepGain.gain.value = 0;
    src.connect(filt).connect(sweepGain).connect(AC.destination); src.start();
  } catch { AC = null; }
  return AC;
}
function tone(freq, dur, type = "sine", vol = 0.12, slide = 0) {
  if (!audio()) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), AC.currentTime + dur);
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
  o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}
const clack = (p) => { tone(180 + p * 60, 0.09, "square", Math.min(0.2, 0.05 + p * 0.05), -120); tone(2400, 0.05, "triangle", 0.05); };
const chime = () => [660, 880, 1320].forEach((f, i) => setTimeout(() => tone(f, 0.35, "sine", 0.1), i * 110));

// ---------- coordinate mapping (broadcast broken scale: house end expanded) ----------
const X = (x) => (x < 16 ? 36 + x * 33 : 564 + (x - 16) * 57);
const Y = (y) => 378 + y * 57;
const invX = (px) => (px < 564 ? (px - 36) / 33 : 16 + (px - 564) / 57);
const invY = (py) => (py - 378) / 57;

// ---------- game state ----------
const G = {
  screen: "menu",           // menu | ladder | tricks | match | help
  mode: "ladder", rivalIdx: 0, sheetIdx: 0,
  end: newEnd(), endNum: 1, endsTotal: 6, scores: [0, 0], endScores: [],
  hammer: 0, turn: 1, stonesEach: 4, phase: "aim", // aim|sliding|aiWait|endSummary|matchOver|trickDone
  aim: { angle: 0.01, power: 5.9, spin: 1 }, prediction: null, forecast: null,
  delivered: null, sweepLevel: 0, sweepFn: null, slideT: 0, hits: 0,
  message: "", messageT: 0, trick: null, trickStonesLeft: 0,
  particles: [], buttons: [], mouse: { x: 0, y: 0, down: false, lastX: 0, lastY: 0, speed: 0 },
  drag: null, time: 0, shot: params.get("shot"),
};
const rival = () => RIVALS[G.rivalIdx];
const sheet = () => SHEETS[G.sheetIdx];
const teamName = (t) => (G.mode === "2p" ? (t === 0 ? "RED" : "GOLD") : t === 0 ? "YOU" : rival().name.split(" ").slice(-1)[0].toUpperCase());
const isHumanTurn = () => G.mode === "2p" || G.mode === "trick" || G.turn === 0;

function say(msg) { G.message = msg; G.messageT = 3.2; statusEl.textContent = msg; }

function startMatch(mode, rivalIdx = 0, trick = null) {
  G.mode = mode; G.rivalIdx = rivalIdx; G.trick = trick;
  G.sheetIdx = mode === "trick" ? trick.sheet : rivalIdx % SHEETS.length;
  G.endsTotal = mode === "trick" ? 1 : 6;
  G.scores = [0, 0]; G.endScores = []; G.endNum = 1; G.hammer = mode === "trick" ? 0 : 1;
  G.screen = "match";
  startEnd();
  if (mode === "trick") say(`${trick.name}: ${trick.goalText}. Sweep to lay a rail — but it stays for nobody.`);
  else say(`End 1 vs ${rival().name} (${rival().style}). ${teamName(1 - G.hammer)} throws first, ${teamName(G.hammer)} has hammer.`);
}

function startEnd() {
  G.end = newEnd();
  G.turn = G.mode === "trick" ? 0 : 1 - G.hammer;
  G.phase = "aim"; G.delivered = null; G.prediction = null; G.forecast = null;
  G.aim = { angle: 0.01, power: 5.9, spin: 1 };
  if (G.mode === "trick") {
    for (const s of G.trick.stones) G.end.stones.push({ team: s.team, x: s.x, y: s.y, vx: 0, vy: 0, spin: 0 });
    G.trickStonesLeft = G.trick.playerStones;
  }
  maybeAi();
}

function stonesLeft(team) {
  if (G.mode === "trick") return team === 0 ? G.trickStonesLeft : 0;
  return G.stonesEach - G.end.thrown[team];
}

function throwStone(angle, power, spin, sweepFn = null) {
  const stone = {
    team: G.turn, x: HACK_X, y: 0, spin,
    vx: Math.cos(angle) * power, vy: Math.sin(angle) * power, onRail: false,
  };
  for (const s of G.end.stones) s.rodeRail = false;
  G.end.stones.push(stone);
  G.end.thrown[G.turn]++;
  if (G.mode === "trick") G.trickStonesLeft--;
  G.delivered = stone; G.sweepFn = sweepFn; G.slideT = 0; G.hits = 0;
  G.phase = "sliding"; G.prediction = null; G.forecast = null;
  tone(320, 0.18, "sine", 0.06, 160);
}

function maybeAi() {
  if (G.screen !== "match" || G.phase !== "aim" || isHumanTurn()) return;
  G.phase = "aiWait";
  setTimeout(() => {
    if (G.phase !== "aiWait") return;
    const shot = aiChoose(G.end, sheet(), G.turn, rival(), rng);
    say(`${rival().name}: ${shot.kind}${shot.sweepMode ? " + sweep (lays a rail)" : ", no sweep — no rail"}.`);
    throwStone(shot.angle, shot.power, shot.spin, shot.sweepPlan);
  }, G.shot ? 999999 : 850);
}

function finishDelivery() {
  if (G.hits > 0) G.delivered.touched = true;
  settle(G.end, G.delivered);
  const sc = scoreEnd(G.end);
  const left0 = stonesLeft(0), left1 = stonesLeft(1);
  if (G.mode === "trick") {
    if (G.trickStonesLeft > 0) { G.phase = "aim"; G.turn = 0; return; }
    const ok = trickSuccess();
    if (ok) { save.trickStars[G.trick.id] = Math.max(save.trickStars[G.trick.id] || 0, sc.points >= 2 ? 3 : 2); persist(); chime(); }
    G.phase = "trickDone";
    say(ok ? `Trick shot made — ${G.trick.name}.` : `Missed. ${G.trick.goalText} — try painting the rail earlier.`);
    return;
  }
  if (left0 + left1 > 0) {
    G.turn = 1 - G.turn;
    if (stonesLeft(G.turn) === 0) G.turn = 1 - G.turn;
    G.phase = "aim";
    G.aim = { angle: 0.01, power: 5.9, spin: G.aim.spin };
    say(sc.team === -1 ? "House empty. Next stone." :
      `${teamName(sc.team)} sitting ${sc.points}. ${teamName(G.turn)} to throw${stonesLeft(G.turn) === 1 && G.turn === G.hammer ? " — HAMMER stone" : ""}.`);
    maybeAi();
    return;
  }
  // End complete.
  G.endScores.push({ end: G.endNum, team: sc.team, points: sc.points, rail: [...G.end.railMetres], rides: [...G.end.railRides] });
  if (sc.team === 0 && G.mode === "ladder") { save.endMedals[`${G.rivalIdx}-${G.endNum}`] = 1; persist(); }
  if (sc.team !== -1) G.scores[sc.team] += sc.points;
  if (sc.team !== -1) G.hammer = 1 - sc.team; // blank end: hammer stays
  G.phase = G.endNum >= G.endsTotal ? "matchOver" : "endSummary";
  if (G.phase === "matchOver") {
    const won = G.scores[0] > G.scores[1];
    if (won && G.mode === "ladder") {
      save.wins++;
      if (G.rivalIdx >= save.unlocked && save.unlocked < RIVALS.length - 1) save.unlocked = G.rivalIdx + 1;
      if (G.rivalIdx === RIVALS.length - 1) save.stoneSet = STONE_SETS.length - 1;
      persist();
    }
    if (won) chime();
    say(won ? `You win ${G.scores[0]}–${G.scores[1]}. ${rival().quote}` : `${rival().name} wins ${G.scores[1]}–${G.scores[0]}. "${rival().quote}"`);
  } else {
    say(sc.team === -1 ? "Blank end — hammer stays." : `${teamName(sc.team)} scores ${sc.points}. Hammer to ${teamName(G.hammer)}.`);
    if (sc.points >= 2) chime();
  }
}

function trickSuccess() {
  const sc = scoreEnd(G.end);
  switch (G.trick.goal) {
    case "button": return sc.team === 0;
    case "score2": return sc.team === 0 && sc.points >= 2;
    case "draw": return G.end.stones.some((s) => s.team === 0 && !s.out && distToButton(s) <= HOUSE_R + STONE_R);
    case "remove": return !G.end.stones.some((s) => s.team === 1 && !s.out && distToButton(s) <= HOUSE_R + STONE_R);
    default: return false;
  }
}

// ---------- update ----------
function update(dt) {
  G.time += dt;
  if (G.messageT > 0) G.messageT -= dt;
  G.particles = G.particles.filter((p) => (p.life -= dt) > 0);
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; }
  if (G.phase === "sliding" && G.delivered) {
    G.slideT += dt;
    let sweep = 0;
    if (G.sweepFn) sweep = G.sweepFn(G.slideT, G.delivered);
    else {
      const want = (G.mouse.down || keys.has(" ")) ? Math.min(1, 0.35 + G.mouse.speed / 900) : 0;
      G.sweepLevel += (want - G.sweepLevel) * Math.min(1, dt * 7);
      sweep = G.sweepLevel;
    }
    if (sweepGain) sweepGain.gain.value = sweep * 0.16;
    const steps = Math.max(1, Math.round(dt * 120));
    for (let i = 0; i < steps; i++) {
      const ev = step(G.end, sheet(), 1 / 120, sweep, G.delivered);
      for (const e of ev) {
        if (e.type === "hit") { G.hits++; clack(e.power); burst(e.x, e.y, "#ffffff", 8); }
        if (e.type === "rail") { say(`${teamName(e.team)} rides the rail!`); burst(e.x, e.y, "#fbbf24", 12); tone(520, 0.2, "triangle", 0.08, 240); }
        if (e.type === "out") say("Stone out of play.");
      }
    }
    if (sweep > 0.05 && G.delivered && !G.delivered.out) burst(G.delivered.x + 0.3, G.delivered.y, "#bae6fd", 2);
    if (!anyMoving(G.end) && G.slideT > 0.4) {
      if (sweepGain) sweepGain.gain.value = 0;
      G.sweepLevel = 0;
      finishDelivery();
    }
  } else if (sweepGain) sweepGain.gain.value = 0;
  G.mouse.speed *= 0.8;
}

function burst(x, y, colour, n) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, sp = 0.4 + rng() * 1.2;
    G.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + rng() * 0.4, colour });
  }
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size = 20, colour = "#0f172a", align = "left", weight = 700) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = "middle"; ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
}
function button(x, y, w, h, label, fn, opts = {}) {
  const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
  ctx.fillStyle = opts.disabled ? "#cbd5e1" : hover ? "#f59e0b" : opts.primary ? "#b45309" : "#1e3a5f";
  rr(x, y, w, h, 12); ctx.fill();
  text(label, x + w / 2, y + h / 2 + 1, opts.size || 21, "#ffffff", "center", 800);
  if (!opts.disabled) G.buttons.push({ x, y, w, h, fn });
}
function scaleStrip() {
  ctx.fillStyle = "#0f172a"; ctx.fillRect(0, H - 34, W, 34);
  text(SCALE_STRIP, W / 2, H - 17, 17, "#fbbf24", "center", 800);
}

function drawSheet() {
  const sh = sheet();
  const grad = ctx.createLinearGradient(0, 190, 0, 566);
  grad.addColorStop(0, sh.ice); grad.addColorStop(1, "#ffffff");
  ctx.fillStyle = "#94a3b8"; rr(18, 182, W - 36, 392, 26); ctx.fill();
  ctx.fillStyle = grad; rr(26, 190, W - 52, 376, 20); ctx.fill();
  // pebbled ice
  ctx.fillStyle = "rgba(100,140,180,0.18)";
  const pr = mulberry(42);
  for (let i = 0; i < 260; i++) { ctx.beginPath(); ctx.arc(40 + pr() * (W - 80), 200 + pr() * 356, 1.6, 0, 7); ctx.fill(); }
  // centre line + hog + back lines
  ctx.strokeStyle = "rgba(30,58,95,0.35)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(X(0.4), Y(0)); ctx.lineTo(X(27.2), Y(0)); ctx.stroke();
  ctx.strokeStyle = "#dc2626"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(X(HOG_X), Y(-SIDE_Y)); ctx.lineTo(X(HOG_X), Y(SIDE_Y)); ctx.stroke();
  text("HOG LINE", X(HOG_X) + 44, Y(SIDE_Y) + 16, 13, "#dc2626", "left", 800);
  ctx.strokeStyle = "rgba(30,58,95,0.5)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(X(26.4), Y(-SIDE_Y)); ctx.lineTo(X(26.4), Y(SIDE_Y)); ctx.stroke();
  // house rings (ellipse under broken scale, near-circular at the house)
  const hx = X(HOUSE_X), hy = Y(0);
  const rings = [[HOUSE_R, "#2563eb"], [1.22, "#ffffff"], [0.61, "#dc2626"], [0.2, "#ffffff"]];
  for (const [r, c] of rings) {
    ctx.fillStyle = c; ctx.beginPath();
    ctx.ellipse(hx, hy, r * 57, r * 57, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(15,23,42,0.25)"; ctx.lineWidth = 1.5; ctx.stroke();
  }
  // hack
  ctx.fillStyle = "#334155"; rr(X(HACK_X) - 16, Y(0) - 26, 10, 52, 4); ctx.fill();
  text(sheet().name.toUpperCase() + " SHEET", 44, 214, 15, sh.trim, "left", 800);
  text(sheet().note, 44, 236, 14, "#475569", "left", 600);
  // painted ice ads + distance markers fill the sheet like a real rink
  ctx.save(); ctx.globalAlpha = 0.13;
  text("TRACKLAYER", 330, 300, 54, sh.trim, "center", 900);
  text("PAINT THE LANE", 330, 470, 34, sh.trim, "center", 900);
  ctx.restore();
  // arena dressing: sheen bands, banner flags along both boards, crowd dots
  ctx.save(); ctx.globalAlpha = 0.07; ctx.fillStyle = "#ffffff";
  for (const bx of [180, 520, 860]) { ctx.beginPath(); ctx.moveTo(bx, 566); ctx.lineTo(bx + 150, 190); ctx.lineTo(bx + 260, 190); ctx.lineTo(bx + 110, 566); ctx.closePath(); ctx.fill(); }
  ctx.restore();
  const flagCols = ["#e23b3b", "#f6c453", "#2563eb", "#0e9594", "#7c3aed", "#db2777"];
  for (let i = 0; i < 30; i++) {
    const fx = 48 + i * 41;
    ctx.fillStyle = flagCols[i % flagCols.length];
    ctx.beginPath(); ctx.moveTo(fx, 192); ctx.lineTo(fx + 30, 192); ctx.lineTo(fx + 15, 214); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(fx, 564); ctx.lineTo(fx + 30, 564); ctx.lineTo(fx + 15, 542); ctx.closePath(); ctx.fill();
  }
  const cr = mulberry(99);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = flagCols[i % flagCols.length]; ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.arc(36 + cr() * (W - 72), i % 2 ? 200 + cr() * 8 : 548 + cr() * 8, 3.2, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "rgba(30,58,95,0.45)";
  for (const m of [10, 20]) {
    ctx.fillRect(X(m), Y(-SIDE_Y), 2, 14); ctx.fillRect(X(m), Y(SIDE_Y) - 14, 2, 14);
    text(m + "m", X(m), Y(SIDE_Y) + 16, 13, "#64748b", "center", 700);
  }
  // rail legend, top-right of the ice
  ctx.fillStyle = "rgba(255,247,237,0.92)"; rr(872, 202, 368, 40, 10); ctx.fill();
  ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 8; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(892, 222); ctx.lineTo(952, 222); ctx.stroke();
  text("= RAIL: stones ride it, both teams", 964, 223, 16, "#92400e", "left", 800);
  // end-by-end mini table, bottom-left of the ice
  if (G.endScores.length) {
    ctx.fillStyle = "rgba(15,23,42,0.85)"; rr(40, 466, 300, 88, 12); ctx.fill();
    text("ENDS   " + G.endScores.map((e) => e.end).join("    "), 58, 486, 15, "#93c5fd", "left", 800);
    text(teamName(0).slice(0, 4) + "    " + G.endScores.map((e) => (e.team === 0 ? e.points : "·")).join("    "), 58, 510, 16, "#ffffff", "left", 800);
    text(teamName(1).slice(0, 4) + "    " + G.endScores.map((e) => (e.team === 1 ? e.points : "·")).join("    "), 58, 534, 16, "#fde68a", "left", 800);
  }
}

function drawRails() {
  // Rails: one glowing lane per contiguous run, amber core, chevrons showing
  // the direction stones get pulled. Both teams' rails look the same on
  // purpose — a rail belongs to nobody.
  const rails = G.end.rails;
  if (!rails.length) return;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const pass of [[26, "rgba(245,158,11,0.20)"], [15, "rgba(251,191,36,0.45)"], [5, "rgba(255,255,255,0.75)"]]) {
    ctx.strokeStyle = pass[1]; ctx.lineWidth = pass[0];
    ctx.beginPath();
    let pen = false, prev = null;
    for (const r of rails) {
      if (r.strength <= 0.05) { pen = false; continue; }
      if (!pen || (prev && Math.hypot(r.x - prev.x, r.y - prev.y) > 1.1)) ctx.moveTo(X(r.x), Y(r.y));
      else ctx.lineTo(X(r.x), Y(r.y));
      pen = true; prev = r;
    }
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(180,83,9,0.9)";
  rails.forEach((r, i) => {
    if (i % 4 !== 0 || r.strength <= 0.05) return;
    const px = X(r.x), py = Y(r.y), a = Math.atan2(r.dy * 57, r.dx * 45);
    ctx.save(); ctx.translate(px, py); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
  });
}

function drawStone(s, rPx = 19) {
  if (s.out) return;
  const set = STONE_SETS[save.stoneSet];
  const colour = s.team === 0 ? set.a : set.b;
  const px = X(s.x), py = Y(s.y);
  ctx.fillStyle = "rgba(15,23,42,0.28)";
  ctx.beginPath(); ctx.ellipse(px + 3, py + 6, rPx, rPx * 0.82, 0, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(px - 6, py - 7, 3, px, py, rPx);
  g.addColorStop(0, "#f8fafc"); g.addColorStop(0.55, "#cbd5e1"); g.addColorStop(1, "#64748b");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, rPx, 0, 7); ctx.fill();
  ctx.strokeStyle = "#334155"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(px, py, rPx * 0.62, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(px, py, rPx * 0.4, -0.4, 2.4); ctx.stroke();
  ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(px, py, 4.5, 0, 7); ctx.fill();
  if (s === G.delivered && G.phase === "sliding") {
    ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(px, py, rPx + 6 + Math.sin(G.time * 8) * 2, 0, 7); ctx.stroke();
  }
}

function drawPerson(px, py, colour, label, broomAngle = 0.7) {
  // Top-down curler: shoulders, head, cap, broom — the people on the sheet.
  ctx.fillStyle = "rgba(15,23,42,0.25)";
  ctx.beginPath(); ctx.ellipse(px + 3, py + 8, 20, 12, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = "#92400e"; ctx.lineWidth = 5; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(px, py);
  ctx.lineTo(px + Math.cos(broomAngle) * 52, py + Math.sin(broomAngle) * 52); ctx.stroke();
  ctx.fillStyle = colour; ctx.beginPath(); ctx.ellipse(px, py, 19, 15, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = "#f2c79b"; ctx.beginPath(); ctx.arc(px, py - 2, 9.5, 0, 7); ctx.fill();
  ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(px, py - 5, 9.5, Math.PI, 0); ctx.fill();
  if (label) {
    ctx.fillStyle = "rgba(15,23,42,0.82)"; rr(px - 52, py + 20, 104, 24, 8); ctx.fill();
    text(label, px, py + 33, 13.5, "#ffffff", "center", 800);
  }
}

function drawBrush() {
  if (G.phase !== "sliding" || !G.delivered || G.delivered.out) return;
  const s = G.delivered, sp = Math.hypot(s.vx, s.vy);
  if (sp < 0.05) return;
  const ux = s.vx / sp, uy = s.vy / sp;
  const bx = X(s.x + ux * 0.55), by = Y(s.y + uy * 0.55);
  const sweep = G.sweepFn ? G.sweepFn(G.slideT, s) : G.sweepLevel;
  const wig = Math.sin(G.time * 26) * (4 + sweep * 10);
  ctx.save(); ctx.translate(bx, by); ctx.rotate(Math.atan2(uy, ux) + Math.PI / 2);
  ctx.strokeStyle = "#92400e"; ctx.lineWidth = 6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(wig, 0); ctx.lineTo(wig + 34, -64); ctx.stroke();
  ctx.fillStyle = sweep > 0.05 ? "#f59e0b" : "#64748b";
  rr(wig - 38, -9, 76, 18, 7); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  for (let i = -24; i <= 24; i += 8) ctx.fillRect(wig + i, 6, 3, 7);
  ctx.restore();
  if (sweep > 0.05) { ctx.fillStyle = "rgba(255,247,237,0.95)"; rr(bx - 78, by - 84, 156, 30, 9); ctx.fill(); text("LAYING RAIL…", bx, by - 68, 16, "#b45309", "center", 900); }
}

function drawHud() {
  ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, W, 96);
  text("TRACKLAYER", 36, 34, 34, "#fbbf24", "left", 900);
  text("every sweep lays a rail the next stones ride", 38, 68, 16, "#cbd5e1", "left", 600);
  const mid = G.mode === "trick"
    ? `${G.trick.name.toUpperCase()} · ${G.trick.goalText}`
    : `END ${Math.min(G.endNum, G.endsTotal)}/${G.endsTotal} · ${teamName(0)} ${G.scores[0]} — ${G.scores[1]} ${teamName(1)}`;
  text(mid, W / 2 + 60, 36, 27, "#ffffff", "center", 900);
  const sub = G.mode === "trick"
    ? `Stones left: ${G.trickStonesLeft} · rail laid ${G.end.railMetres[0].toFixed(1)}m`
    : `HAMMER: ${teamName(G.hammer)} · stones ${stonesLeft(0)}–${stonesLeft(1)} · rail laid ${G.end.railMetres[0].toFixed(1)}m / ${G.end.railMetres[1].toFixed(1)}m · rides ${G.end.railRides[0]}–${G.end.railRides[1]}`;
  text(sub, W / 2 + 60, 68, 17, "#93c5fd", "center", 700);
  // stone pips
  for (let t = 0; t < 2; t++) {
    for (let i = 0; i < G.stonesEach; i++) {
      const px = W - 190 + i * 30, py = 30 + t * 34;
      ctx.globalAlpha = i < stonesLeft(t) ? 1 : 0.18;
      ctx.fillStyle = t === 0 ? STONE_SETS[save.stoneSet].a : STONE_SETS[save.stoneSet].b;
      ctx.beginPath(); ctx.arc(px, py, 11, 0, 7); ctx.fill();
      ctx.strokeStyle = "#e2e8f0"; ctx.lineWidth = 2; ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  text(teamName(0), W - 214, 30, 14, "#e2e8f0", "right", 800);
  text(teamName(1), W - 214, 64, 14, "#e2e8f0", "right", 800);
}

function drawAim() {
  if (G.phase !== "aim" || !isHumanTurn()) return;
  if (!G.prediction) G.prediction = predictPath(G.end, sheet(), G.turn, G.aim.angle, G.aim.power, G.aim.spin);
  ctx.fillStyle = "rgba(15,23,42,0.75)";
  G.prediction.pts.forEach((p, i) => {
    ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), i % 2 ? 3.4 : 4.6, 0, 7); ctx.fill();
  });
  const rest = G.prediction.rest;
  ctx.strokeStyle = "#dc2626"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(X(rest.x), Y(rest.y), 20, 0, 7); ctx.stroke();
  text("no-sweep rest", X(rest.x) - 64, Y(rest.y) - 42, 15, "#dc2626", "center", 800);
  // ghost stone at hack + power meter + decision card
  drawStone({ team: G.turn, x: HACK_X, y: 0 }, 19);
  const px = 44, py = 596;
  ctx.fillStyle = "#0f172a"; rr(px, py, 434, 78, 14); ctx.fill();
  text(`POWER ${G.aim.power.toFixed(1)}  ·  CURL ${G.aim.spin > 0 ? "↷ right" : "↶ left"} (Q/E)`, px + 18, py + 24, 18, "#ffffff", "left", 800);
  ctx.fillStyle = "#334155"; rr(px + 18, py + 42, 394, 16, 8); ctx.fill();
  ctx.fillStyle = "#f59e0b"; rr(px + 18, py + 42, 394 * (G.aim.power - 3.4) / 4.6, 16, 8); ctx.fill();
  // Quantified decision cards: the same throw, forecast both ways by the
  // real engine — rest spot, button distance, and the rail you hand over.
  if (!G.forecast) G.forecast = forecastSweepChoice(G.end, sheet(), G.turn, G.aim.angle, G.aim.power, G.aim.spin);
  const fc = G.forecast, opp = teamName(1 - G.turn);
  const sitTxt = (f) => f.rest.out ? "out of play" : f.sittingTeam === G.turn ? `you sit ${f.sittingPoints}` : f.sittingTeam === -1 ? "house empty" : `${opp} still sits ${f.sittingPoints}`;
  ctx.fillStyle = "#eff6ff"; rr(492, py, 362, 78, 14); ctx.fill();
  ctx.strokeStyle = "#2563eb"; ctx.lineWidth = 2.5; rr(492, py, 362, 78, 14); ctx.stroke();
  text("① NO SWEEP", 512, py + 20, 18, "#1d4ed8", "left", 900);
  text(`rests ${fc.noSweep.buttonDist.toFixed(2)}m from button · ${sitTxt(fc.noSweep)}`, 512, py + 44, 15.5, "#0f172a", "left", 800);
  text("no rail laid — next thrower gets bare ice", 512, py + 65, 15, "#475569", "left", 700);
  ctx.fillStyle = "#fff7ed"; rr(868, py, 368, 78, 14); ctx.fill();
  ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2.5; rr(868, py, 368, 78, 14); ctx.stroke();
  text("② SWEEP HARD (hold + wiggle)", 888, py + 20, 18, "#b45309", "left", 900);
  text(`+${fc.carry.toFixed(1)}m carry · ${fc.sweepHard.buttonDist.toFixed(2)}m out · ${sitTxt(fc.sweepHard)}`, 888, py + 44, 15.5, "#0f172a", "left", 800);
  text(`lays ${fc.sweepHard.railLaid.toFixed(1)}m rail past hog — ${opp} rides it next`, 888, py + 65, 14.5, "#92400e", "left", 800);
  // sweep-hard rest marker on the ice
  ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 3; ctx.setLineDash([5, 4]);
  ctx.beginPath(); ctx.arc(X(fc.sweepHard.rest.x), Y(fc.sweepHard.rest.y), 20, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  text("sweep-hard rest", X(fc.sweepHard.rest.x) + 78, Y(fc.sweepHard.rest.y) + 30, 15, "#b45309", "center", 800);
}

function drawMatch() {
  drawHud(); drawSheet(); drawRails();
  const sc = scoreEnd(G.end);
  for (const s of G.end.stones) drawStone(s);
  if (sc.team !== -1 && G.phase !== "sliding") {
    for (const s of sc.counting) {
      ctx.strokeStyle = "#16a34a"; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), 26, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.fillStyle = "rgba(21,128,61,0.92)"; rr(688, 204, 168, 36, 10); ctx.fill();
    text(`${teamName(sc.team)} sitting ${sc.points}`, 772, 223, 18, "#ffffff", "center", 900);
  }
  // skips calling the shot at the house + sweepers flanking the live stone
  if (G.mode !== "trick") {
    drawPerson(X(26.9), Y(-1.9), STONE_SETS[save.stoneSet].b, teamName(1) + " (skip)", 2.6);
    drawPerson(X(26.9), Y(1.9), STONE_SETS[save.stoneSet].a, teamName(0) + " (skip)", -2.6);
  }
  if (G.phase === "sliding" && G.delivered && !G.delivered.out) {
    const ds = G.delivered, dc = ds.team === 0 ? STONE_SETS[save.stoneSet].a : STONE_SETS[save.stoneSet].b;
    drawPerson(X(ds.x + 0.5), Y(ds.y - 0.85), dc, "", 0.4);
    drawPerson(X(ds.x + 0.5), Y(ds.y + 0.85), dc, "", -0.4);
  }
  drawBrush();
  for (const p of G.particles) {
    ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.colour;
    ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 3.4, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  }
  drawAim();
  if (G.phase === "sliding") {
    const sweep = G.sweepFn ? G.sweepFn(G.slideT, G.delivered) : G.sweepLevel;
    const ds = G.delivered, dsp = ds ? Math.hypot(ds.vx, ds.vy) : 0;
    const stopNoSweep = ds ? ds.x + dsp * dsp / (2 * sheet().friction) : 0;
    const stopSweep = ds ? ds.x + dsp * dsp / (2 * sheet().friction * 0.45) : 0;
    ctx.fillStyle = "#0f172a"; rr(44, 596, 600, 78, 14); ctx.fill();
    text(isHumanTurn() || G.mode === "2p" ? "HOLD mouse / SPACE + wiggle to sweep — painting rail" : `${rival().name} sweeps — that rail outlives this stone`, 64, 618, 18, "#ffffff", "left", 800);
    ctx.fillStyle = "#334155"; rr(64, 636, 560, 14, 7); ctx.fill();
    ctx.fillStyle = "#f59e0b"; rr(64, 636, 560 * Math.min(1, sweep), 14, 7); ctx.fill();
    text(`speed ${dsp.toFixed(1)} m/s · rail on ice ${(G.end.railMetres[0] + G.end.railMetres[1]).toFixed(1)}m · rides ${G.end.railRides[0] + G.end.railRides[1]}`, 64, 663, 15.5, "#93c5fd", "left", 700);
    ctx.fillStyle = "#eff6ff"; rr(660, 596, 276, 78, 14); ctx.fill();
    ctx.strokeStyle = "#2563eb"; ctx.lineWidth = 2.5; rr(660, 596, 276, 78, 14); ctx.stroke();
    text("STOP SWEEPING", 678, 618, 17, "#1d4ed8", "left", 900);
    text(`dies ~${Math.abs(stopNoSweep - HOUSE_X).toFixed(1)}m from button`, 678, 642, 16, "#0f172a", "left", 800);
    text("rail ends here", 678, 663, 14.5, "#475569", "left", 700);
    ctx.fillStyle = "#fff7ed"; rr(950, 596, 286, 78, 14); ctx.fill();
    ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2.5; rr(950, 596, 286, 78, 14); ctx.stroke();
    text("KEEP SWEEPING", 968, 618, 17, "#b45309", "left", 900);
    text(stopSweep > 26.4 ? "flies through the house — out" : `carries to ~${Math.abs(stopSweep - HOUSE_X).toFixed(1)}m from button`, 968, 642, 16, "#0f172a", "left", 800);
    text(`${teamName(1 - G.turn)} throws next — on this lane`, 968, 663, 14.5, "#92400e", "left", 800);
  }
  if (G.messageT > 0 && G.message) {
    ctx.fillStyle = "rgba(15,23,42,0.88)"; rr(W / 2 - 430, 104, 860, 42, 12); ctx.fill();
    text(G.message, W / 2, 126, 19, "#ffffff", "center", 700);
  }
  if (G.phase === "endSummary" || G.phase === "matchOver" || G.phase === "trickDone") drawSummary();
  scaleStrip();
}

function drawSummary() {
  ctx.fillStyle = "rgba(15,23,42,0.72)"; ctx.fillRect(0, 96, W, H - 130);
  const cx = W / 2;
  ctx.fillStyle = "#ffffff"; rr(cx - 420, 138, 840, 452, 22); ctx.fill();
  if (G.phase === "trickDone") {
    const ok = trickSuccess();
    text(ok ? "TRICK SHOT MADE" : "NOT THIS TIME", cx, 210, 44, ok ? "#15803d" : "#b91c1c", "center", 900);
    text(`${G.trick.name} — ${G.trick.goalText}`, cx, 262, 22, "#334155", "center", 700);
    text(`Rail laid ${G.end.railMetres[0].toFixed(1)}m · rail rides ${G.end.railRides[0]} · stars ${"★".repeat(save.trickStars[G.trick.id] || 0)}${"☆".repeat(3 - (save.trickStars[G.trick.id] || 0))}`, cx, 312, 21, "#92400e", "center", 800);
    button(cx - 320, 420, 300, 64, "↻ RETRY", () => startMatch("trick", 0, G.trick), { primary: true });
    button(cx + 20, 420, 300, 64, "ALL 36 TRICKS →", () => { G.screen = "tricks"; });
    return;
  }
  const over = G.phase === "matchOver";
  const won = G.scores[0] > G.scores[1];
  text(over ? (won ? "YOU TAKE THE MATCH" : `${rival().name.toUpperCase()} TAKES IT`) : `END ${G.endNum} DONE`, cx, 196, 42, over && won ? "#15803d" : "#0f172a", "center", 900);
  text(`${teamName(0)} ${G.scores[0]} — ${G.scores[1]} ${teamName(1)}${over ? "" : ` · hammer to ${teamName(G.hammer)}`}`, cx, 244, 28, "#b45309", "center", 900);
  // per-end table with rail stats: the mechanic's scoreboard
  let y = 292;
  text("END", cx - 340, y, 16, "#64748b", "center", 800);
  text("SCORE", cx - 190, y, 16, "#64748b", "center", 800);
  text("RAIL LAID (YOU / RIVAL)", cx + 40, y, 16, "#64748b", "center", 800);
  text("RAIL RIDES", cx + 300, y, 16, "#64748b", "center", 800);
  for (const e of G.endScores) {
    y += 25;
    text(String(e.end), cx - 340, y, 19, "#0f172a", "center", 700);
    text(e.team === -1 ? "blank" : `${teamName(e.team)} +${e.points}`, cx - 190, y, 19, "#0f172a", "center", 800);
    text(`${e.rail[0].toFixed(1)}m / ${e.rail[1].toFixed(1)}m`, cx + 40, y, 19, "#92400e", "center", 700);
    text(`${e.rides[0]} – ${e.rides[1]}`, cx + 300, y, 19, "#0f172a", "center", 700);
  }
  const totRail = G.endScores.reduce((a, e) => a + e.rail[0] + e.rail[1], 0);
  const totRides = G.endScores.reduce((a, e) => a + e.rides[0] + e.rides[1], 0);
  text(`Match rail: ${totRail.toFixed(1)}m laid · ${totRides} rides · end-medals ${Object.keys(save.endMedals).length}/${END_MEDALS.length} · stars ${Object.values(save.trickStars).reduce((a, b) => a + b, 0)}/${TRICK_STARS_TOTAL}`, cx, y + 34, 18, "#92400e", "center", 800);
  if (over && G.mode === "ladder") {
    text(won ? (G.rivalIdx < RIVALS.length - 1 ? `Next skip unlocked: ${RIVALS[G.rivalIdx + 1].name}` : "You beat the Trackmaster. Gold stone set unlocked.") : `"${rival().quote}"`, cx, y + 62, 20, "#475569", "center", 700);
  }
  if (over) {
    button(cx - 330, 516, 310, 58, "↻ REMATCH", () => startMatch(G.mode, G.rivalIdx), { primary: true });
    button(cx + 20, 516, 310, 58, "LADDER →", () => { G.screen = "ladder"; });
  } else {
    button(cx - 170, 516, 340, 58, `END ${G.endNum + 1} →`, () => { G.endNum++; startEnd(); }, { primary: true });
  }
}

function drawMenu() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#0f2a4a"); grad.addColorStop(0.6, "#155e8a"); grad.addColorStop(1, "#dceef7");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  // decorative house + rail swoosh
  ctx.strokeStyle = "rgba(251,191,36,0.85)"; ctx.lineWidth = 16; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(60, 560); ctx.bezierCurveTo(420, 470, 760, 600, 1052, 330); ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(60, 560); ctx.bezierCurveTo(420, 470, 760, 600, 1052, 330); ctx.stroke();
  for (const [r, c] of [[150, "#2563eb"], [100, "#ffffff"], [52, "#dc2626"], [18, "#ffffff"]]) {
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(1052, 318, r, 0, 7); ctx.fill();
  }
  drawStone({ team: 0, x: invX(1052), y: invY(318) }, 26);
  drawStone({ team: 1, x: invX(960), y: invY(430) }, 26);
  drawStone({ team: 0, x: invX(760), y: invY(520) }, 26);
  text("TRACKLAYER", 70, 108, 92, "#ffffff", "left", 900);
  text("Every sweep lays a slick rail the next stones ride.", 74, 168, 30, "#fde68a", "left", 800);
  text("Paint a lane to the button for your next stone — then watch your rival ride it home.", 74, 206, 22, "#e0f2fe", "left", 600);
  text("Real curling underneath: draw, guard, takeout, freeze, hammer, 6 ends, 4 stones each.", 74, 238, 20, "#bae6fd", "left", 600);
  const next = RIVALS[Math.min(save.unlocked, RIVALS.length - 1)];
  button(74, 286, 520, 70, `▶ LADDER — next: ${next.name}`, () => { G.screen = "ladder"; }, { primary: true, size: 24 });
  button(74, 372, 520, 62, "⚡ QUICK MATCH (random skip)", () => startMatch("quick", Math.floor(rng() * RIVALS.length)));
  button(74, 448, 520, 62, `◎ TRICK SHOTS — 36 · ${Object.values(save.trickStars).reduce((a, b) => a + b, 0)}/${TRICK_STARS_TOTAL} stars`, () => { G.screen = "tricks"; });
  button(74, 524, 250, 62, "👥 2 PLAYERS", () => startMatch("2p", 0));
  button(344, 524, 250, 62, "? HOW TO PLAY", () => { G.screen = "help"; });
  text(`Ladder wins: ${save.wins} · end-medals ${Object.keys(save.endMedals).length}/${END_MEDALS.length} · stone set: ${STONE_SETS[save.stoneSet].name}`, 74, 630, 18, "#e0f2fe", "left", 700);
  G.buttons.push({ x: 1000, y: 270, w: 110, h: 110, fn: () => { save.stoneSet = (save.stoneSet + 1) % STONE_SETS.length; persist(); } });
  scaleStrip();
}

function drawLadder() {
  ctx.fillStyle = "#0f2a4a"; ctx.fillRect(0, 0, W, H);
  text("THE LADDER — 12 SKIPS, 6 SHEETS", 56, 54, 40, "#ffffff", "left", 900);
  text(`Beat a skip to unlock the next · end-medals ${Object.keys(save.endMedals).length}/${END_MEDALS.length} · trick stars ${Object.values(save.trickStars).reduce((a, b) => a + b, 0)}/${TRICK_STARS_TOTAL}`, 58, 94, 20, "#bae6fd", "left", 600);
  RIVALS.forEach((r, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 56 + col * 404, y = 128 + row * 128;
    const locked = i > save.unlocked;
    ctx.fillStyle = locked ? "#1e293b" : "#ffffff"; rr(x, y, 384, 112, 16); ctx.fill();
    ctx.fillStyle = r.hue; ctx.beginPath(); ctx.arc(x + 42, y + 42, 26, 0, 7); ctx.fill();
    text(String(i + 1), x + 42, y + 43, 24, "#0f172a", "center", 900);
    text(locked ? "🔒 " + r.name : r.name, x + 82, y + 32, 23, locked ? "#94a3b8" : "#0f172a", "left", 900);
    text(`${r.club} · ${r.style} · acc ${Math.round(r.acc * 100)}%`, x + 82, y + 60, 15, locked ? "#64748b" : "#475569", "left", 700);
    text(`Sheet: ${SHEETS[i % SHEETS.length].name} · sweep ${Math.round(r.sweep * 100)}%`, x + 82, y + 84, 15, locked ? "#64748b" : "#b45309", "left", 700);
    const medals = [1,2,3,4,5,6].map((e) => save.endMedals[`${i}-${e}`] ? "🏅" : "○").join(" ");
    text(medals, x + 384 - 12, y + 30, 16, "#f59e0b", "right", 800);
    if (!locked) G.buttons.push({ x, y, w: 384, h: 112, fn: () => startMatch("ladder", i) });
  });
  button(56, 640, 220, 52, "← MENU", () => { G.screen = "menu"; });
  scaleStrip();
}

function drawTricks() {
  ctx.fillStyle = "#0f2a4a"; ctx.fillRect(0, 0, W, H);
  text("36 TRICK SHOTS", 56, 50, 40, "#ffffff", "left", 900);
  text("One stone (two for score-2 shots). Guards up, house occupied — bend it, remove it, or ride a rail you paint.", 58, 88, 19, "#bae6fd", "left", 600);
  TRICK_SHOTS.forEach((t, i) => {
    const col = i % 6, row = Math.floor(i / 6);
    const x = 56 + col * 198, y = 118 + row * 82;
    ctx.fillStyle = "#ffffff"; rr(x, y, 186, 72, 12); ctx.fill();
    text(`${i + 1}. ${t.name}`, x + 12, y + 22, 15.5, "#0f172a", "left", 800);
    text(t.goalText.length > 30 ? t.goalText.slice(0, 29) + "…" : t.goalText, x + 12, y + 44, 12.5, "#475569", "left", 600);
    const stars = save.trickStars[t.id] || 0;
    text("★".repeat(stars) + "☆".repeat(3 - stars), x + 12, y + 62, 14, "#f59e0b", "left", 800);
    G.buttons.push({ x, y, w: 186, h: 72, fn: () => startMatch("trick", 0, t) });
  });
  button(56, 632, 220, 52, "← MENU", () => { G.screen = "menu"; });
  scaleStrip();
}

function drawHelp() {
  ctx.fillStyle = "#0f2a4a"; ctx.fillRect(0, 0, W, H);
  text("HOW TO PLAY", 70, 64, 46, "#ffffff", "left", 900);
  const lines = [
    ["THROW", "Drag anywhere to aim (dotted line = where it stops with NO sweep), release to throw. Q/E flips curl, ↑/↓ trims power."],
    ["SWEEP = LAY RAIL", "While your stone slides, HOLD mouse or SPACE and wiggle. Sweeping carries the stone, straightens its curl —"],
    ["", "and paints a glowing RAIL along its path. The rail stays for the whole end."],
    ["RIDE IT", "Any later stone crossing a rail is pulled along the lane and carried further — yours AND your rival's."],
    ["", "Sweep hard early and you build your rival a motorway. Sweep late and the lane is short but safe."],
    ["SCORE", "Real curling: only the closest stone's team scores, 1 per stone closer than the rival's best. 6 ends,"],
    ["", "4 stones each, hammer (last stone) goes to the team that did not score. Blank end keeps hammer."],
    ["BURNED", "A stone stopping short of the red hog line without hitting anything is removed. Out of the sheet is out."],
    ["WIN", "Climb 12 skips on 6 sheets, clear 36 trick shots, unlock 8 stone sets. The Trackmaster rides every lane."],
  ];
  let y = 140;
  for (const [k, v] of lines) {
    text(k, 70, y, 20, "#fbbf24", "left", 900);
    text(v, 300, y, 20, "#e2e8f0", "left", 600);
    y += 44;
  }
  button(70, 580, 260, 62, "← MENU", () => { G.screen = "menu"; }, { primary: true });
  button(360, 580, 360, 62, "▶ PLAY THE LADDER", () => { G.screen = "ladder"; });
  scaleStrip();
}

// ---------- screenshot scenes (?shot=cover|play|ladder|results) ----------
function setupShot(name) {
  if (name === "ladder") {
    save.unlocked = Math.max(save.unlocked, 5);
    for (let r = 0; r < 6; r++) for (let e = 1; e <= 6; e++) if ((r * 6 + e) % 3 !== 0) save.endMedals[`${r}-${e}`] = 1;
    for (let t = 0; t < 20; t++) save.trickStars[t] = 2 + (t % 2);
    G.screen = "ladder"; return;
  }
  startMatch("ladder", 7); // Bruno Hale, the rail builder
  G.scores = [4, 3]; G.endNum = 5; G.hammer = 0;
  G.endScores = [
    { end: 1, team: 0, points: 2, rail: [14.2, 9.8], rides: [2, 1] },
    { end: 2, team: 1, points: 1, rail: [8.5, 16.1], rides: [1, 2] },
    { end: 3, team: 0, points: 1, rail: [18.9, 7.4], rides: [3, 0] },
    { end: 4, team: 1, points: 2, rail: [11.3, 15.6], rides: [1, 2] },
  ];
  const put = (team, x, y) => G.end.stones.push({ team, x, y, vx: 0, vy: 0, spin: 0 });
  // a painted lane curving into the house
  for (let i = 0; i <= 34; i++) {
    const t = i / 34, x = 12 + t * 11.6, y = Math.sin(t * 2.4) * 1.05 * (1 - t * 0.75);
    G.end.rails.push({ x, y, dx: 0.96, dy: Math.cos(t * 2.4) * 0.22, team: 0, strength: 1 });
  }
  G.end.railMetres = [13.6, 8.2]; G.end.railRides = [2, 1];
  G.end.thrown = [3, 3];
  if (name === "results") {
    G.scores = [7, 5]; G.endNum = 6;
    G.endScores.push(
      { end: 5, team: 0, points: 1, rail: [13.6, 8.2], rides: [2, 1] },
      { end: 6, team: 0, points: 2, rail: [16.4, 10.9], rides: [3, 1] },
    );
    put(0, 24.05, 0.12); put(1, 24.7, -0.8); put(0, 23.4, 0.9);
    for (let r = 0; r < 8; r++) for (let e = 1; e <= 6; e++) if ((r + e) % 2 === 0) save.endMedals[`${r}-${e}`] = 1;
    for (let t = 0; t < 24; t++) save.trickStars[t] = 2 + (t % 2);
    G.phase = "matchOver";
    say("You win 7–5. Bruno Hale: \"Sweep early, ride late.\"");
    return;
  }
  put(1, 24.15, -0.25); put(0, 24.75, 0.72); put(1, 23.15, 1.05); put(0, 20.7, -0.55); put(1, 21.6, 0.85);
  if (name === "play") {
    G.turn = 0; G.phase = "aim";
    G.aim = { angle: -0.02, power: 6.1, spin: -1 };
    say("End 5: Hale sitting 1. Draw around the guard — or ride your own rail in?");
    return;
  }
  // cover: stone mid-ride on the rail, brush down, decision on screen
  G.turn = 0;
  const s = { team: 0, x: 19.4, y: 0.62, vx: 2.6, vy: -0.35, spin: -1, onRail: true };
  G.end.stones.push(s); G.delivered = s; G.phase = "sliding"; G.sweepLevel = 0.9; G.slideT = 2.4;
  G.sweepFn = () => 0.9;
  say("RIDING THE RAIL — painted in end 5, still carrying. Hale throws next… on your lane.");
}

// ---------- input ----------
const keys = new Set();
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
canvas.addEventListener("pointermove", (e) => {
  const p = canvasPos(e);
  G.mouse.speed = Math.hypot(p.x - G.mouse.lastX, p.y - G.mouse.lastY) * 6;
  G.mouse.lastX = p.x; G.mouse.lastY = p.y; G.mouse.x = p.x; G.mouse.y = p.y;
  if (G.drag && G.phase === "aim" && isHumanTurn()) {
    const dx = invX(p.x) - HACK_X, dy = invY(p.y);
    G.aim.angle = Math.max(-0.16, Math.min(0.16, Math.atan2(dy, Math.max(2, dx))));
    G.aim.power = Math.max(3.4, Math.min(8.0, 3.4 + Math.hypot(p.x - G.drag.x, p.y - G.drag.y) / 95));
    G.prediction = null; G.forecast = null;
  }
});
canvas.addEventListener("pointerdown", (e) => {
  audio();
  const p = canvasPos(e); G.mouse.x = p.x; G.mouse.y = p.y; G.mouse.down = true;
  for (const b of G.buttons) {
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { b.fn(); return; }
  }
  if (G.screen === "match" && G.phase === "aim" && isHumanTurn()) G.drag = p;
});
canvas.addEventListener("pointerup", (e) => {
  G.mouse.down = false;
  if (G.drag && G.screen === "match" && G.phase === "aim" && isHumanTurn()) {
    const p = canvasPos(e);
    if (Math.hypot(p.x - G.drag.x, p.y - G.drag.y) > 24) throwStone(G.aim.angle, G.aim.power, G.aim.spin);
    G.drag = null;
  }
});
addEventListener("keydown", (e) => {
  keys.add(e.key);
  if (G.screen !== "match" || G.phase !== "aim" || !isHumanTurn()) return;
  if (e.key === "ArrowLeft") G.aim.angle -= 0.004;
  if (e.key === "ArrowRight") G.aim.angle += 0.004;
  if (e.key === "ArrowUp") G.aim.power = Math.min(8, G.aim.power + 0.1);
  if (e.key === "ArrowDown") G.aim.power = Math.max(3.4, G.aim.power - 0.1);
  if (e.key === "q" || e.key === "Q") G.aim.spin = -1;
  if (e.key === "e" || e.key === "E") G.aim.spin = 1;
  if (e.key === "Enter") throwStone(G.aim.angle, G.aim.power, G.aim.spin);
  G.prediction = null; G.forecast = null;
});
addEventListener("keyup", (e) => keys.delete(e.key));

// ---------- main loop ----------
function resize() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.width = W; canvas.height = H;
  canvas.style.width = `${W * scale}px`; canvas.style.height = `${H * scale}px`;
}
addEventListener("resize", resize); resize();

if (G.shot) setupShot(G.shot);
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!G.shot) update(dt);
  G.buttons = [];
  if (G.screen === "menu") drawMenu();
  else if (G.screen === "ladder") drawLadder();
  else if (G.screen === "tricks") drawTricks();
  else if (G.screen === "help") drawHelp();
  else drawMatch();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
