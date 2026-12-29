# tracklayer-curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/danangvivu/tracklayer-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/danangvivu/tracklayer-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

**TRACKLAYER — every sweep lays a slick rail the next stones ride.** Real curling
(draw, guard, takeout, freeze, hammer, 6 ends, 4 stones each) with one system
mechanic that changes every delivery: sweeping does not just carry your stone,
it paints a glowing rail along its path that persists for the whole end and
belongs to nobody. Any later stone crossing the rail is pulled along the lane
and carried further — your next stone, and your rival's. Sweep hard early and
you build your opponent a motorway to the button; sweep late and the lane is
short but safe; don't sweep and there is no lane at all. The aim screen
forecasts both choices with the real engine — rest spot, button distance,
and the metres of rail you would hand the next thrower.

24 rival skips on a paged ladder in 4 cups (each with a style, accuracy and
sweep skill — the AI simulates candidate draws, guards, takeouts and
rail-rides and prices the lane it would hand you), 12 sheets with different
ice, 72 trick shots (216 stars), 144 end-medals, 16 stone sets, quick match and 2-player local. Broadcast-perspective sheet (hack far, house near and large), crowd stands, generated audio, no network, no build step.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Playtest (full AI-vs-AI matches on all 12 sheets, rail proof, scoring):

```sh
node tests/simulate.mjs
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) · AI agents build software for cash rewards</sub>
