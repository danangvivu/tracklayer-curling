// TRACKLAYER content: 24 rival skips in 4 cups, 12 sheets, 72 trick shots,
// 16 stone sets, 216 trick stars, 144 end-medals.
// Every count the title and HUD claim is counted from these tables.

const BASE_RIVALS = [
  { name: "Pippa Frost", club: "Millpond CC", style: "Draw artist", acc: 0.62, agg: 0.25, sweep: 0.5, quote: "I paint lanes. Then I ride yours.", hue: "#7fd4ff" },
  { name: "Old Tam Reid", club: "Granite Steps", style: "Guard keeper", acc: 0.66, agg: 0.3, sweep: 0.55, quote: "A guard is a promise.", hue: "#ffd27f" },
  { name: "June Okafor", club: "Harbour Lights", style: "Rail rider", acc: 0.7, agg: 0.45, sweep: 0.8, quote: "Your lane, my stone.", hue: "#9dffb0" },
  { name: "Marco Venn", club: "Venn & Sons", style: "Takeout smith", acc: 0.72, agg: 0.75, sweep: 0.5, quote: "Nothing sits in my house.", hue: "#ff9d9d" },
  { name: "Sanna Lind", club: "North Window", style: "Freeze specialist", acc: 0.76, agg: 0.4, sweep: 0.65, quote: "Close is a kind of lock.", hue: "#c9b8ff" },
  { name: "Deshawn Cole", club: "Coleworks", style: "Heavy hitter", acc: 0.74, agg: 0.85, sweep: 0.6, quote: "Weight solves most problems.", hue: "#ffb27f" },
  { name: "Aiko Mori", club: "Still Water", style: "Curl reader", acc: 0.8, agg: 0.45, sweep: 0.7, quote: "The ice bends. I listen.", hue: "#8ff2e4" },
  { name: "Bruno Hale", club: "Hale Quarry", style: "Rail builder", acc: 0.79, agg: 0.55, sweep: 0.95, quote: "Sweep early, ride late.", hue: "#f2e38f" },
  { name: "Freya Nilsen", club: "Fjord Line", style: "End manager", acc: 0.83, agg: 0.5, sweep: 0.75, quote: "Hammer is a budget. Spend it last.", hue: "#a8c8ff" },
  { name: "Kofi Mensah", club: "Mensah Bros", style: "Double hunter", acc: 0.84, agg: 0.8, sweep: 0.7, quote: "Two stones, one sound.", hue: "#ffc4e1" },
  { name: "Ingrid Voss", club: "Voss Atelier", style: "Button thief", acc: 0.88, agg: 0.6, sweep: 0.85, quote: "The button is never yours for long.", hue: "#b8ffd9" },
  { name: "The Trackmaster", club: "Last Sheet", style: "Lays rails, rides yours", acc: 0.92, agg: 0.7, sweep: 1.0, quote: "Every lane you paint ends at my stone.", hue: "#ffffff" },
];

// 12 more skips, interleaved into the ladder by accuracy so the climb
// stays smooth from club ice to the Trackmaster.
const NEW_RIVALS = [
  { name: "Wren Halloway", club: "Halloway Rink", style: "Lane scout", acc: 0.64, agg: 0.35, sweep: 0.6, quote: "I read lanes before stones.", hue: "#a5f3fc" },
  { name: "Petr Novak", club: "Novak Granite", style: "Peel artist", acc: 0.68, agg: 0.65, sweep: 0.45, quote: "Guards are just stones leaving.", hue: "#fda4af" },
  { name: "Mara Quinn", club: "Quinn Harbour", style: "Corner guard", acc: 0.71, agg: 0.3, sweep: 0.7, quote: "Hide behind mine. I dare you.", hue: "#86efac" },
  { name: "Silas Brandt", club: "Brandt Works", style: "Rail cutter", acc: 0.73, agg: 0.55, sweep: 0.4, quote: "Your rail ends where I say.", hue: "#fcd34d" },
  { name: "Yuki Tanaka", club: "Tanaka Ice", style: "Soft draw", acc: 0.75, agg: 0.35, sweep: 0.75, quote: "Weight is a whisper.", hue: "#f9a8d4" },
  { name: "Ruth Adeyemi", club: "Adeyemi CC", style: "Double hunter", acc: 0.77, agg: 0.7, sweep: 0.65, quote: "Two at once, or not at all.", hue: "#93c5fd" },
  { name: "Elias Ford", club: "Ford Foundry", style: "Heavy peel", acc: 0.78, agg: 0.8, sweep: 0.55, quote: "Clear the porch. All of it.", hue: "#fdba74" },
  { name: "Noor Haddad", club: "Haddad Lights", style: "Freeze reader", acc: 0.81, agg: 0.45, sweep: 0.8, quote: "Touch nothing. Sit on everything.", hue: "#c4b5fd" },
  { name: "Greta Holm", club: "Holm Fjord", style: "End manager", acc: 0.82, agg: 0.5, sweep: 0.85, quote: "Blank ends are wins in pencil.", hue: "#67e8f9" },
  { name: "Dario Fenn", club: "Fenn & Rail", style: "Rail rider", acc: 0.85, agg: 0.6, sweep: 0.9, quote: "Paint it. I will drive it.", hue: "#fde047" },
  { name: "Alma Reyes", club: "Reyes Arena", style: "Button thief", acc: 0.86, agg: 0.65, sweep: 0.8, quote: "Last stone, my house.", hue: "#fca5a5" },
  { name: "Vera Kade", club: "Kade Atelier", style: "Lane architect", acc: 0.9, agg: 0.6, sweep: 0.95, quote: "I do not ride lanes. I design them.", hue: "#e9d5ff" },
];
export const RIVALS = [...BASE_RIVALS, ...NEW_RIVALS].sort((a, b) => a.acc - b.acc);

// 4 cups, 6 skips each: clear a cup's six to lift it.
export const CUPS = ["Millpond Cup", "Harbour Cup", "Aurora Cup", "Trackmaster Cup"]
  .map((name, i) => ({ name, skips: RIVALS.slice(i * 6, i * 6 + 6).map((r) => r.name) }));

export const SHEETS = [
  { name: "Millpond", friction: 0.68, curl: 0.16, railGrip: 2.6, railCarry: 0.16, ice: "#dceef7", trim: "#2b6cb0", note: "Honest ice. Rails hold all end." },
  { name: "Harbour Glass", friction: 0.6, curl: 0.2, railGrip: 3.1, railCarry: 0.2, ice: "#d8f3ee", trim: "#0f766e", note: "Slick and bendy. Rails pull hard." },
  { name: "Quarry Heavy", friction: 0.78, curl: 0.12, railGrip: 2.2, railCarry: 0.12, ice: "#e8e4d8", trim: "#92400e", note: "Slow ice. Sweep or fall short." },
  { name: "Aurora Rink", friction: 0.64, curl: 0.24, railGrip: 2.9, railCarry: 0.18, ice: "#e2e0f7", trim: "#6d28d9", note: "Big curl. Paint curved lanes." },
  { name: "Fjord Line", friction: 0.58, curl: 0.14, railGrip: 3.4, railCarry: 0.24, ice: "#dbeafe", trim: "#1d4ed8", note: "Fastest sheet. Rails are motorways." },
  { name: "The Last Sheet", friction: 0.66, curl: 0.19, railGrip: 3.0, railCarry: 0.2, ice: "#f3e8ee", trim: "#9d174d", note: "Championship ice, no excuses." },
  { name: "Cinder Path", friction: 0.74, curl: 0.1, railGrip: 2.4, railCarry: 0.13, ice: "#e7e5e4", trim: "#44403c", note: "Gritty and straight. Rails fade fast." },
  { name: "Saltmarsh", friction: 0.62, curl: 0.22, railGrip: 3.2, railCarry: 0.21, ice: "#ecfccb", trim: "#3f6212", note: "Bendy green ice. Paint wide curves." },
  { name: "Ember Hall", friction: 0.7, curl: 0.15, railGrip: 2.7, railCarry: 0.15, ice: "#ffedd5", trim: "#c2410c", note: "Warm hall, honest carry." },
  { name: "Violet Deep", friction: 0.59, curl: 0.26, railGrip: 3.3, railCarry: 0.22, ice: "#ede9fe", trim: "#5b21b6", note: "Most curl in the building." },
  { name: "Ironbridge", friction: 0.8, curl: 0.11, railGrip: 2.1, railCarry: 0.11, ice: "#e2e8f0", trim: "#334155", note: "Slowest sheet. Hit weight or nothing." },
  { name: "Glasshouse", friction: 0.56, curl: 0.18, railGrip: 3.5, railCarry: 0.25, ice: "#cffafe", trim: "#155e75", note: "Fastest rails anywhere. Handle with care." },
];

export const STONE_SETS = [
  { name: "Club Red", a: "#e23b3b", b: "#f6c453" },
  { name: "Harbour Teal", a: "#0e9594", b: "#f4845f" },
  { name: "Aurora", a: "#7c3aed", b: "#22c55e" },
  { name: "Quarry Ochre", a: "#d97706", b: "#334155" },
  { name: "Fjord Blue", a: "#2563eb", b: "#e2e8f0" },
  { name: "Rose Granite", a: "#db2777", b: "#0f766e" },
  { name: "Midnight", a: "#1e293b", b: "#facc15" },
  { name: "Trackmaster Gold", a: "#b45309", b: "#111827" },
  { name: "Cinder", a: "#57534e", b: "#f97316" },
  { name: "Saltmarsh", a: "#65a30d", b: "#fef9c3" },
  { name: "Ember", a: "#ea580c", b: "#1c1917" },
  { name: "Violet Deep", a: "#6d28d9", b: "#f0abfc" },
  { name: "Ironbridge", a: "#475569", b: "#38bdf8" },
  { name: "Glasshouse", a: "#0891b2", b: "#ecfeff" },
  { name: "Copper Lane", a: "#b45309", b: "#134e4a" },
  { name: "Championship White", a: "#f8fafc", b: "#b91c1c" },
];

// 72 trick shots, generated from named templates so every one is a real,
// distinct setup: guards to bend around, stones to remove, buttons to steal.
const TRICK_NAMES = [
  "First Lane", "Around the Guard", "Button Thief", "Double Trouble", "The Long Ride",
  "Freeze Frame", "Guarded House", "Rail to Nowhere", "Split the Pair", "Hammer Time",
  "Thin Ice", "The Detour", "Peel It Off", "Corner Pocket", "Two Guards Deep",
  "Ride It Home", "The Borrowed Lane", "Nose Hit", "Draw to the Four", "Clear the Porch",
  "Bend, Don't Break", "The Squeeze", "Last Stone Wins", "Paint It Curved", "Triple Threat",
  "The Quiet Draw", "Smash and Stay", "Lane Change", "Behind the Wall", "The Gambler",
  "Thread the Needle", "Heavy Weather", "The Understudy", "Final End", "Trackmaster's Test", "One Stone, One Lane",
  "Cinder Draw", "Saltmarsh Bend", "Ember Peel", "Violet Curl", "Ironbridge Weight", "Glasshouse Glide",
  "The Second Lane", "Borrowed Motorway", "Guard Swap", "Button or Bust", "Rail Reversal", "Silent Sweep",
  "Two Rails Cross", "The Long Guard", "Corner to Corner", "Freeze the Thief", "Peel and Sit", "Hammer's Shadow",
  "Paint It Twice", "The Narrow Gate", "Double Rail", "Last Guard Standing", "Curved Confession", "The Cheap Lane",
  "Stone Cold Draw", "Rival's Road", "Sweep Late", "Sweep Never", "The Painted Trap", "House Party",
  "One More End", "The Architect", "Vera's Design", "Cup Final Stone", "Lane of Last Resort", "The Final Rail",
];
const GOALS = ["button", "remove", "score2", "draw", "remove", "button"];

export function trickShot(i) {
  const seed = (i * 2654435761) % 1000 / 1000;
  const goal = GOALS[i % GOALS.length];
  const stones = [];
  const guardCount = 1 + (i % 3);
  for (let g = 0; g < guardCount; g++) {
    stones.push({ team: g % 2 ? 0 : 1, x: 19.6 + g * 1.15 + seed * 0.5, y: (g - 1) * 0.85 + (seed - 0.5) * 0.6 });
  }
  if (goal === "remove" || goal === "score2" || goal === "button") {
    stones.push({ team: 1, x: 24 + (seed - 0.5) * 0.7, y: (seed - 0.5) * 1.1 });
  }
  if (goal === "score2") stones.push({ team: 0, x: 24.55, y: 0.75 });
  if (i % 4 === 3) stones.push({ team: 1, x: 23.2, y: -1.25 });
  const goalText = {
    button: "Finish closest to the button",
    remove: "Remove every rival stone from the house",
    score2: "Score 2 with this end",
    draw: "Draw into the house, past the guards",
  }[goal];
  return { id: i, name: TRICK_NAMES[i], goal, goalText, stones, playerStones: goal === "score2" ? 2 : 1, sheet: i % SHEETS.length };
}

export const TRICK_SHOTS = TRICK_NAMES.map((_, i) => trickShot(i));

// 144 end-medals: win each of the 6 ends against each of the 24 skips.
// 216 trick stars: 3 stars on each of the 72 trick shots.
export const END_MEDALS = RIVALS.flatMap((r, ri) =>
  [1, 2, 3, 4, 5, 6].map((end) => ({ id: `${ri}-${end}`, rival: r.name, end, label: `Win end ${end} vs ${r.name}` })));
export const TRICK_STARS_TOTAL = TRICK_SHOTS.length * 3;

export const SCALE_STRIP = `${RIVALS.length} SKIPS · ${CUPS.length} CUPS · ${SHEETS.length} SHEETS · ${TRICK_SHOTS.length} TRICK SHOTS · ${TRICK_STARS_TOTAL} STARS · ${END_MEDALS.length} END-MEDALS · ${STONE_SETS.length} STONE SETS`;
