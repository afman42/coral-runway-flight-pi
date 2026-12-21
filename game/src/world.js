// world.js — the deterministic volcano coast: terrain height field, biomes, lagoon, town,
// cliff runway, beacon rings, rescue rafts and clouds. Everything here is pure maths on (x, z)
// so the same seed always gives the same coast.

import { PALETTE, smoothstep, mixColor, clamp } from './config.js';

const TAU = Math.PI * 2;

export const VOLCANO = { x: 500, z: 1450, r: 1250, h: 900 };
export const HEADLAND = { x: -1080, z: 520, rx: 720, rz: 780, top: 152 };
export const LAGOON = { x: -1290, z: -620, rx: 265, rz: 350 };
export const TOWN = { x: -1010, z: -420, r: 320 };

export const RUNWAY = {
  x: -1080,
  z: 520,
  elev: 152,
  heading: 20 * (Math.PI / 180),
  length: 900,
  width: 62,
};

// Unit vector along the runway heading (x east, z north).
RUNWAY.dirX = Math.sin(RUNWAY.heading);
RUNWAY.dirZ = Math.cos(RUNWAY.heading);

export function coastX(z) {
  return -1000 + 340 * Math.sin(z * 0.0006) + 130 * Math.sin(z * 0.0017 + 0.9);
}

// ---- deterministic value noise ------------------------------------------------

const hash = (i, j, s) => {
  let n = (i * 374761393 + j * 668265263 + s * 2147483647) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return ((n >>> 0) % 65536) / 65536;
};

export function vnoise(x, z, s = 0) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi, s);
  const b = hash(xi + 1, zi, s);
  const c = hash(xi, zi + 1, s);
  const d = hash(xi + 1, zi + 1, s);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

export function fbm(x, z, oct = 3, s = 0) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x * f, z * f, s + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

// ---- lava river ----------------------------------------------------------------

// A hot channel from the summit crater down the south-west flank to the shore.
export const LAVA_PATH = [
  [505, 1470],
  [470, 1350],
  [400, 1210],
  [340, 1090],
  [260, 980],
  [150, 900],
  [60, 830],
  [-40, 790],
  [-150, 730],
  [-260, 690],
];

function lavaDistance(x, z) {
  let best = 1e9;
  for (let i = 0; i < LAVA_PATH.length - 1; i++) {
    const [ax, az] = LAVA_PATH[i];
    const [bx, bz] = LAVA_PATH[i + 1];
    const vx = bx - ax;
    const vz = bz - az;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
    const px = ax + vx * t;
    const pz = az + vz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

// ---- runway geometry ------------------------------------------------------------

// local (along, across) metres relative to the strip centre
export function runwayLocal(x, z) {
  const dx = x - RUNWAY.x;
  const dz = z - RUNWAY.z;
  return {
    along: dx * RUNWAY.dirX + dz * RUNWAY.dirZ,
    across: dx * RUNWAY.dirZ - dz * RUNWAY.dirX,
  };
}

export function onRunway(x, z, pad = 0) {
  const l = runwayLocal(x, z);
  return Math.abs(l.along) < RUNWAY.length / 2 + pad && Math.abs(l.across) < RUNWAY.width / 2 + pad;
}

// ---- the height field -----------------------------------------------------------

export function heightAt(x, z) {
  const shore = x - coastX(z);
  const land = smoothstep(-60, 320, shore);
  let h = -44 + land * 112;

  // rolling coastal hills
  if (land > 0.02) {
    h += land * (46 * Math.sin(x * 0.0021 + 1.3) * Math.sin(z * 0.0018 - 0.6) + 30 * (fbm(x * 0.006, z * 0.006, 3, 5) - 0.5));
  }

  // volcano cone with a small crater
  const vr = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  if (vr < VOLCANO.r * 1.05) {
    const t = clamp(1 - vr / VOLCANO.r, 0, 1);
    const ridge = 0.86 + 0.28 * fbm(x * 0.0035, z * 0.0035, 3, 9);
    h += VOLCANO.h * Math.pow(t, 1.55) * ridge;
    if (vr < 110) h -= 60 * (1 - vr / 110);
  }

  // cliff-top headland carrying the runway
  const hd = Math.hypot((x - HEADLAND.x) / HEADLAND.rx, (z - HEADLAND.z) / HEADLAND.rz);
  if (hd < 1.25) {
    const top = HEADLAND.top * clamp((1.02 - hd) / 0.2, 0, 1);
    h = Math.max(h, top + 18 * land * (fbm(x * 0.01, z * 0.01, 2, 3) - 0.5));
  }

  // coral lagoon: shallow turquoise water with a pale reef ring
  const lx = (x - LAGOON.x) / LAGOON.rx;
  const lz = (z - LAGOON.z) / LAGOON.rz;
  const lr = Math.hypot(lx, lz);
  if (lr < 1.45 && h < 0) {
    if (lr < 1) {
      h = Math.min(h, -4.4 + 1.6 * fbm(x * 0.01, z * 0.01, 2, 11));
    } else if (lr < 1.18) {
      h = Math.min(h, -1.1 + 0.6 * fbm(x * 0.02, z * 0.02, 2, 13));
    }
  }

  // flatten the strip itself
  const rl = runwayLocal(x, z);
  const aw = Math.abs(rl.across);
  const al = Math.abs(rl.along);
  if (aw < 150 && al < 560) {
    const k = smoothstep(150, 72, aw) * smoothstep(560, 490, al);
    h = h + (RUNWAY.elev - h) * k;
  }
  return h;
}

// ---- colour by biome ------------------------------------------------------------

const C = PALETTE;

export function surfaceColor(x, z, h, dhdx = 0, dhdz = 0) {
  const shade = clamp(0.5 + dhdz * 0.006 - dhdx * 0.004, 0, 1.15);
  if (h < -0.3) {
    const depth = -h;
    const lx = (x - LAGOON.x) / LAGOON.rx;
    const lz = (z - LAGOON.z) / LAGOON.rz;
    const lr = Math.hypot(lx, lz);
    if (lr < 1.16 && depth < 9) {
      const t = clamp(depth / 6, 0, 1);
      let c = mixColor(C.lagoonPale, C.lagoon, t);
      if (lr > 0.9 && lr < 1.16) c = mixColor(c, C.reef, 0.55);
      if (lr > 1.06 && lr < 1.2) c = mixColor(c, C.foam, 0.7);
      return c;
    }
    const t = clamp(depth / 90, 0, 1);
    let c = mixColor(C.sea, C.seaDeep, t);
    if (depth < 5) c = mixColor(C.foam, c, clamp(depth / 5, 0, 1));
    return c;
  }
  if (h < 3.2) {
    const t = clamp(h / 3.2, 0, 1);
    return mixColor(C.foam, C.beach, t * 0.8 + 0.2);
  }
  if (h < 7.5) return mixColor(C.beach, C.beachPale, clamp((h - 3.2) / 4.3, 0, 1));

  // the lava channel wins over everything on the flank
  const lavaD = lavaDistance(x, z);
  if (lavaD < 30 && h > 40) {
    if (lavaD < 11) return mixColor(C.lavaHot, C.lava, clamp(lavaD / 11, 0, 1) * 0.6);
    return mixColor(C.lava, C.ash, clamp((lavaD - 11) / 19, 0, 1));
  }

  const n = fbm(x * 0.012, z * 0.012, 2, 21);
  if (h > 470) return mixColor(C.rock, mixColor(C.rockLit, C.ash, 0.4), clamp(n * 1.2, 0, 1));
  if (h > 300) return mixColor(C.rockLit, C.rock, clamp(n, 0, 1) * 0.8);
  if (h > 160) return mixColor(C.forest, C.grass, clamp(n * 1.4, 0, 1) * shade);
  let c = mixColor(C.grass, C.grassLit, clamp(n * 1.5, 0, 1));
  if (n < 0.42) c = mixColor(c, C.forest, 0.5);
  return mixColor(c, C.grassLit, clamp(shade - 0.5, 0, 0.5) * 0.4);
}

// ---- mission furniture ----------------------------------------------------------

const groundAt = (x, z) => Math.max(heightAt(x, z), 0);

const RING_COURSE = [
  [-1130, -1950],
  [-1180, -1500],
  [-1250, -1050],
  [-1320, -640],
  [-1210, -170],
  [-1040, 380],
  [-700, 800],
  [-360, 1240],
];

export const RINGS = RING_COURSE.map(([x, z], i) => {
  const g = groundAt(x, z);
  return { x, z, y: g + 165 + (i % 2) * 18, r: 62, index: i };
});

// Neighbouring ring gives the pass direction used for plane-plane crossing tests.
RINGS.forEach((r, i) => {
  const prev = i === 0 ? { x: -1130, z: -2450, y: r.y } : RINGS[i - 1];
  const dx = r.x - prev.x;
  const dz = r.z - prev.z;
  const dy = r.y - prev.y;
  const len = Math.hypot(dx, dz) || 1;
  r.nx = dx / len;
  r.nz = dz / len;
  r.ny = dy / len;
});

export const RING_START = { x: -1130, z: -2450, y: groundAt(-1130, -2450) + 190 };

const RAFT_SPOTS = [
  [-1330, -800],
  [-1190, -470],
  [-1380, -330],
];

export const RAFTS = RAFT_SPOTS.map(([x, z], i) => ({ x, z, y: 1.2, index: i, lit: false }));

// Town: a deterministically placed cluster of houses following the coast terrace.
export const HOUSES = (() => {
  const out = [];
  for (let i = 0; i < 34; i++) {
    const a = vnoise(i * 3.1, 7.7, 31);
    const b = vnoise(i * 1.7, 3.3, 37);
    const z = TOWN.z - 150 + (b - 0.5) * 470;
    const shore = coastX(z);
    const x = shore + 60 + a * 240;
    const h = heightAt(x, z);
    if (h < 8 || h > 90) continue;
    out.push({ x, z, y: h, w: 16 + a * 12, d: 14 + b * 10, hgt: 8 + a * 8, roof: a > 0.45 });
  }
  return out;
})();

export const LIGHTHOUSE = { x: -1205, z: -240, y: Math.max(heightAt(-1205, -240), 2) };

export const BOATS = [
  { x: -1180, z: -1050, heading: 0.6 },
  { x: -1400, z: -900, heading: 2.1 },
  { x: -980, z: -700, heading: -1.2 },
];

export const CLOUDS = (() => {
  const out = [];
  for (let i = 0; i < 22; i++) {
    const a = vnoise(i * 5.3, 11.1, 41);
    const b = vnoise(i * 2.9, 7.3, 43);
    const c = vnoise(i * 1.3, 5.1, 47);
    out.push({
      x: -2600 + a * 5200,
      z: -2800 + b * 6200,
      y: 520 + c * 900,
      w: 240 + a * 420,
      h: 60 + b * 90,
      alpha: 0.32 + c * 0.34,
    });
  }
  return out;
})();

export const BIRDS = (() => {
  const out = [];
  for (let i = 0; i < 9; i++) {
    const a = vnoise(i * 9.1, 2.7, 53);
    const b = vnoise(i * 4.3, 8.9, 59);
    out.push({
      x: -1250 + a * 500,
      z: -900 + b * 620,
      y: 70 + a * 90,
      phase: a * TAU,
      radius: 30 + b * 40,
    });
  }
  return out;
})();

// Beacon column at the next ring + a guide arrow are computed in physics/render from RINGS.

export function groundHeight(x, z) {
  return heightAt(x, z);
}
