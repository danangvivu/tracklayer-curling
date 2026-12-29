// TRACKLAYER — every sweep lays a slick rail the next stones ride.
// Canvas game: tournament ladder vs 24 skips in 4 cups, quick match, 2-player,
// 72 trick shots, paged ladder/trick screens. Physics/rules live in engine.js, content in data.js.
import { RIVALS, CUPS, SHEETS, STONE_SETS, TRICK_SHOTS, SCALE_STRIP, END_MEDALS, TRICK_STARS_TOTAL } from "./data.js";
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
let AC = null, sweepGain = null, sweepFilt = null;
function audio() {
  if (AC) return AC;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const len = AC.sampleRate * 1.5, buf = AC.createBuffer(1, len, AC.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const filt = AC.createBiquadFilter(); filt.type = "bandpass"; filt.frequency.value = 900; sweepFilt = filt;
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
function noiseBurst(dur, vol, freq, type = "bandpass") {
  if (!audio()) return;
  const len = Math.max(1, AC.sampleRate * dur), buf = AC.createBuffer(1, len, AC.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = AC.createBufferSource(); src.buffer = buf;
  const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = AC.createGain(); g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
  src.connect(f).connect(g).connect(AC.destination); src.start();
}
// Granite-on-granite: bright crack + low body thud, scaled by impact power.
const clack = (p) => {
  tone(150 + p * 55, 0.14, "sine", Math.min(0.3, 0.08 + p * 0.06), -90);
  tone(2100 + p * 300, 0.06, "triangle", 0.07);
  noiseBurst(0.07, Math.min(0.22, 0.05 + p * 0.05), 3200, "highpass");
};
const railHum = () => { tone(440, 0.35, "triangle", 0.07, 330); tone(880, 0.3, "sine", 0.045, 440); };
const cheer = () => { noiseBurst(1.1, 0.10, 1100); noiseBurst(0.8, 0.06, 1800); };
const chime = () => { [660, 880, 1320].forEach((f, i) => setTimeout(() => tone(f, 0.35, "sine", 0.1), i * 110)); cheer(); };

// ---------- coordinate mapping (broadcast perspective: hack far/small,
// house near/large — the sheet is a trapezoid widening toward the house) --
const CY = 378;                                  // sheet centre line, px
const D = (x) => 0.5 + Math.max(0, Math.min(27.5, x)) / 27.5 * 0.82; // depth scale
const X = (x) => (x < 16 ? 74 + x * 27.5 : 514 + (x - 16) * 63);
const Y = (x, y) => CY + y * 58 * D(x);
const PT = (x, y) => [X(x), Y(x, y)];
const invX = (px) => (px < 514 ? (px - 74) / 27.5 : 16 + (px - 514) / 63);
const invY = (px, py) => (py - CY) / (58 * D(invX(px)));

// ---------- game state ----------
const G = {
  screen: "menu",           // menu | ladder | tricks | match | help
  mode: "ladder", rivalIdx: 0, sheetIdx: 0,
  end: newEnd(), endNum: 1, endsTotal: 6, scores: [0, 0], endScores: [],
  hammer: 0, turn: 1, stonesEach: 4, phase: "aim", // aim|sliding|aiWait|endSummary|matchOver|trickDone
  aim: { angle: 0.01, power: 5.9, spin: 1 }, prediction: null, forecast: null,
  delivered: null, sweepLevel: 0, sweepFn: null, slideT: 0, hits: 0,
  message: "", messageT: 0, trick: null, trickStonesLeft: 0, ladderPage: 0, trickPage: 0,
  particles: [], trail: [], rings: [], shake: 0, slowT: 0, excite: 0, cam: { zoom: 1, fx: 640, fy: 378 }, buttons: [], mouse: { x: 0, y: 0, down: false, lastX: 0, lastY: 0, speed: 0 },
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
  G.delivered = stone; G.sweepFn = sweepFn; G.slideT = 0; G.hits = 0; G.trail = [];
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
function update(rawDt) {
  // Impact slow-motion: a hard takeout briefly stretches time so the hit reads.
  if (G.slowT > 0) G.slowT -= rawDt;
  const dt = rawDt * (G.slowT > 0 ? 0.35 : 1);
  G.time += dt;
  G.shake = Math.max(0, G.shake - rawDt * 26);
  G.excite = Math.max(0, G.excite - rawDt * 0.55);
  G.rings = G.rings.filter((r) => (r.t += rawDt * 2.4) < 1);
  // Stones visibly rotate with their curl spin while they travel.
  for (const st of G.end.stones) {
    const sp = Math.hypot(st.vx || 0, st.vy || 0);
    st.rot = (st.rot || 0) + (st.spin || 0) * sp * dt * 1.35;
  }
  // Sparkles drift up off a live rail so the lane feels slick, not painted.
  if (G.end.rails.length && rng() < 0.55) {
    const r = G.end.rails[Math.floor(rng() * G.end.rails.length)];
    if (r.strength > 0.05) G.particles.push({ x: r.x, y: r.y, vx: 0, vy: -0.35, life: 0.7, colour: "#fde68a" });
  }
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
    if (sweepGain) { sweepGain.gain.value = sweep * 0.16; if (sweepFilt) sweepFilt.frequency.value = 650 + sweep * 900; }
    const steps = Math.max(1, Math.round(dt * 120));
    for (let i = 0; i < steps; i++) {
      const ev = step(G.end, sheet(), 1 / 120, sweep, G.delivered);
      for (const e of ev) {
        if (e.type === "hit") {
          G.hits++; clack(e.power);
          burst(e.x, e.y, "#ffffff", 10 + Math.min(18, e.power * 6));
          burst(e.x, e.y, "#bae6fd", 8);
          G.rings.push({ x: e.x, y: e.y, t: 0, power: e.power });
          G.shake = Math.min(7, 1.5 + e.power * 1.6);
          if (e.power > 1.6) { G.slowT = 0.22; G.excite = 1; }
        }
        if (e.type === "rail") { say(`${teamName(e.team)} rides the rail!`); burst(e.x, e.y, "#fbbf24", 14); railHum(); G.excite = Math.max(G.excite, 0.55); }
        if (e.type === "out") say("Stone out of play.");
      }
    }
    if (G.delivered && !G.delivered.out) {
      G.trail.push({ x: G.delivered.x, y: G.delivered.y });
      if (G.trail.length > 90) G.trail.shift();
    }
    if (sweep > 0.05 && G.delivered && !G.delivered.out) burst(G.delivered.x + 0.3, G.delivered.y, "#bae6fd", 2);
    if (!anyMoving(G.end) && G.slideT > 0.4) {
      if (sweepGain) sweepGain.gain.value = 0;
      G.sweepLevel = 0;
      finishDelivery();
    }
  } else if (sweepGain) sweepGain.gain.value = 0;
  // Broadcast camera: eases toward the live stone and pushes in slightly
  // as it nears the house; eases back out for aiming.
  {
    const live = G.phase === "sliding" && G.delivered && !G.delivered.out;
    const [tx, ty] = live ? PT(G.delivered.x, G.delivered.y) : [640, 378];
    const tz = live ? 1.03 + Math.max(0, G.delivered.x - 16) / 11 * 0.055 : 1;
    const k = Math.min(1, rawDt * 2.6);
    G.cam.fx += (tx - G.cam.fx) * k; G.cam.fy += (ty - G.cam.fy) * k;
    G.cam.zoom += (tz - G.cam.zoom) * k;
  }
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

function sheetPoly(expandY = 0, x0 = 0, x1 = 27.5) {
  ctx.beginPath();
  const pts = [PT(x0, -SIDE_Y - expandY), PT(x1, -SIDE_Y - expandY), PT(x1, SIDE_Y + expandY), PT(x0, SIDE_Y + expandY)];
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function drawSheet() {
  const sh = sheet();
  // arena bowl behind the sheet
  const bg = ctx.createLinearGradient(0, 96, 0, 596);
  bg.addColorStop(0, "#10263f"); bg.addColorStop(0.55, "#1d4a6b"); bg.addColorStop(1, "#0d2036");
  ctx.fillStyle = bg; ctx.fillRect(0, 96, W, 500);
  // spotlight cones onto the house
  ctx.save(); ctx.globalAlpha = 0.10; ctx.fillStyle = "#fef9c3";
  for (const sx of [240, 640, 1040]) {
    ctx.beginPath(); ctx.moveTo(sx, 96); ctx.lineTo(X(HOUSE_X) - 190, CY + 150); ctx.lineTo(X(HOUSE_X) + 210, CY - 170); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // grandstand wedges filling both long sides, crowd in rows
  const cr = mulberry(99);
  const flagCols = ["#c94f4f", "#e0aa4e", "#4a7fc9", "#3d9b8f", "#8f7cc9", "#d9d4c5"];
  for (const side of [-1, 1]) {
    ctx.fillStyle = side < 0 ? "#182c46" : "#14263c";
    ctx.beginPath();
    if (side < 0) {
      ctx.moveTo(24, 146); ctx.lineTo(1256, 146); ctx.lineTo(1246, 184);
      ctx.lineTo(760, 224); ctx.lineTo(360, 264); ctx.lineTo(64, 310); ctx.lineTo(24, 320);
    } else {
      ctx.moveTo(24, 594); ctx.lineTo(1256, 594); ctx.lineTo(1246, 572);
      ctx.lineTo(760, 532); ctx.lineTo(360, 492); ctx.lineTo(64, 446); ctx.lineTo(24, 436);
    }
    ctx.closePath(); ctx.fill();
    // tier lines
    ctx.strokeStyle = "rgba(255,255,255,0.10)"; ctx.lineWidth = 3;
    for (let t = 1; t <= 3; t++) {
      ctx.beginPath();
      for (let gx = 0; gx <= 27.5; gx += 2.75) {
        const px = X(gx), py = Y(gx, side * (SIDE_Y + 0.34)) + side * t * 17;
        if (gx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    let placed = 0;
    for (let i = 0; i < 2600 && placed < 430; i++) {
      const px = 34 + cr() * 1212;
      const gx = Math.max(0, Math.min(27.5, invX(px)));
      const edgeY = Y(gx, side * (SIDE_Y + 0.34));
      const py = side < 0 ? 154 + cr() * (edgeY - 168) : edgeY + 14 + cr() * (580 - edgeY);
      if (side < 0 && (py > edgeY - 14 || py < 154)) continue;
      if (side > 0 && (py < edgeY + 14 || py > 588)) continue;
      const bounce = G.excite > 0.02 ? Math.abs(Math.sin(G.time * 9 + i * 1.7)) * 5 * G.excite : 0;
      const py2 = py - bounce;
      const r = (2.6 + cr() * 2.0) * (0.7 + D(gx) * 0.45);
      ctx.fillStyle = flagCols[(i + placed) % flagCols.length]; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(px, py2 + r * 0.8, r, 0, 7); ctx.fill();
      ctx.fillStyle = "#e8bd93"; ctx.beginPath(); ctx.arc(px, py2 - r * 0.5, r * 0.58, 0, 7); ctx.fill();
      placed++;
    }
    ctx.globalAlpha = 1;
  }
  // bunting strings + floodlight towers dressing the bowl
  for (const [y0, sag] of [[138, 26], [586, -20]]) {
    for (let i = 0; i < 44; i++) {
      const t = i / 43, bx = 30 + t * 1220, by = y0 + Math.sin(t * Math.PI * 4) * 7 + sag * Math.sin(t * Math.PI);
      ctx.fillStyle = flagCols[i % flagCols.length];
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 15, by + 2); ctx.lineTo(bx + 7, by + 17); ctx.closePath(); ctx.fill();
    }
  }
  for (const fx of [70, 1210]) {
    ctx.fillStyle = "#0b1c30"; ctx.fillRect(fx - 4, 150, 8, 120);
    const glow = ctx.createRadialGradient(fx, 140, 4, fx, 140, 62);
    glow.addColorStop(0, "rgba(254,249,195,0.5)"); glow.addColorStop(1, "rgba(254,249,195,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(fx, 140, 62, 0, 7); ctx.fill();
    ctx.fillStyle = "#fef9c3";
    for (let r2 = 0; r2 < 2; r2++) for (let c2 = 0; c2 < 3; c2++) { ctx.beginPath(); ctx.arc(fx - 13 + c2 * 13, 132 + r2 * 14, 5, 0, 7); ctx.fill(); }
  }
  // arena banner over the far stand (sheet name lives here, not on the ice)
  ctx.fillStyle = "#0f172a"; rr(150, 150, 640, 34, 10); ctx.fill();
  ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2; rr(150, 150, 640, 34, 10); ctx.stroke();
  text(`${sh.name.toUpperCase()} SHEET · TRACKLAYER ARENA`, 470, 168, 19, "#fde68a", "center", 900);
  // boards, then ice
  ctx.fillStyle = sh.trim; sheetPoly(0.34, -0.7, 28.1); ctx.fill();
  ctx.fillStyle = "#f8fafc"; sheetPoly(0.16, -0.35, 27.8); ctx.fill();
  const grad = ctx.createLinearGradient(60, 0, W, 0);
  grad.addColorStop(0, sh.ice); grad.addColorStop(0.55, "#f4fbff"); grad.addColorStop(1, "#ffffff");
  ctx.fillStyle = grad; sheetPoly(0, 0, 27.5); ctx.fill();
  ctx.save(); sheetPoly(0, 0, 27.5); ctx.clip();
  // sheen bands + pebbled ice, sized by depth
  ctx.globalAlpha = 0.08; ctx.fillStyle = "#ffffff";
  for (const bx of [160, 500, 840]) {
    ctx.beginPath(); ctx.moveTo(bx, 596); ctx.lineTo(bx + 170, 140); ctx.lineTo(bx + 300, 140); ctx.lineTo(bx + 130, 596); ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.fillStyle = "rgba(100,140,180,0.16)";
  const pr = mulberry(42);
  for (let i = 0; i < 240; i++) {
    const gx = pr() * 27.5, gy = (pr() * 2 - 1) * SIDE_Y;
    const [px, py] = PT(gx, gy);
    ctx.beginPath(); ctx.arc(px, py, 1.7 * D(gx), 0, 7); ctx.fill();
  }
  // centre line, hog line, tee + back lines
  ctx.strokeStyle = "rgba(30,58,95,0.30)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(...PT(0.4, 0)); ctx.lineTo(...PT(27.2, 0)); ctx.stroke();
  ctx.strokeStyle = "#dc2626"; ctx.lineWidth = 6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(...PT(HOG_X, -SIDE_Y)); ctx.lineTo(...PT(HOG_X, SIDE_Y)); ctx.stroke();
  ctx.strokeStyle = "rgba(30,58,95,0.45)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(...PT(26.4, -SIDE_Y)); ctx.lineTo(...PT(26.4, SIDE_Y)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(...PT(HOUSE_X, -SIDE_Y)); ctx.lineTo(...PT(HOUSE_X, SIDE_Y)); ctx.stroke();
  // house rings as perspective ellipses — big and near
  const [hx, hy] = PT(HOUSE_X, 0);
  for (const [r, c] of [[HOUSE_R, "#2563eb"], [1.22, "#ffffff"], [0.61, "#dc2626"], [0.2, "#ffffff"]]) {
    ctx.fillStyle = c; ctx.beginPath();
    ctx.ellipse(hx, hy, r * 63, r * 58 * D(HOUSE_X), 0, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(15,23,42,0.25)"; ctx.lineWidth = 1.5; ctx.stroke();
  }
  // far house at the delivery end, small with distance
  const [fhx, fhy] = PT(2.9, 0);
  for (const [r, c] of [[HOUSE_R, "rgba(37,99,235,0.55)"], [1.22, "rgba(255,255,255,0.8)"], [0.61, "rgba(220,38,38,0.55)"], [0.2, "#ffffff"]]) {
    ctx.fillStyle = c; ctx.beginPath();
    ctx.ellipse(fhx, fhy, r * 27.5, r * 58 * D(2.9), 0, 0, 7); ctx.fill();
  }
  ctx.restore();
  // hack
  const [hackX, hackY] = PT(HACK_X, 0);
  ctx.fillStyle = "#334155"; rr(hackX - 14, hackY - 16, 8, 32, 4); ctx.fill();
}

function drawRails() {
  // One glowing lane, width growing with depth; chevrons show the pull
  // direction. Both teams' rails look the same — a rail belongs to nobody.
  const rails = G.end.rails;
  if (!rails.length) return;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (let i = 1; i < rails.length; i++) {
    const a = rails[i - 1], b = rails[i];
    if (a.strength <= 0.05 || b.strength <= 0.05) continue;
    if (Math.hypot(b.x - a.x, b.y - a.y) > 1.1) continue;
    const [ax, ay] = PT(a.x, a.y), [bx, by] = PT(b.x, b.y), d = D(b.x);
    const pulse = 0.82 + 0.18 * Math.sin(G.time * 5 - b.x * 0.9);
    for (const [w, c] of [[27 * pulse, "rgba(245,158,11,0.20)"], [15, "rgba(251,191,36,0.52)"], [4.5, "rgba(255,255,255,0.85)"]]) {
      ctx.strokeStyle = c; ctx.lineWidth = w * d;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }
  }
  ctx.fillStyle = "rgba(180,83,9,0.9)";
  rails.forEach((r, i) => {
    if ((i + Math.floor(G.time * 9)) % 4 !== 0 || r.strength <= 0.05) return; // chevrons flow along the lane
    const [px, py] = PT(r.x, r.y), d = D(r.x);
    const ang = Math.atan2(r.dy * 58 * d, r.dx * 52);
    ctx.save(); ctx.translate(px, py); ctx.rotate(ang); ctx.scale(d, d);
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
  });
}

function drawTrail() {
  // Ribbon wake behind the live stone: tapering, glowing at the head.
  if (G.trail.length < 2) return;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (let i = 1; i < G.trail.length; i++) {
    const a = G.trail[i - 1], b = G.trail[i], t = i / G.trail.length;
    const [ax, ay] = PT(a.x, a.y), [bx, by] = PT(b.x, b.y);
    ctx.strokeStyle = `rgba(245,158,11,${0.05 + t * 0.30})`;
    ctx.lineWidth = (2 + t * 15) * D(b.x);
    ctx.beginPath(); ctx.moveTo(ax, ay + 5); ctx.lineTo(bx, by + 5); ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${t * 0.35})`;
    ctx.lineWidth = (1 + t * 4) * D(b.x);
    ctx.beginPath(); ctx.moveTo(ax, ay + 3); ctx.lineTo(bx, by + 3); ctx.stroke();
  }
}
function drawRings() {
  // Expanding shockwave + ice shards at a stone-on-stone impact.
  for (const r of G.rings) {
    const [px, py] = PT(r.x, r.y), d = D(r.x), rad = (14 + r.t * 74) * d;
    ctx.strokeStyle = `rgba(255,255,255,${0.85 * (1 - r.t)})`; ctx.lineWidth = 4.5 * (1 - r.t) + 1;
    ctx.beginPath(); ctx.ellipse(px, py, rad, rad * 0.72, 0, 0, 7); ctx.stroke();
    ctx.strokeStyle = `rgba(251,191,36,${0.7 * (1 - r.t)})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(px, py, rad * 0.68, rad * 0.5, 0, 0, 7); ctx.stroke();
    ctx.strokeStyle = `rgba(186,230,253,${0.9 * (1 - r.t)})`; ctx.lineWidth = 2.4;
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2 + r.power;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * rad * 0.45, py + Math.sin(a) * rad * 0.33);
      ctx.lineTo(px + Math.cos(a) * rad * 0.85, py + Math.sin(a) * rad * 0.62);
      ctx.stroke();
    }
  }
}

function drawStone(s, rPx = null) {
  if (s.out) return;
  const set = STONE_SETS[save.stoneSet];
  const colour = s.team === 0 ? set.a : set.b;
  const [px, py] = PT(s.x, s.y);
  const r = rPx ?? Math.max(12, 21 * D(s.x));
  // shadow + ice reflection
  ctx.fillStyle = "rgba(15,23,42,0.28)";
  ctx.beginPath(); ctx.ellipse(px + 4, py + r * 0.55, r * 1.02, r * 0.42, 0, 0, 7); ctx.fill();
  ctx.globalAlpha = 0.18; ctx.fillStyle = colour;
  ctx.beginPath(); ctx.ellipse(px, py + r * 1.05, r * 0.8, r * 0.3, 0, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(px - r * 0.35, py - r * 0.4, r * 0.15, px, py, r);
  g.addColorStop(0, "#ffffff"); g.addColorStop(0.55, "#dbe5ef"); g.addColorStop(1, "#7d8fa3");
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(px, py, r, r * 0.92, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = "#334155"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = colour; ctx.beginPath(); ctx.ellipse(px, py - r * 0.08, r * 0.62, r * 0.56, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = Math.max(2, r * 0.14);
  ctx.beginPath(); ctx.ellipse(px, py - r * 0.08, r * 0.4, r * 0.36, 0, -2.6, -0.5); ctx.stroke();
  // handle bar + cap studs rotate with the stone's curl spin
  const rot = s.rot || 0, hx2 = Math.cos(rot), hy2 = Math.sin(rot) * 0.55;
  ctx.strokeStyle = "#1e293b"; ctx.lineWidth = Math.max(3, r * 0.22); ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(px - hx2 * r * 0.32, py - r * 0.1 - hy2 * r * 0.32);
  ctx.lineTo(px + hx2 * r * 0.32, py - r * 0.1 + hy2 * r * 0.32); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  for (let i = 0; i < 3; i++) {
    const a = rot + i * 2.094;
    ctx.beginPath(); ctx.arc(px + Math.cos(a) * r * 0.5, py - r * 0.08 + Math.sin(a) * r * 0.42, Math.max(1.8, r * 0.09), 0, 7); ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.beginPath(); ctx.arc(px - r * 0.48, py - r * 0.52, r * 0.13, 0, 7); ctx.fill();
  if (s === G.delivered && G.phase === "sliding") {
    ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(px, py, r + 7 + Math.sin(G.time * 8) * 2, (r + 7) * 0.92, 0, 0, 7); ctx.stroke();
  }
}

function drawPerson(px, py, colour, label, flip = 1, scale = 1, pose = "sweep") {
  // Broadcast curler, feet at (px,py). flip=+1 faces the house (sweepers),
  // -1 faces the hack (skips calling the shot, broom resting upright).
  const s = scale, lean = pose === "skip" ? flip * 0.04 : flip * 0.22;
  if (pose === "sweep") py -= Math.abs(Math.sin(G.time * 13 + px * 0.05)) * 4 * s; // working the broom
  ctx.fillStyle = "rgba(15,23,42,0.30)";
  ctx.beginPath(); ctx.ellipse(px, py + 5 * s, 34 * s, 9 * s, 0, 0, 7); ctx.fill();
  const hipX = px, hipY = py - 50 * s;
  const shoX = hipX + Math.sin(lean) * 46 * s, shoY = hipY - Math.cos(lean) * 46 * s;
  // broom: shaft + brush head on the ice
  const brushX = pose === "skip" ? px + flip * 26 * s : px + flip * 58 * s + Math.sin(G.time * 26 + px * 0.05) * 9 * s;
  const handX = pose === "skip" ? px + flip * 24 * s : shoX + flip * 26 * s;
  const handY = pose === "skip" ? py - 58 * s : shoY + 34 * s;
  ctx.strokeStyle = "#8a5a2b"; ctx.lineWidth = 5.5 * s; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(handX, handY - 14 * s); ctx.lineTo(brushX, py - 9 * s); ctx.stroke();
  ctx.fillStyle = "#f59e0b"; rr(brushX - 21 * s, py - 13 * s, 42 * s, 12 * s, 5 * s); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  for (let i = -14; i <= 14; i += 7) ctx.fillRect(brushX + i * s, py - 2 * s, 3 * s, 4 * s);
  // legs in dark trousers, white shoes
  ctx.strokeStyle = "#22314a"; ctx.lineWidth = 13 * s; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(hipX - 5 * s, hipY); ctx.lineTo(px - flip * 20 * s, py - 6 * s); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(hipX + 6 * s, hipY); ctx.lineTo(px + flip * 22 * s, py - 6 * s); ctx.stroke();
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath(); ctx.ellipse(px - flip * 23 * s, py - 4 * s, 12 * s, 5.5 * s, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(px + flip * 25 * s, py - 4 * s, 12 * s, 5.5 * s, 0, 0, 7); ctx.fill();
  // jacket: rounded torso leaning from the hips
  ctx.save(); ctx.translate(hipX, hipY); ctx.rotate(lean);
  ctx.fillStyle = colour; rr(-17 * s, -50 * s, 34 * s, 56 * s, 13 * s); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2.5 * s; rr(-17 * s, -50 * s, 34 * s, 56 * s, 13 * s); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.fillRect(-17 * s, -16 * s, 34 * s, 6 * s);
  ctx.restore();
  // arm reaching to the broom, skin hand
  ctx.strokeStyle = colour; ctx.lineWidth = 10.5 * s; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(shoX, shoY + 6 * s); ctx.lineTo(handX, handY); ctx.stroke();
  ctx.fillStyle = "#f2c79b"; ctx.beginPath(); ctx.arc(handX, handY, 6.5 * s, 0, 7); ctx.fill();
  // head + cap with brim toward facing direction
  const headX = shoX + flip * 5 * s, headY = shoY - 17 * s;
  ctx.fillStyle = "#f2c79b"; ctx.beginPath(); ctx.arc(headX, headY, 14 * s, 0, 7); ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.arc(headX, headY - 3 * s, 14.5 * s, Math.PI, 0); ctx.fill();
  ctx.beginPath(); ctx.ellipse(headX + flip * 16 * s, headY - 6 * s, 11 * s, 4.5 * s, 0, 0, 7); ctx.fill();
  ctx.fillStyle = "#1e293b"; ctx.beginPath(); ctx.arc(headX + flip * 8 * s, headY + 1 * s, 2.2 * s, 0, 7); ctx.fill();
  if (label) {
    const w = Math.max(92, label.length * 9.5);
    ctx.fillStyle = "rgba(15,23,42,0.88)"; rr(px - w / 2, py + 11 * s, w, 25, 8); ctx.fill();
    text(label, px, py + 11 * s + 13, 14, "#ffffff", "center", 800);
  }
}

function drawBrush() {
  if (G.phase !== "sliding" || !G.delivered || G.delivered.out) return;
  const s = G.delivered, sp = Math.hypot(s.vx, s.vy);
  if (sp < 0.05) return;
  const sweep = G.sweepFn ? G.sweepFn(G.slideT, s) : G.sweepLevel;
  if (sweep <= 0.05) return;
  // spray of ice crystals where the brushes work, ahead of the stone
  const ux = s.vx / sp, uy = s.vy / sp;
  const [bx, by] = PT(s.x + ux * 0.6, s.y + uy * 0.6);
  const d = D(s.x), wig = Math.sin(G.time * 26) * 6 * d;
  ctx.fillStyle = "rgba(186,230,253,0.9)";
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI - Math.PI / 2;
    ctx.beginPath();
    ctx.arc(bx + wig + Math.cos(a) * 34 * d, by + Math.sin(a) * 16 * d - 6 * d, 2.6 * d, 0, 7);
    ctx.fill();
  }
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
    : `HAMMER ${teamName(G.hammer)} · rail ${G.end.railMetres[0].toFixed(0)}m/${G.end.railMetres[1].toFixed(0)}m · rides ${G.end.railRides[0]}–${G.end.railRides[1]}`;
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
    const [px, py] = PT(p.x, p.y);
    ctx.beginPath(); ctx.arc(px, py, (i % 2 ? 3.2 : 4.6) * D(p.x), 0, 7); ctx.fill();
  });
  const rest = G.prediction.rest;
  const [rx, ry] = PT(rest.x, rest.y);
  ctx.strokeStyle = "#2563eb"; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.ellipse(rx, ry, 24 * D(rest.x), 22 * D(rest.x), 0, 0, 7); ctx.stroke();
  ctx.fillStyle = "#2563eb"; ctx.beginPath(); ctx.arc(rx - 30 * D(rest.x), ry - 30 * D(rest.x), 13, 0, 7); ctx.fill();
  text("1", rx - 30 * D(rest.x), ry - 29 * D(rest.x), 16, "#ffffff", "center", 900);
  // ghost stone at hack + power meter + decision card
  drawStone({ team: G.turn, x: HACK_X, y: 0 });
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
  text(`${fc.noSweep.buttonDist.toFixed(2)}m out · ${sitTxt(fc.noSweep)}`, 512, py + 44, 17, "#0f172a", "left", 800);
  text("no rail — bare ice for the next thrower", 512, py + 65, 15, "#475569", "left", 700);
  ctx.fillStyle = "#fff7ed"; rr(868, py, 368, 78, 14); ctx.fill();
  ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2.5; rr(868, py, 368, 78, 14); ctx.stroke();
  text("② SWEEP HARD (hold + wiggle)", 888, py + 20, 18, "#b45309", "left", 900);
  text(`+${fc.carry.toFixed(1)}m carry · ${fc.sweepHard.buttonDist.toFixed(2)}m out · ${sitTxt(fc.sweepHard)}`, 888, py + 44, 16, "#0f172a", "left", 800);
  text(`lays ${fc.sweepHard.railLaid.toFixed(1)}m rail — ${opp} rides it next`, 888, py + 65, 15.5, "#92400e", "left", 800);
  // sweep-hard rest marker on the ice
  const [fx, fy] = PT(fc.sweepHard.rest.x, fc.sweepHard.rest.y);
  ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 3.5; ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.ellipse(fx, fy, 24 * D(fc.sweepHard.rest.x), 22 * D(fc.sweepHard.rest.x), 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.arc(fx + 32 * D(fc.sweepHard.rest.x), fy + 30 * D(fc.sweepHard.rest.x), 13, 0, 7); ctx.fill();
  text("2", fx + 32 * D(fc.sweepHard.rest.x), fy + 30 * D(fc.sweepHard.rest.x) + 1, 16, "#ffffff", "center", 900);
}

function drawMatch() {
  drawHud();
  ctx.save();
  const shx = G.shake ? (Math.random() * 2 - 1) * G.shake : 0;
  const shy = G.shake ? (Math.random() * 2 - 1) * G.shake * 0.6 : 0;
  ctx.translate(640 + shx, 378 + shy);
  ctx.scale(G.cam.zoom, G.cam.zoom);
  ctx.translate(-G.cam.fx, -G.cam.fy);
  drawSheet(); drawRails(); drawTrail();
  const sc = scoreEnd(G.end);
  for (const s of G.end.stones) drawStone(s);
  if (sc.team !== -1 && G.phase !== "sliding") {
    for (const s of sc.counting) {
      const [px, py] = PT(s.x, s.y);
      ctx.strokeStyle = "#16a34a"; ctx.lineWidth = 3.5; ctx.setLineDash([7, 6]);
      ctx.beginPath(); ctx.ellipse(px, py, 30 * D(s.x), 28 * D(s.x), 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.fillStyle = "rgba(21,128,61,0.94)"; rr(824, 150, 190, 36, 10); ctx.fill();
    text(`${teamName(sc.team)} sitting ${sc.points}`, 919, 169, 18, "#ffffff", "center", 900);
  }
  // skips calling the shot at the house + sweepers flanking the live stone
  if (G.mode !== "trick") {
    const [sk1x, sk1y] = PT(26.35, -1.95), [sk0x, sk0y] = PT(26.35, 1.95);
    drawPerson(sk1x, sk1y, STONE_SETS[save.stoneSet].b, teamName(1) + " · skip", -1, D(26.35) * 0.85, "skip");
    drawPerson(sk0x, sk0y, STONE_SETS[save.stoneSet].a, teamName(0) + " · skip", -1, D(26.35) * 0.85, "skip");
  }
  if (G.phase === "sliding" && G.delivered && !G.delivered.out) {
    const ds = G.delivered, dc = ds.team === 0 ? STONE_SETS[save.stoneSet].a : STONE_SETS[save.stoneSet].b;
    const [sw1x, sw1y] = PT(ds.x - 1.15, ds.y - 1.38), [sw2x, sw2y] = PT(ds.x - 1.15, ds.y + 1.38);
    drawPerson(sw1x, sw1y, dc, "", 1, D(ds.x) * 0.78, "sweep");
    drawPerson(sw2x, sw2y, dc, "", 1, D(ds.x) * 0.78, "sweep");
  }
  drawBrush(); drawRings();
  for (const p of G.particles) {
    ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.colour;
    const [ppx, ppy] = PT(p.x, p.y); ctx.beginPath(); ctx.arc(ppx, ppy, 3.4 * D(p.x), 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  }
  ctx.restore();
  // soft vignette over the arena (screen space)
  const vg = ctx.createRadialGradient(640, 370, 420, 640, 370, 860);
  vg.addColorStop(0, "rgba(2,8,20,0)"); vg.addColorStop(1, "rgba(2,8,20,0.34)");
  ctx.fillStyle = vg; ctx.fillRect(0, 96, W, 500);
  drawAim();
  if (G.phase === "sliding") {
    const sweep = G.sweepFn ? G.sweepFn(G.slideT, G.delivered) : G.sweepLevel;
    const ds = G.delivered, dsp = ds ? Math.hypot(ds.vx, ds.vy) : 0;
    const stopNoSweep = ds ? ds.x + dsp * dsp / (2 * sheet().friction) : 0;
    const stopSweep = ds ? ds.x + dsp * dsp / (2 * sheet().friction * 0.45) : 0;
    ctx.fillStyle = "#0f172a"; rr(44, 596, 600, 78, 14); ctx.fill();
    text(isHumanTurn() || G.mode === "2p" ? "HOLD + wiggle to sweep — painting rail" : `${rival().name} sweeps — the rail outlives this stone`, 64, 618, 19, "#ffffff", "left", 800);
    ctx.fillStyle = "#334155"; rr(64, 636, 560, 14, 7); ctx.fill();
    ctx.fillStyle = "#f59e0b"; rr(64, 636, 560 * Math.min(1, sweep), 14, 7); ctx.fill();
    text(`speed ${dsp.toFixed(1)} m/s · rail on ice ${(G.end.railMetres[0] + G.end.railMetres[1]).toFixed(1)}m · rides ${G.end.railRides[0] + G.end.railRides[1]}`, 64, 663, 15.5, "#93c5fd", "left", 700);
    ctx.fillStyle = "#eff6ff"; rr(660, 596, 276, 78, 14); ctx.fill();
    ctx.strokeStyle = "#2563eb"; ctx.lineWidth = 2.5; rr(660, 596, 276, 78, 14); ctx.stroke();
    text("STOP SWEEPING", 678, 618, 17, "#1d4ed8", "left", 900);
    text(ds && ds.x > HOUSE_X - 1.6 ? "in the house — stone away" : `dies ~${Math.abs(stopNoSweep - HOUSE_X).toFixed(1)}m out`, 678, 642, 17, "#0f172a", "left", 800);
    text(ds && ds.x > HOUSE_X - 1.6 ? "rail ends at the button" : "rail ends here", 678, 663, 14.5, "#475569", "left", 700);
    ctx.fillStyle = "#fff7ed"; rr(950, 596, 286, 78, 14); ctx.fill();
    ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2.5; rr(950, 596, 286, 78, 14); ctx.stroke();
    text("KEEP SWEEPING", 968, 618, 17, "#b45309", "left", 900);
    text(stopSweep > 26.4 ? "through the house — out" : `carries to ~${Math.abs(stopSweep - HOUSE_X).toFixed(1)}m out`, 968, 642, 17, "#0f172a", "left", 800);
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
    button(cx + 20, 420, 300, 64, `ALL ${TRICK_SHOTS.length} TRICKS →`, () => { G.screen = "tricks"; });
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
  drawStone({ team: 0, x: invX(1052), y: invY(1052, 318) }, 26);
  drawStone({ team: 1, x: invX(960), y: invY(960, 430) }, 26);
  drawStone({ team: 0, x: invX(760), y: invY(760, 520) }, 26);
  text("TRACKLAYER", 70, 108, 92, "#ffffff", "left", 900);
  text("Every sweep lays a slick rail the next stones ride.", 74, 168, 30, "#fde68a", "left", 800);
  text("Paint a lane to the button for your next stone — then watch your rival ride it home.", 74, 206, 22, "#e0f2fe", "left", 600);
  text("Real curling underneath: draw, guard, takeout, freeze, hammer, 6 ends, 4 stones each.", 74, 238, 20, "#bae6fd", "left", 600);
  const next = RIVALS[Math.min(save.unlocked, RIVALS.length - 1)];
  button(74, 286, 520, 70, `▶ LADDER — next: ${next.name}`, () => { G.screen = "ladder"; }, { primary: true, size: 24 });
  button(74, 372, 520, 62, "⚡ QUICK MATCH (random skip)", () => startMatch("quick", Math.floor(rng() * RIVALS.length)));
  button(74, 448, 520, 62, `◎ TRICK SHOTS — ${TRICK_SHOTS.length} · ${Object.values(save.trickStars).reduce((a, b) => a + b, 0)}/${TRICK_STARS_TOTAL} stars`, () => { G.screen = "tricks"; });
  button(74, 524, 250, 62, "👥 2 PLAYERS", () => startMatch("2p", 0));
  button(344, 524, 250, 62, "? HOW TO PLAY", () => { G.screen = "help"; });
  text(`Ladder wins: ${save.wins} · end-medals ${Object.keys(save.endMedals).length}/${END_MEDALS.length} · stone set: ${STONE_SETS[save.stoneSet].name}`, 74, 630, 18, "#e0f2fe", "left", 700);
  G.buttons.push({ x: 1000, y: 270, w: 110, h: 110, fn: () => { save.stoneSet = (save.stoneSet + 1) % STONE_SETS.length; persist(); } });
  scaleStrip();
}

function drawLadder() {
  const lg = ctx.createLinearGradient(0, 0, W, H);
  lg.addColorStop(0, "#0f2a4a"); lg.addColorStop(1, "#1d4a6b");
  ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(251,191,36,0.5)"; ctx.lineWidth = 10; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(30, 700); ctx.bezierCurveTo(420, 620, 860, 700, 1250, 600); ctx.stroke();
  text(`THE LADDER — ${RIVALS.length} SKIPS, ${CUPS.length} CUPS, ${SHEETS.length} SHEETS`, 56, 54, 40, "#ffffff", "left", 900);
  text(`Beat a skip to unlock the next · end-medals ${Object.keys(save.endMedals).length}/${END_MEDALS.length} · trick stars ${Object.values(save.trickStars).reduce((a, b) => a + b, 0)}/${TRICK_STARS_TOTAL}`, 58, 94, 20, "#bae6fd", "left", 600);
  const page = Math.min(G.ladderPage, 1);
  text(`Cups: ${CUPS.map((c) => c.name).join(" · ")} — page ${page + 1}/2`, 58, 640, 17, "#fde68a", "left", 700);
  RIVALS.slice(page * 12, page * 12 + 12).forEach((r, j) => {
    const i = page * 12 + j;
    const col = j % 3, row = Math.floor(j / 3);
    const x = 56 + col * 404, y = 128 + row * 128;
    const locked = i > save.unlocked;
    ctx.fillStyle = locked ? "#1e293b" : "#ffffff"; rr(x, y, 384, 112, 16); ctx.fill();
    ctx.fillStyle = SHEETS[i % SHEETS.length].trim; rr(x, y, 384, 10, 5); ctx.fill();
    ctx.fillStyle = r.hue; ctx.beginPath(); ctx.arc(x + 42, y + 42, 26, 0, 7); ctx.fill();
    text(String(i + 1), x + 42, y + 43, 24, "#0f172a", "center", 900);
    text(locked ? "🔒 " + r.name : r.name, x + 82, y + 32, r.name.length > 14 ? 20 : 23, locked ? "#94a3b8" : "#0f172a", "left", 900);
    text(`${r.club} · ${r.style} · acc ${Math.round(r.acc * 100)}%`, x + 82, y + 60, 14, locked ? "#64748b" : "#475569", "left", 700);
    text(`Sheet: ${SHEETS[i % SHEETS.length].name} · sweep ${Math.round(r.sweep * 100)}%`, x + 82, y + 84, 15, locked ? "#64748b" : "#b45309", "left", 700);
    const medals = [1,2,3,4,5,6].map((e) => save.endMedals[`${i}-${e}`] ? "🏅" : "○").join(" ");
    text(medals, x + 384 - 14, y + 30, 15, "#f59e0b", "right", 800);
    if (!locked) G.buttons.push({ x, y, w: 384, h: 112, fn: () => startMatch("ladder", i) });
  });
  button(56, 656, 220, 44, "← MENU", () => { G.screen = "menu"; });
  button(980, 656, 244, 44, page === 0 ? "12 MORE SKIPS →" : "← FIRST 12 SKIPS",
    () => { G.ladderPage = 1 - page; }, { primary: true, size: 19 });
  scaleStrip();
}

function drawTricks() {
  ctx.fillStyle = "#0f2a4a"; ctx.fillRect(0, 0, W, H);
  text(`${TRICK_SHOTS.length} TRICK SHOTS · ${TRICK_STARS_TOTAL} STARS`, 56, 50, 40, "#ffffff", "left", 900);
  text("One stone (two for score-2 shots). Guards up, house occupied — bend it, remove it, or ride a rail you paint.", 58, 88, 19, "#bae6fd", "left", 600);
  const tpage = Math.min(G.trickPage, 1);
  TRICK_SHOTS.slice(tpage * 36, tpage * 36 + 36).forEach((t, j) => {
    const i = tpage * 36 + j;
    const col = j % 6, row = Math.floor(j / 6);
    const x = 56 + col * 198, y = 118 + row * 82;
    ctx.fillStyle = "#ffffff"; rr(x, y, 186, 72, 12); ctx.fill();
    text(`${i + 1}. ${t.name}`, x + 12, y + 22, 15.5, "#0f172a", "left", 800);
    text(t.goalText.length > 30 ? t.goalText.slice(0, 29) + "…" : t.goalText, x + 12, y + 44, 12.5, "#475569", "left", 600);
    const stars = save.trickStars[t.id] || 0;
    text("★".repeat(stars) + "☆".repeat(3 - stars), x + 12, y + 62, 14, "#f59e0b", "left", 800);
    G.buttons.push({ x, y, w: 186, h: 72, fn: () => startMatch("trick", 0, t) });
  });
  button(56, 632, 220, 52, "← MENU", () => { G.screen = "menu"; });
  button(980, 632, 244, 52, tpage === 0 ? "36 MORE TRICKS →" : "← FIRST 36 TRICKS",
    () => { G.trickPage = 1 - tpage; }, { primary: true, size: 19 });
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
    ["WIN", `Climb ${RIVALS.length} skips in ${CUPS.length} cups on ${SHEETS.length} sheets, clear ${TRICK_SHOTS.length} trick shots, unlock ${STONE_SETS.length} stone sets.`],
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
    save.unlocked = Math.max(save.unlocked, 11);
    for (let r = 0; r < 12; r++) for (let e = 1; e <= 6; e++) if ((r * 6 + e) % 3 !== 0) save.endMedals[`${r}-${e}`] = 1;
    for (let t = 0; t < 40; t++) save.trickStars[t] = 2 + (t % 2);
    G.screen = "ladder"; return;
  }
  if (name === "play") {
    // A different match entirely: End 2 vs Kofi Mensah on the Aurora sheet,
    // aim phase, a low rail already painted — never the cover's state.
    startMatch("ladder", RIVALS.findIndex((r) => r.name === "Kofi Mensah"));
    G.scores = [1, 2]; G.endNum = 2; G.hammer = 1;
    G.endScores = [{ end: 1, team: 1, points: 2, rail: [9.4, 12.7], rides: [1, 2] },
                   { end: 2, team: 0, points: 1, rail: [7.1, 5.9], rides: [0, 1] }].slice(0, 1);
    const putP = (team, x, y) => G.end.stones.push({ team, x, y, vx: 0, vy: 0, spin: 0 });
    for (let i = 0; i <= 30; i++) {
      const t = i / 30, x = 13.5 + t * 9.5, y = -0.9 + Math.sin(t * 2.1) * 0.55;
      G.end.rails.push({ x, y, dx: 0.97, dy: Math.cos(t * 2.1) * 0.18, team: 1, strength: 1 });
    }
    G.end.railMetres = [6.8, 11.4]; G.end.railRides = [0, 1];
    G.end.thrown = [2, 3];
    putP(1, 23.85, 0.35); putP(0, 24.9, -0.95); putP(1, 20.4, 0.55); putP(0, 21.9, -1.35); putP(1, 22.6, 1.5);
    G.turn = 0; G.phase = "aim";
    G.aim = { angle: -0.04, power: 5.9, spin: 1 };
    G.time = 2.3; G.excite = 0.45;
    say("End 2: Mensah sitting 1, his rail runs across. Ride it — or paint your own?");
    return;
  }
  startMatch("ladder", RIVALS.findIndex((r) => r.name === "Bruno Hale")); // the rail builder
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
  // cover: the takeout moment — your stone rides the rail into Hale's
  // sitting stone, impact ring bursting, crowd up, decision on screen.
  G.turn = 0; G.excite = 1; G.time = 3.7;
  const s = { team: 0, x: 23.72, y: -0.02, vx: 2.9, vy: -0.3, spin: -1, onRail: true, rot: 1.2 };
  G.end.stones.push(s); G.delivered = s; G.phase = "sliding"; G.sweepLevel = 0.9; G.slideT = 2.4;
  G.sweepFn = () => 0.9;
  G.rings.push({ x: 23.95, y: -0.14, t: 0.16, power: 2.4 });
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2;
    G.particles.push({ x: 23.95 + Math.cos(a) * 0.35, y: -0.14 + Math.sin(a) * 0.3, vx: Math.cos(a), vy: Math.sin(a), life: 0.55 + (i % 5) * 0.09, colour: i % 3 ? "#ffffff" : "#bae6fd" });
  }
  G.cam = { zoom: 1.025, fx: 735, fy: 378 };
  for (let i = 0; i <= 26; i++) {
    const t = i / 26, x = 17.8 + t * 5.9;
    G.trail.push({ x, y: Math.sin(((x - 12) / 11.6) * 2.4) * 1.05 * (1 - ((x - 12) / 11.6) * 0.75) });
  }
  say("TAKEOUT ON THE RAIL — Hale\u2019s stone out, your lane stays for his reply.");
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
    const dx = invX(p.x) - HACK_X, dy = invY(p.x, p.y);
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
