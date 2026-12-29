// Playtest: full AI-vs-AI matches, rail mechanic proof, scoring, content counts.
import assert from "node:assert";
import { RIVALS, CUPS, SHEETS, STONE_SETS, TRICK_SHOTS, END_MEDALS, TRICK_STARS_TOTAL } from "../game/src/data.js";
import {
  newEnd, deliver, scoreEnd, aiChoose, mulberry, HOUSE_X, distToButton,
} from "../game/src/engine.js";

assert.equal(RIVALS.length, 24, "24 skips");
assert.equal(CUPS.length, 4, "4 cups");
assert.ok(CUPS.every((c) => c.skips.length === 6), "6 skips per cup");
assert.equal(new Set(RIVALS.map((r) => r.name)).size, 24, "unique skip names");
assert.ok(RIVALS.every((r, i) => i === 0 || RIVALS[i - 1].acc <= r.acc), "ladder sorted by accuracy");
assert.equal(RIVALS.at(-1).name, "The Trackmaster", "Trackmaster last");
assert.equal(SHEETS.length, 12, "12 sheets");
assert.equal(TRICK_SHOTS.length, 72, "72 trick shots");
assert.equal(new Set(TRICK_SHOTS.map((t) => t.name)).size, 72, "unique trick names");
assert.equal(STONE_SETS.length, 16, "16 stone sets");
assert.equal(END_MEDALS.length, 144, "144 end-medals");
assert.equal(TRICK_STARS_TOTAL, 216, "216 trick stars");
console.log("content counts OK: 24 skips, 4 cups, 12 sheets, 72 tricks, 216 stars, 144 medals, 16 stone sets");

// 1) Sweeping carries AND lays a rail; the next stone rides it further.
{
  const sheet = SHEETS[0];
  const plain = newEnd();
  const a = deliver(plain, sheet, 0, 0, 5.6, 1, () => 0);
  const swept = newEnd();
  const b = deliver(swept, sheet, 0, 0, 5.6, 1, (t) => (t < 3 ? 0.9 : 0));
  assert.ok(b.stone.x > a.stone.x + 1.5, `sweep carry ${a.stone.x.toFixed(1)} -> ${b.stone.x.toFixed(1)}`);
  assert.ok(swept.rails.length > 20, `rail segments laid: ${swept.rails.length}`);
  assert.ok(swept.railMetres[0] > 6, `rail metres ${swept.railMetres[0].toFixed(1)}`);
  // Rival throws the identical shot onto the painted lane vs bare ice.
  const bare = newEnd();
  const c = deliver(bare, sheet, 1, 0, 5.2, 1, () => 0);
  const ridesBefore = swept.railRides[1];
  const d = deliver(swept, sheet, 1, 0, 5.2, 1, () => 0);
  assert.ok(swept.railRides[1] > ridesBefore, "rival stone rode the rail");
  assert.ok(d.stone.x > c.stone.x + 0.4, `rail ride carry ${c.stone.x.toFixed(1)} -> ${d.stone.x.toFixed(1)}`);
  console.log(`rail proof OK: sweep +${(b.stone.x - a.stone.x).toFixed(1)}m, rival ride +${(d.stone.x - c.stone.x).toFixed(1)}m, ${swept.rails.length} segments`);
}

// 2) Scoring: closest team only, count stones inside rival's best.
{
  const end = newEnd();
  const put = (team, x, y) => end.stones.push({ team, x, y, vx: 0, vy: 0 });
  put(0, HOUSE_X + 0.1, 0); put(0, HOUSE_X + 0.7, 0.3); put(1, HOUSE_X - 1.0, 0); put(0, HOUSE_X + 1.4, 0);
  const sc = scoreEnd(end);
  assert.equal(sc.team, 0); assert.equal(sc.points, 2);
  console.log("scoring OK: 2 points, third stone beyond rival best does not count");
}

// 3) Full matches AI vs AI on every sheet: ends finish, scores sane, rails used.
for (let s = 0; s < SHEETS.length; s++) {
  const rng = mulberry(100 + s);
  const sheet = SHEETS[s];
  const scores = [0, 0];
  let hammer = 1, totalRail = 0, totalRides = 0, burned = 0;
  for (let e = 0; e < 6; e++) {
    const end = newEnd();
    let turn = 1 - hammer;
    for (let i = 0; i < 8; i++) {
      const rival = RIVALS[(s * 2 + turn * 5) % RIVALS.length];
      const shot = aiChoose(end, sheet, turn, rival, rng);
      const res = deliver(end, sheet, turn, shot.angle, shot.power, shot.spin, shot.sweepPlan);
      assert.ok(Number.isFinite(res.stone.x) && Number.isFinite(res.stone.y), "finite stone");
      turn = 1 - turn;
    }
    const sc = scoreEnd(end);
    if (sc.team !== -1) { scores[sc.team] += sc.points; hammer = 1 - sc.team; }
    totalRail += end.railMetres[0] + end.railMetres[1];
    totalRides += end.railRides[0] + end.railRides[1];
    burned += end.burned;
    for (const st of end.stones) assert.ok(!Number.isNaN(st.x + st.y), "no NaN");
  }
  assert.ok(scores[0] + scores[1] >= 3, `sheet ${sheet.name} scored ${scores}`);
  assert.ok(totalRail > 20, `sheet ${sheet.name} rail laid ${totalRail.toFixed(0)}m`);
  console.log(`match ${sheet.name}: ${scores[0]}-${scores[1]}, rail ${totalRail.toFixed(0)}m, rides ${totalRides}, burned ${burned}`);
}

// 4) Trick shots: setups valid, stones inside sheet, goals named.
for (const t of TRICK_SHOTS) {
  assert.ok(t.name && t.goalText, "named trick");
  for (const st of t.stones) assert.ok(st.x > 15 && st.x < 27 && Math.abs(st.y) < 2.6, "trick stone on sheet");
}
console.log("trick setups OK");
console.log("ALL PASS");
