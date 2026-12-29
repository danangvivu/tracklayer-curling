// TRACKLAYER physics + rules. Pure module: the browser game and the Node
// playtest both run this exact code.
//
// The one system mechanic: sweeping does not just carry your stone, it lays
// a slick RAIL on the ice along the stone's path. Rails persist for the
// whole end and belong to nobody: any later stone that crosses a rail is
// pulled along its direction and carried further. So every sweep is a
// decision — paint a lane to the button for your next stone, knowing your
// rival's next stone can ride the same lane home.

export const HOUSE_X = 24;          // button, metres from the hack
export const HOUSE_R = 1.83;        // 12-foot ring
export const HOG_X = 15.5;          // stones stopping short of here are burned
export const BACK_X = 26.4;         // beyond this a stone is out
export const SIDE_Y = 2.6;          // sheet half-width
export const STONE_R = 0.29;
export const HACK_X = 1.2;

export function newEnd() {
  return { stones: [], rails: [], thrown: [0, 0], railMetres: [0, 0], railRides: [0, 0], burned: 0 };
}

export function cloneEnd(end) {
  return {
    stones: end.stones.map((s) => ({ ...s })),
    rails: end.rails.map((r) => ({ ...r })),
    thrown: [...end.thrown], railMetres: [...end.railMetres],
    railRides: [...end.railRides], burned: end.burned,
  };
}

// Lay one rail segment. Segments are short directed lanes with a strength
// that fades a little each time a stone rides them.
export function layRail(end, x, y, dx, dy, team, strength = 1) {
  const len = Math.hypot(dx, dy) || 1;
  const last = end.rails[end.rails.length - 1];
  if (last && Math.hypot(x - last.x, y - last.y) < 0.34) return 0;
  end.rails.push({ x, y, dx: dx / len, dy: dy / len, team, strength });
  end.railMetres[team] += 0.34;
  return 0.34;
}

function railAt(end, x, y) {
  let best = null, bestD = 0.5;
  for (const r of end.rails) {
    if (r.strength <= 0.05) continue;
    const d = Math.hypot(x - r.x, y - r.y);
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}

// Advance every moving stone by dt seconds. `sweep` is 0..1 for the stone
// currently being delivered (only that stone can be swept, and only it lays
// rail). Returns events for sound/HUD: {type:'hit'|'rail'|'out', ...}.
export function step(end, sheet, dt, sweep = 0, delivered = null) {
  const events = [];
  for (const s of end.stones) {
    if (s.out) continue;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed < 0.02) { s.vx = 0; s.vy = 0; continue; }
    const ux = s.vx / speed, uy = s.vy / speed;
    let friction = sheet.friction;
    const isDelivered = delivered === s;
    if (isDelivered && sweep > 0) {
      friction *= 1 - 0.55 * sweep;                 // sweeping carries
      layRail(end, s.x, s.y, s.vx, s.vy, s.team, 0.55 + 0.45 * sweep);
    }
    // Curl: lateral bend that grows as the stone slows, killed by sweeping.
    const curl = sheet.curl * (s.spin || 0) * Math.min(1, 2.2 / (speed + 0.6));
    const curlKill = isDelivered ? 1 - 0.8 * sweep : 1;
    s.vx += -uy * curl * curlKill * dt;
    s.vy += ux * curl * curlKill * dt;
    // Riding a rail: pulled along the lane, carried, straightened.
    const rail = railAt(end, s.x, s.y);
    if (rail && !(isDelivered && sweep > 0)) {
      const grip = sheet.railGrip * 0.6 * rail.strength;
      const align = Math.min(1, grip * dt);
      const tx = rail.dx * speed, ty = rail.dy * speed;
      s.vx += (tx - s.vx) * align;
      s.vy += (ty - s.vy) * align;
      s.vx += rail.dx * sheet.railCarry * 0.45 * rail.strength * dt;
      s.vy += rail.dy * sheet.railCarry * 0.45 * rail.strength * dt;
      friction *= 0.72;
      if (!s.onRail && !s.rodeRail) { s.rodeRail = true;
        s.onRail = true;
        end.railRides[s.team]++;
        rail.strength *= 0.68;                       // lanes wear with use
        events.push({ type: "rail", team: s.team, x: s.x, y: s.y });
      }
    } else if (!rail) s.onRail = false;
    const ns = Math.max(0, speed - friction * dt);
    const cur = Math.hypot(s.vx, s.vy) || 1;
    s.vx = (s.vx / cur) * ns; s.vy = (s.vy / cur) * ns;
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (Math.abs(s.y) > SIDE_Y || s.x > BACK_X + 1.2 || s.x < 0) {
      s.out = true; s.vx = 0; s.vy = 0;
      events.push({ type: "out", team: s.team, x: s.x, y: s.y });
    }
  }
  // Stone-on-stone: equal mass, near-elastic, positional separation.
  const live = end.stones.filter((s) => !s.out);
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy), min = STONE_R * 2;
      if (d === 0 || d >= min) continue;
      const nx = dx / d, ny = dy / d, push = (min - d) / 2;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const impulse = -rel * 0.94;
        a.vx -= impulse * nx; a.vy -= impulse * ny;
        b.vx += impulse * nx; b.vy += impulse * ny;
        events.push({ type: "hit", x: a.x, y: a.y, power: Math.abs(rel) });
      }
    }
  }
  return events;
}

export function anyMoving(end) {
  return end.stones.some((s) => !s.out && Math.hypot(s.vx, s.vy) >= 0.02);
}

// Throw one stone and run it to rest. sweepPlan(t, stone) -> 0..1 decides
// sweeping through the delivery; the AI and the playtest use plans, the
// human sweeps live with the mouse.
export function deliver(end, sheet, team, angle, power, spin, sweepPlan = () => 0, maxT = 30) {
  const stone = {
    team, x: HACK_X, y: 0, spin,
    vx: Math.cos(angle) * power, vy: Math.sin(angle) * power, onRail: false,
  };
  for (const s of end.stones) s.rodeRail = false;
  end.stones.push(stone);
  end.thrown[team]++;
  let t = 0, hits = 0;
  while (t < maxT) {
    const ev = step(end, sheet, 1 / 90, sweepPlan(t, stone), stone);
    hits += ev.filter((e) => e.type === "hit").length;
    t += 1 / 90;
    if (!anyMoving(end)) break;
  }
  if (hits > 0) stone.touched = true;
  settle(end, stone);
  return { stone, hits, seconds: t };
}

// After a delivery rests: a stone that never crossed the hog line and hit
// nothing is burned (removed); stones out of bounds stay out.
export function settle(end, delivered) {
  if (delivered && !delivered.out && delivered.x < HOG_X && !delivered.touched) {
    delivered.out = true; delivered.burned = true; end.burned++;
  }
  for (const s of end.stones) if (Math.abs(s.y) > SIDE_Y || s.x > BACK_X) s.out = true;
}

export function distToButton(s) { return Math.hypot(s.x - HOUSE_X, s.y); }
export function inHouse(s) { return !s.out && distToButton(s) <= HOUSE_R + STONE_R; }

// Real curling scoring: only the team with the closest stone scores, one
// point per stone closer than the opponent's best.
export function scoreEnd(end) {
  const live = end.stones.filter(inHouse).sort((a, b) => distToButton(a) - distToButton(b));
  if (!live.length) return { team: -1, points: 0, counting: [] };
  const team = live[0].team;
  const counting = [];
  for (const s of live) {
    if (s.team !== team) break;
    counting.push(s);
  }
  return { team, points: counting.length, counting };
}

// Position evaluation for the AI, from `team`'s view: house control, guards,
// and — the Tracklayer twist — whether the rails on the ice favour the team
// throwing next.
export function evaluate(end, team) {
  const sc = scoreEnd(end);
  let v = 0;
  if (sc.team === team) v += 2.2 * sc.points;
  else if (sc.team !== -1) v -= 2.2 * sc.points;
  for (const s of end.stones) {
    if (s.out) continue;
    const d = distToButton(s);
    const mine = s.team === team ? 1 : -1;
    if (d <= HOUSE_R + STONE_R) v += mine * (1.1 - d * 0.35);
    else if (s.x > HOG_X && s.x < HOUSE_X - HOUSE_R && Math.abs(s.y) < 1.1) v += mine * 0.34; // guard
  }
  // A strong rail into the house is an asset for whoever throws next; the AI
  // prices the lanes it would hand over.
  let railValue = 0;
  for (const r of end.rails) {
    if (r.x > HOUSE_X - 5 && Math.abs(r.y) < 1.4 && r.dx > 0.7) railValue += r.strength * 0.05;
  }
  v += Math.min(0.6, railValue);
  return v;
}

// AI shot search: simulate candidate deliveries (draw / guard / takeout /
// rail-ride, with sweep plans) on a clone and keep the best by evaluation,
// with personality error applied by the caller.
export function aiChoose(end, sheet, team, rival, rng) {
  const candidates = [];
  const oppBest = end.stones.filter((s) => s.team !== team && inHouse(s))
    .sort((a, b) => distToButton(a) - distToButton(b))[0];
  const aims = [];
  // Draws to spots in/around the house, guards, and takeouts at rival stones.
  for (const ty of [-0.7, 0, 0.7]) aims.push({ x: HOUSE_X + 0.2, y: ty, kind: "draw" });
  for (const ty of [-0.6, 0.6]) aims.push({ x: 20.6, y: ty, kind: "guard" });
  for (const s of end.stones) {
    if (s.team !== team && !s.out && s.x > HOG_X) aims.push({ x: s.x, y: s.y, kind: "takeout" });
  }
  if (oppBest) aims.push({ x: oppBest.x, y: oppBest.y, kind: "takeout" });
  for (const aim of aims) {
    for (const spin of [-1, 1]) {
      for (const sweepMode of [0, 1, 2]) {
        const dist = Math.hypot(aim.x - HACK_X, aim.y);
        const basePower = Math.sqrt(2 * sheet.friction * dist) * (aim.kind === "takeout" ? 1.28 : 1.02);
        for (const pf of [0.98, 1.02]) {
          const angle = Math.atan2(aim.y, aim.x - HACK_X) - spin * 0.028;
          const plan = sweepMode === 0 ? () => 0
            : sweepMode === 1 ? (t) => (t < 2.2 ? rival.sweep : 0)
            : (t, st) => (st.x > 17 ? rival.sweep : 0);
          const sim = cloneEnd(end);
          deliver(sim, sheet, team, angle, basePower * pf, spin, plan);
          let v = evaluate(sim, team);
          if (aim.kind === "takeout") v += rival.agg * 0.25;
          if (sweepMode > 0) v -= 0.18; // rails help the next thrower too
          candidates.push({ angle, power: basePower * pf, spin, sweepMode, kind: aim.kind, v });
        }
      }
    }
  }
  candidates.sort((a, b) => b.v - a.v);
  const pick = candidates[0];
  const err = (1 - rival.acc) * 0.035;
  return {
    ...pick,
    angle: pick.angle + (rng() - 0.5) * 2 * err,
    power: pick.power * (1 + (rng() - 0.5) * 2 * err * 1.6),
    sweepPlan: pick.sweepMode === 0 ? () => 0
      : pick.sweepMode === 1 ? (t) => (t < 2.2 ? rival.sweep : 0)
      : (t, st) => (st.x > 17 ? rival.sweep : 0),
  };
}

// Predict a human throw for the aim guide: dotted path points, no sweeping.
export function predictPath(end, sheet, team, angle, power, spin) {
  const sim = cloneEnd(end);
  const stone = { team, x: HACK_X, y: 0, spin, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power, onRail: false };
  sim.stones.push(stone);
  const pts = [];
  for (let t = 0; t < 30; t += 1 / 60) {
    step(sim, sheet, 1 / 60, 0, stone);
    if (Math.round(t * 60) % 6 === 0) pts.push({ x: stone.x, y: stone.y });
    if (!anyMoving(sim)) break;
  }
  return { pts, rest: { x: stone.x, y: stone.y, out: !!stone.out } };
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Forecast the two sweep choices for the aim decision cards: throw the same
// stone on a clone with no sweeping and with hard sweeping, and report where
// each rests, how far it finishes from the button, who would sit, and how
// many metres of rail the hard sweep hands to the next thrower.
export function forecastSweepChoice(end, sheet, team, angle, power, spin) {
  const run = (sweep) => {
    const sim = cloneEnd(end);
    const before = sim.railMetres[team];
    const { stone } = deliver(sim, sheet, team, angle, power, spin, (t, st) => (st.x > 14 ? sweep : 0));
    const sc = scoreEnd(sim);
    return {
      rest: { x: stone.x, y: stone.y, out: !!stone.out },
      buttonDist: distToButton(stone),
      railLaid: sim.railMetres[team] - before,
      sittingTeam: sc.team, sittingPoints: sc.points,
    };
  };
  const noSweep = run(0), sweepHard = run(0.9);
  return { noSweep, sweepHard, carry: sweepHard.rest.x - noSweep.rest.x };
}
