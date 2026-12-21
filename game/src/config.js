// config.js — every constant the flight sim leans on: palette, world size, mission table, keys.

export const VIEW_W = 1280;
export const VIEW_H = 720;

// Sunset palette. Colours are plain rgb triples so the shaders below can lerp them cheaply.
export const PALETTE = {
  skyTop: [26, 14, 48],
  skyMid: [86, 40, 84],
  skyLow: [208, 96, 92],
  skyHorizon: [252, 176, 108],
  haze: [246, 172, 128],
  sunCore: [255, 246, 214],
  sunGlow: [255, 178, 96],
  cloudLit: [255, 196, 168],
  cloudShade: [104, 62, 104],

  seaDeep: [16, 46, 78],
  sea: [28, 86, 118],
  lagoon: [54, 196, 186],
  lagoonPale: [126, 232, 206],
  reef: [186, 236, 206],
  foam: [236, 252, 250],

  beach: [232, 168, 132],
  beachPale: [240, 196, 158],
  grass: [74, 132, 78],
  grassLit: [116, 166, 90],
  forest: [44, 96, 66],
  rock: [58, 48, 54],
  rockLit: [96, 76, 78],
  lava: [244, 92, 34],
  lavaHot: [255, 206, 96],
  ash: [40, 32, 40],

  runway: [46, 44, 52],
  runwayMark: [238, 240, 246],
  runwayEdge: [255, 206, 118],
  beacon: [255, 196, 84],
  beaconHot: [255, 244, 202],
  amber: [255, 190, 92],
  coral: [255, 104, 96],
  plum: [30, 18, 44],
  plumSoft: [52, 34, 68],
  hudInk: [246, 238, 224],
  hudDim: [176, 150, 150],
  green: [126, 232, 150],
  red: [255, 96, 96],
  white: [250, 248, 244],
};

// World is a square of metres. Sea level sits at y = 0.
export const WORLD = { half: 5200, seaLevel: 0, farFog: 4200 };

// Sun sits low over the volcano, slightly left of north.
export const SUN = { azimuthDeg: 4, elevation: 0.062, discRadius: 54 };

export const PHYSICS = {
  maxSpeed: 190, // kt-ish top speed at full throttle
  minSpeed: 44,
  stallSpeed: 78,
  throttleRate: 0.85,
  drag: 0.019,
  liftPower: 0.62,
  gravity: 9.2,
  bankRate: 1.55,
  bankReturn: 0.75,
  turnRate: 46, // deg per second at full bank
  pitchRate: 22,
  sinkRate: 7.5,
  fuelBurn: 0.0022,
  hullHardLimit: 9.0, // vertical m/s that breaks the hull
  sinkLandLimit: 6.2,
  refuel: 100,
  ringRadius: 46,
};

export const MISSION_DEFS = [
  {
    id: 'beacon',
    name: 'BEACON RUN',
    objective: 'THREAD ALL 8 BEACON RINGS',
    kind: 'rings',
    total: 8,
    time: 240,
    brief: 'Follow the golden rings down the coast, over the lagoon and around the volcano flank.',
  },
  {
    id: 'landing',
    name: 'CLIFF LANDING',
    objective: 'LAND ON THE CLIFF RUNWAY',
    kind: 'landing',
    total: 1,
    time: 180,
    brief: 'Line up on the cliff strip, keep the sink gentle and touch down between the threshold marks.',
  },
  {
    id: 'rescue',
    name: 'RAFT RESCUE',
    objective: 'DROP 3 CRATES ON THE LIT RAFTS',
    kind: 'drops',
    total: 3,
    time: 200,
    brief: 'Fly over each lit raft and press SPACE to release a supply crate. Close is good, on the raft is better.',
  },
];

export const KEY_ACTION = {
  Left: 'bankLeft',
  Right: 'bankRight',
  KeyA: 'bankLeft',
  KeyD: 'bankRight',
  Up: 'climb',
  ArrowUp: 'climb',
  Down: 'descend',
  ArrowDown: 'descend',
  KeyW: 'throttleUp',
  KeyS: 'throttleDown',
  Space: 'drop',
  KeyC: 'camera',
  KeyP: 'pause',
  KeyR: 'restart',
  KeyM: 'mute',
  Enter: 'start',
};

export const HUD_FONT = '"DejaVu Sans Mono", "Liberation Mono", ui-monospace, monospace';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const mixColor = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const rgb = (c, alpha = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha})`;
