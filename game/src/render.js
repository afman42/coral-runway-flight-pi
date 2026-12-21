// render.js — pseudo-3D painter for Coral Runway. Everything is drawn with canvas 2D: the sky and
// sun, layered clouds, a projected terrain grid of flat-shaded quads (painter's algorithm from far
// to near), the lagoon and lava river, the cliff runway and its lights, the town, beacon rings and
// the rescue plane itself, in chase or cockpit view.

import { VIEW_W, VIEW_H, PALETTE, SUN, PHYSICS, clamp, lerp, mixColor, rgb, smoothstep } from './config.js';
import {
  heightAt,
  surfaceColor,
  RINGS,
  RAFTS,
  HOUSES,
  LIGHTHOUSE,
  BOATS,
  CLOUDS,
  BIRDS,
  RUNWAY,
  LAVA_PATH,
  VOLCANO,
  onRunway,
  runwayLocal,
} from './world.js';

const D2R = Math.PI / 180;
const CX = VIEW_W / 2;
const CY = VIEW_H / 2;
const C = PALETTE;

// ---- camera + projection --------------------------------------------------------

export function makeCamera(plane, mode, extra = {}) {
  const h = plane.heading * D2R;
  const sinH = Math.sin(h);
  const cosH = Math.cos(h);
  const cam = { sinH, cosH, x: plane.x, y: plane.alt, z: plane.z, f: 800, phi: 0, roll: 0 };
  if (mode === 'cockpit') {
    cam.x += sinH * 1.6;
    cam.z += cosH * 1.6;
    cam.y += 1.12;
    cam.f = 860;
    cam.phi = 0.045 + plane.pitch * 0.0022;
    cam.roll = -plane.roll * D2R * 0.85;
  } else {
    const back = 15.5;
    const up = 4.4;
    cam.x -= sinH * back;
    cam.z -= cosH * back;
    cam.y += up;
    cam.f = 790;
    cam.phi = 0.145 + plane.pitch * 0.0022;
    cam.roll = -plane.roll * D2R * 0.55;
  }
  cam.skyOffset = extra.skyOffset ?? 0;
  cam.cosR = Math.cos(cam.roll);
  cam.sinR = Math.sin(cam.roll);
  cam.cosP = Math.cos(cam.phi);
  cam.sinP = Math.sin(cam.phi);
  cam.horizonY = CY - cam.f * Math.tan(cam.phi) + cam.skyOffset;
  return cam;
}

export function project(cam, x, y, z) {
  const dx = x - cam.x;
  const dy = y - cam.y;
  const dz = z - cam.z;
  const fh = dx * cam.sinH + dz * cam.cosH;
  let zc = fh * cam.cosP - dy * cam.sinP;
  const yc = fh * cam.sinP + dy * cam.cosP;
  const u = dx * cam.cosH - dz * cam.sinH;
  if (zc < 3.5) zc = 3.5;
  const ur = u * cam.cosR + yc * cam.sinR;
  const yr = -u * cam.sinR + yc * cam.cosR;
  const inv = cam.f / zc;
  return { x: CX + ur * inv, y: CY - yr * inv, s: inv, depth: zc, ok: zc > 4.2 };
}

const hazeMix = (c, depth, strength = 0.82) => {
  const t = clamp((depth - 700) / 3900, 0, 1);
  return mixColor(c, C.haze, Math.pow(t, 0.9) * strength);
};

// ---- small drawing helpers ------------------------------------------------------

function radialGlow(ctx, x, y, r, inner, alpha = 0.9) {
  if (r < 0.7) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgb(inner, alpha));
  g.addColorStop(0.45, rgb(inner, alpha * 0.32));
  g.addColorStop(1, rgb(inner, 0));
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = prev;
}

function poly(ctx, pts, fill, stroke, width = 1) {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

// ---- sky, sun, clouds, distant islands ------------------------------------------

function drawSky(ctx, cam, t, tint = 0) {
  const hy = cam.horizonY;
  const g = ctx.createLinearGradient(0, Math.max(-260, hy - 640), 0, hy + 8);
  g.addColorStop(0, rgb(mixColor(C.skyTop, [12, 8, 30], tint)));
  g.addColorStop(0.42, rgb(mixColor(C.skyMid, [66, 28, 74], tint)));
  g.addColorStop(0.76, rgb(mixColor(C.skyLow, [222, 92, 84], tint)));
  g.addColorStop(1, rgb(mixColor(C.skyHorizon, [255, 200, 140], tint)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, Math.max(0, hy + 12));
  ctx.fillStyle = rgb(mixColor(C.haze, [250, 186, 140], tint));
  ctx.fillRect(0, Math.max(0, hy + 8), VIEW_W, VIEW_H - Math.max(0, hy + 8));

  // sun: a low disc with a wide warm glow, placed from its azimuth relative to the heading
  const relAz = (SUN.azimuthDeg - cam.heading) * D2R;
  const tanAz = Math.tan(relAz);
  if (Math.abs(relAz) < 1.35) {
    const sx = CX + tanAz * cam.f * 0.82 + cam.roll * 60;
    const sy = hy - Math.max(18, cam.f * Math.tan(SUN.elevation)) * 0.92;
    const r = SUN.discRadius * (VIEW_H / 720);
    radialGlow(ctx, sx, sy, r * 8.5, mixColor(C.sunGlow, [255, 148, 88], 0.25), 0.42);
    radialGlow(ctx, sx, sy, r * 2.6, C.sunGlow, 0.8);
    ctx.fillStyle = rgb(C.sunCore, 0.96);
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    // flattened sun columns fanning out over the sea
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = rgb(C.sunGlow);
    for (let i = 0; i < 6; i++) {
      const yy = hy + 14 + i * (i + 1) * 4.5;
      const halfW = r * (2.2 + i * 0.9);
      ctx.fillRect(sx - halfW, yy, halfW * 2, 1.2 + i * 0.8);
    }
    ctx.globalAlpha = 1;
  }

  // distant island silhouettes on the horizon
  const silhouettes = [
    [-0.9, 320, 0.05],
    [0.62, 260, 0.04],
    [1.9, 210, 0.03],
  ];
  for (const [ang, w, hgt] of silhouettes) {
    const sx = CX + Math.tan(ang + cam.roll * 0.2) * cam.f * 0.55;
    const width = w * 1.9;
    ctx.fillStyle = rgb(mixColor(C.skyMid, [40, 24, 58], 0.55), 0.72);
    ctx.beginPath();
    ctx.moveTo(sx - width, hy + 3);
    ctx.lineTo(sx - width * 0.45, hy - hgt * 90);
    ctx.lineTo(sx - width * 0.1, hy - hgt * 140);
    ctx.lineTo(sx + width * 0.3, hy - hgt * 60);
    ctx.lineTo(sx + width, hy + 3);
    ctx.closePath();
    ctx.fill();
  }
  void t;
}

function drawClouds(ctx, cam, t, farOnly = true) {
  const items = [];
  for (const cl of CLOUDS) {
    const p = project(cam, cl.x, cl.y, cl.z);
    if (!p.ok || p.depth < 60) continue;
    if (farOnly && p.depth < 700) continue;
    items.push({ p, cl });
  }
  items.sort((a, b) => b.p.depth - a.p.depth);
  for (const { p, cl } of items) {
    const w = cl.w * p.s;
    const h = cl.h * p.s;
    if (w < 3) continue;
    const alpha = cl.alpha * clamp((p.depth - 200) / 900, 0, 1);
    const drift = Math.sin(t * 0.06 + cl.x * 0.001) * 6 * p.s;
    ctx.globalAlpha = alpha;
    for (let k = 0; k < 5; k++) {
      const ox = (k - 2) * w * 0.26 + drift;
      const oy = Math.sin(k * 1.7) * h * 0.22;
      const rx = w * (0.42 - Math.abs(k - 2) * 0.06);
      const g = ctx.createLinearGradient(p.x + ox, p.y + oy - h, p.x + ox, p.y + oy + h * 0.7);
      g.addColorStop(0, rgb(mixColor(C.cloudShade, C.skyMid, 0.35)));
      g.addColorStop(0.55, rgb(C.cloudLit));
      g.addColorStop(1, rgb(mixColor(C.cloudLit, C.skyLow, 0.55)));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(p.x + ox, p.y + oy, rx, h * (0.5 - Math.abs(k - 2) * 0.05), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

// ---- terrain --------------------------------------------------------------------

function gridPoint(cam, fwd, lat) {
  const x = cam.x + cam.sinH * fwd + cam.cosH * lat;
  const z = cam.z + cam.cosH * fwd - cam.sinH * lat;
  const h = heightAt(x, z);
  const slopeX = heightAt(x + 24, z) - heightAt(x - 24, z);
  const slopeZ = heightAt(x, z + 24) - heightAt(x, z - 24);
  return {
    x,
    z,
    y: Math.max(h, 0),
    h,
    col: surfaceColor(x, z, h, slopeX, slopeZ),
    slope: slopeX * 0.5 + slopeZ * 0.5,
  };
}

// Soft drifting cloud shadow sampled per grid cell. Two overlapping wave fronts keep the
// pattern non-repeating across the whole island without any texture work.
const CLOUD_SHADE = [58, 34, 66];

function cloudShadeAt(x, z, t) {
  const a = Math.sin(x * 0.0016 + z * 0.0011 + t * 0.045);
  const b = Math.sin(x * 0.0009 - z * 0.0019 - t * 0.031);
  const band = smoothstep(0.58, 1.02, (a + b) * 0.5);
  const freckle = 0.75 + 0.25 * Math.sin(x * 0.006 + z * 0.005 + t * 0.2);
  return band * freckle * 0.95;
}

export function drawTerrain(ctx, cam, t) {
  const ROWS = 42;
  const COLS = 30;
  const rows = [];
  let fwd = 24;
  for (let i = 0; i < ROWS; i++) {
    const halfW = Math.max(40, fwd * 1.05 + 26);
    const row = [];
    for (let j = 0; j <= COLS; j++) {
      const lat = -halfW + (2 * halfW * j) / COLS;
      const g = gridPoint(cam, fwd, lat);
      g.p = project(cam, g.x, g.y, g.z);
      row.push(g);
    }
    rows.push(row);
    fwd *= 1.135;
    if (fwd > 5000) break;
  }

  const sunDir = [Math.sin(SUN.azimuthDeg * D2R), 0.16, Math.cos(SUN.azimuthDeg * D2R)];
  for (let i = rows.length - 1; i > 0; i--) {
    const far = rows[i];
    const near = rows[i - 1];
    for (let j = 0; j < COLS; j++) {
      const a = near[j];
      const b = near[j + 1];
      const c2 = far[j + 1];
      const d = far[j];
      const depth = Math.min(a.p.depth, b.p.depth, c2.p.depth, d.p.depth);
      if (depth > 4900) continue;
      if (Math.max(a.p.depth, b.p.depth, c2.p.depth, d.p.depth) < 4) continue;
      let col = mixColor(mixColor(a.col, b.col, 0.5), mixColor(c2.col, d.col, 0.5), 0.5);
      // sun-facing slope lighting
      const slope = (a.slope + b.slope + c2.slope + d.slope) * 0.25;
      const lit = clamp(0.5 + slope * 0.012, 0.2, 1.25);
      col = [col[0] * lit, col[1] * lit * 0.99, col[2] * lit * 1.02];
      const hAvg = (a.h + b.h + c2.h + d.h) * 0.25;
      const nearFade = clamp(1 - depth / 2600, 0, 1);
      if (hAvg < 0.4) {
        // water sparkle: long corrugated sheets toward the sun plus tight crest glints
        const sheet = Math.pow(Math.max(0, Math.sin(a.x * 0.021 + t * 0.55)), 6) *
          Math.pow(Math.max(0, Math.cos(a.z * 0.018 - t * 0.42)), 3);
        const sparkle = Math.pow(Math.max(0, Math.sin(a.x * 0.055 + t * 1.15) * Math.cos(a.z * 0.048 - t * 0.95)), 10);
        col = mixColor(col, C.sunGlow, (sheet * 0.34 + sparkle * 0.72) * nearFade);
        const shimmer = 0.5 + 0.5 * Math.sin((a.x + a.z) * 0.012 + t * 1.4);
        col = mixColor(col, C.foam, shimmer * 0.07);
      } else if (hAvg > 40 && hAvg < 500) {
        const dirt = Math.sin(a.x * 0.004) * Math.cos(a.z * 0.0035);
        col = mixColor(col, C.forest, clamp(dirt, 0, 1) * 0.14);
      }
      // drifting cloud shade: two slowly crossing bands of soft shadow
      const cs = cloudShadeAt(a.x, a.z, t);
      if (cs > 0.001) col = mixColor(col, CLOUD_SHADE, cs * (hAvg < 0.4 ? 0.3 : 0.4));
      const hForHaze = (a.h + b.h + c2.h + d.h) * 0.25;
      const shaded = hazeMix(col, depth, hForHaze > 220 ? 0.6 : 0.82);
      const pts = [
        [a.p.x, a.p.y],
        [b.p.x, b.p.y],
        [c2.p.x, c2.p.y],
        [d.p.x, d.p.y],
      ];
      // tiny seam overlap keeps the grid watertight when scaled
      poly(ctx, pts, rgb(shaded), rgb(mixColor(shaded, [0, 0, 0], 0.12), 0.35), 0.6);
    }
  }
  return rows;
}

// ---- lava river glow ------------------------------------------------------------

export function drawVolcanoSmoke(ctx, cam, t) {
  const summit = project(cam, VOLCANO.x, 900, VOLCANO.z);
  if (!summit.ok || summit.depth > 4200 || summit.depth < 200) return;
  const puff = (i) => {
    const k = i / 7;
    const y = summit.y - k * 200 * summit.s - 6;
    const x = summit.x + (Math.sin(t * 0.22 + i * 0.6) * 0.4 + k * 0.9) * 70 * summit.s;
    const r = (14 + k * 46) * summit.s;
    return { x, y, r, a: 0.24 * (1 - k * 0.75) };
  };
  for (let i = 6; i >= 0; i--) {
    const p = puff(i);
    const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r);
    g.addColorStop(0, rgb([176, 156, 168], p.a));
    g.addColorStop(0.6, rgb([132, 112, 130], p.a * 0.55));
    g.addColorStop(1, rgb([120, 100, 124], 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.r, p.r * 0.75, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // crater glow
  radialGlow(ctx, summit.x, summit.y + 4 * summit.s, Math.max(5, 60 * summit.s), C.lava, 0.3 + 0.12 * Math.sin(t * 1.6));
}

export function drawLavaGlow(ctx, cam, t) {
  for (let i = 0; i < LAVA_PATH.length - 1; i++) {
    const [ax, az] = LAVA_PATH[i];
    const [bx, bz] = LAVA_PATH[i + 1];
    for (let k = 0; k < 3; k++) {
      const f = k / 3;
      const x = ax + (bx - ax) * f;
      const z = az + (bz - az) * f;
      const y = heightAt(x, z) + 2;
      if (y < 20) continue;
      const p = project(cam, x, y, z);
      if (!p.ok || p.depth < 30) continue;
      const flick = 0.6 + 0.4 * Math.sin(t * 3 + i * 1.3 + k);
      radialGlow(ctx, p.x, p.y, Math.max(10, 132 * p.s), C.lava, 0.58 * flick);
      radialGlow(ctx, p.x, p.y, Math.max(5, 44 * p.s), C.lavaHot, 0.4 * flick);
    }
  }
}

// ---- runway, lights, structures --------------------------------------------------

function drawRunway(ctx, cam, t) {
  const segs = 14;
  for (let i = 0; i < segs; i++) {
    const f0 = i / segs;
    const f1 = (i + 1) / segs;
    const a0 = -RUNWAY.length / 2 + RUNWAY.length * f0;
    const a1 = -RUNWAY.length / 2 + RUNWAY.length * f1;
    const w = RUNWAY.width / 2;
    const pts = [];
    for (const [along, across] of [
      [a0, -w],
      [a0, w],
      [a1, w],
      [a1, -w],
    ]) {
      const x = RUNWAY.x + RUNWAY.dirX * along + RUNWAY.dirZ * across;
      const z = RUNWAY.z + RUNWAY.dirZ * along - RUNWAY.dirX * across;
      const p = project(cam, x, RUNWAY.elev + 0.5, z);
      pts.push([p.x, p.y]);
    }
    const pMid = project(
      cam,
      RUNWAY.x + RUNWAY.dirX * ((a0 + a1) / 2),
      RUNWAY.elev + 0.5,
      RUNWAY.z + RUNWAY.dirZ * ((a0 + a1) / 2),
    );
    if (!pMid.ok) continue;
    const shade = 0.78 + 0.22 * Math.sin(i * 0.9);
    const col = mixColor(C.runway, C.plumSoft, 0.25 * shade);
    poly(ctx, pts, rgb(hazeMix(col, pMid.depth * 0.6)));
    // threshold bars at both ends
    if (i === 0 || i === segs - 1) {
      const along = i === 0 ? a0 + 22 : a1 - 22;
      const bars = [];
      for (const [aa, ac] of [
        [along - 9, -w + 5],
        [along + 9, -w + 5],
        [along + 9, w - 5],
        [along - 9, w - 5],
      ]) {
        const x = RUNWAY.x + RUNWAY.dirX * aa + RUNWAY.dirZ * ac;
        const z = RUNWAY.z + RUNWAY.dirZ * aa - RUNWAY.dirX * ac;
        const p = project(cam, x, RUNWAY.elev + 0.9, z);
        bars.push([p.x, p.y]);
      }
      poly(ctx, bars, rgb(hazeMix(C.runwayMark, pMid.depth * 0.5)));
    }
    // centreline dashes on alternate segments
    if (i % 2 === 0) {
      const along = (a0 + a1) / 2;
      const dash = [];
      for (const [aa, ac] of [
        [along - 14, -2.4],
        [along + 14, -2.4],
        [along + 14, 2.4],
        [along - 14, 2.4],
      ]) {
        const x = RUNWAY.x + RUNWAY.dirX * aa + RUNWAY.dirZ * ac;
        const z = RUNWAY.z + RUNWAY.dirZ * aa - RUNWAY.dirX * ac;
        const p = project(cam, x, RUNWAY.elev + 0.9, z);
        dash.push([p.x, p.y]);
      }
      poly(ctx, dash, rgb(mixColor(C.runwayMark, C.haze, 0.25), 0.9));
    }
    // edge light dots
    for (let k = 0; k < 2; k++) {
      const along = a0 + (a1 - a0) * (0.25 + k * 0.5);
      for (const side of [-1, 1]) {
        const ac = side * (w + 2.6);
        const x = RUNWAY.x + RUNWAY.dirX * along + RUNWAY.dirZ * ac;
        const z = RUNWAY.z + RUNWAY.dirZ * along - RUNWAY.dirX * ac;
        const p = project(cam, x, RUNWAY.elev + 1.6, z);
        if (!p.ok) continue;
        const pulse = 0.75 + 0.25 * Math.sin(t * 2.4 + along * 0.02);
        radialGlow(ctx, p.x, p.y, Math.max(2.5, 16 * p.s), C.runwayEdge, 0.5 * pulse);
        ctx.fillStyle = rgb(C.runwayEdge, 0.95);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1, 3.6 * p.s), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // PAPI lights on the left edge, four glowing boxes
  const papi = [];
  for (let k = 0; k < 4; k++) {
    const along = -120 - k * 46;
    const ac = -RUNWAY.width / 2 - 16;
    const x = RUNWAY.x + RUNWAY.dirX * along + RUNWAY.dirZ * ac;
    const z = RUNWAY.z + RUNWAY.dirZ * along - RUNWAY.dirX * ac;
    papi.push({ p: project(cam, x, RUNWAY.elev + 2, z), k });
  }
  papi.sort((a, b) => b.p.depth - a.p.depth);
  for (const { p, k } of papi) {
    if (!p.ok) continue;
    const col = k < 2 ? C.white : C.red;
    radialGlow(ctx, p.x, p.y, Math.max(3, 22 * p.s), col, 0.55);
    ctx.fillStyle = rgb(col, 0.96);
    ctx.fillRect(p.x - Math.max(1, 4 * p.s), p.y - Math.max(1, 2 * p.s), Math.max(2, 8 * p.s), Math.max(1.4, 4 * p.s));
  }

  // approach lights down the cliff face toward the sea
  for (let k = 0; k < 7; k++) {
    const along = -RUNWAY.length / 2 - 60 - k * 78;
    const x = RUNWAY.x + RUNWAY.dirX * along;
    const z = RUNWAY.z + RUNWAY.dirZ * along;
    const y = heightAt(x, z) + 3;
    const p = project(cam, x, Math.max(y, 2), z);
    if (!p.ok) continue;
    radialGlow(ctx, p.x, p.y, Math.max(3, 26 * p.s), C.beacon, 0.4);
    ctx.fillStyle = rgb(C.beaconHot, 0.9);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.2, 3 * p.s), 0, Math.PI * 2);
    ctx.fill();
  }

  drawStructures(ctx, cam, t);
}

function boxAt(ctx, cam, x, z, w, d, h, colTop, colSide, base = null) {
  const g = base ?? Math.max(heightAt(x, z), 0);
  const corners = [
    [x - w / 2, z - d / 2],
    [x + w / 2, z - d / 2],
    [x + w / 2, z + d / 2],
    [x - w / 2, z + d / 2],
  ];
  const top = corners.map(([cx, cz]) => project(cam, cx, g + h, cz));
  const bot = corners.map(([cx, cz]) => project(cam, cx, g, cz));
  if (top.every((p) => !p.ok)) return;
  const sides = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
  ];
  sides.sort((a, b) => (top[b[0]].depth + top[b[1]].depth) / 2 - (top[a[0]].depth + top[a[1]].depth) / 2);
  for (const [i, j] of sides) {
    poly(
      ctx,
      [
        [top[i].x, top[i].y],
        [top[j].x, top[j].y],
        [bot[j].x, bot[j].y],
        [bot[i].x, bot[i].y],
      ],
      rgb(hazeMix(colSide, (top[i].depth + top[j].depth) / 2)),
    );
  }
  poly(
    ctx,
    top.map((p) => [p.x, p.y]),
    rgb(hazeMix(colTop, top[0].depth)),
    null,
  );
}

function drawStructures(ctx, cam, t) {
  // hangar + tower beside the runway
  const hx = RUNWAY.x + RUNWAY.dirX * 60 + RUNWAY.dirZ * 120;
  const hz = RUNWAY.z + RUNWAY.dirZ * 60 - RUNWAY.dirX * 120;
  boxAt(ctx, cam, hx, hz, 54, 30, 15, C.rockLit, C.rock, RUNWAY.elev);
  const tx = RUNWAY.x - RUNWAY.dirX * 90 + RUNWAY.dirZ * 96;
  const tz = RUNWAY.z - RUNWAY.dirZ * 90 - RUNWAY.dirX * 96;
  boxAt(ctx, cam, tx, tz, 14, 14, 30, C.plumSoft, C.plum, RUNWAY.elev);
  const tp = project(cam, tx, RUNWAY.elev + 33, tz);
  if (tp.ok) {
    radialGlow(ctx, tp.x, tp.y, Math.max(6, 42 * tp.s), C.green, 0.5 + 0.2 * Math.sin(t * 2.2));
    ctx.fillStyle = rgb(C.green, 0.9);
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, Math.max(1.6, 4 * tp.s), 0, Math.PI * 2);
    ctx.fill();
  }

  // windsock beside the threshold
  const wx = RUNWAY.x - RUNWAY.dirX * 380 + RUNWAY.dirZ * 62;
  const wz = RUNWAY.z - RUNWAY.dirZ * 380 - RUNWAY.dirX * 62;
  const wp = project(cam, wx, RUNWAY.elev + 8, wz);
  const wbase = project(cam, wx, RUNWAY.elev, wz);
  if (wp.ok) {
    ctx.strokeStyle = rgb(C.hudDim, 0.9);
    ctx.lineWidth = Math.max(1, 2 * wp.s);
    ctx.beginPath();
    ctx.moveTo(wbase.x, wbase.y);
    ctx.lineTo(wp.x, wp.y);
    ctx.stroke();
    const flap = Math.sin(t * 4) * 0.4;
    ctx.strokeStyle = rgb(C.coral, 0.95);
    ctx.lineWidth = Math.max(1, 5 * wp.s);
    ctx.beginPath();
    ctx.moveTo(wp.x, wp.y);
    ctx.lineTo(wp.x + 26 * wp.s, wp.y - 4 * wp.s + flap * 3);
    ctx.stroke();
  }

  // town houses, nearest last
  const houses = HOUSES.map((h) => ({ h, p: project(cam, h.x, h.y + h.hgt, h.z) }))
    .filter((o) => o.p.ok && o.p.depth < 3400)
    .sort((a, b) => b.p.depth - a.p.depth);
  let count = 0;
  for (const { h, p } of houses) {
    if (count++ > 26) break;
    const w = h.w * p.s;
    const hh = h.hgt * p.s;
    if (w < 1.2) continue;
    const depth = p.depth;
    ctx.fillStyle = rgb(hazeMix(mixColor(C.rockLit, C.beachPale, 0.4), depth));
    ctx.fillRect(p.x - w / 2, p.y, w, hh);
    if (h.roof) {
      poly(
        ctx,
        [
          [p.x - w * 0.62, p.y + 1],
          [p.x, p.y - hh * 0.75],
          [p.x + w * 0.62, p.y + 1],
        ],
        rgb(hazeMix(C.coral, depth)),
      );
    }
    // lit windows
    ctx.fillStyle = rgb(C.beaconHot, 0.85);
    const win = Math.max(1, w * 0.13);
    ctx.fillRect(p.x - win * 1.4, p.y + hh * 0.34, win, win);
    if (w > 5) ctx.fillRect(p.x + win * 0.4, p.y + hh * 0.34, win, win);
  }

  // lighthouse with a sweeping beam
  const lp = project(cam, LIGHTHOUSE.x, LIGHTHOUSE.y + 26, LIGHTHOUSE.z);
  if (lp.ok) {
    const base = project(cam, LIGHTHOUSE.x, LIGHTHOUSE.y, LIGHTHOUSE.z);
    const w = Math.max(2, 8 * lp.s);
    ctx.fillStyle = rgb(hazeMix(C.white, lp.depth));
    ctx.fillRect(base.x - w / 2, base.y, w, base.y - lp.y > 0 ? base.y - lp.y : w * 3);
    radialGlow(ctx, lp.x, lp.y, Math.max(8, 60 * lp.s), C.beaconHot, 0.55);
    const sweep = ((t * 0.55) % 1) * Math.PI * 2;
    const bx = lp.x + Math.cos(sweep) * 190 * lp.s;
    const by = lp.y + Math.sin(sweep) * 34 * lp.s;
    const grad = ctx.createLinearGradient(lp.x, lp.y, bx, by);
    grad.addColorStop(0, rgb(C.beaconHot, 0.55));
    grad.addColorStop(1, rgb(C.beaconHot, 0));
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1.5, 14 * lp.s);
    ctx.beginPath();
    ctx.moveTo(lp.x, lp.y);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }

  // boats with wakes
  for (const b of BOATS) {
    const p = project(cam, b.x, 3, b.z);
    if (!p.ok || p.depth > 2200) continue;
    const s = Math.max(1.6, 12 * p.s);
    ctx.fillStyle = rgb(hazeMix(C.white, p.depth));
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, s, s * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgb(C.foam, 0.35);
    ctx.lineWidth = Math.max(0.7, 1.4 * p.s);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + s * 0.4);
    ctx.lineTo(p.x - Math.sin(b.heading) * 60 * p.s, p.y + 22 * p.s);
    ctx.stroke();
  }

  // birds
  for (const b of BIRDS) {
    const ang = t * 0.6 + b.phase;
    const bx = b.x + Math.cos(ang) * b.radius;
    const bz = b.z + Math.sin(ang) * b.radius;
    const p = project(cam, bx, b.y, bz);
    if (!p.ok || p.depth > 1600) continue;
    const s = Math.max(1.4, 7 * p.s);
    ctx.strokeStyle = rgb([28, 22, 36], 0.85);
    ctx.lineWidth = Math.max(0.8, 1.6 * p.s);
    const flap = Math.sin(t * 6 + b.phase) * 0.5;
    ctx.beginPath();
    ctx.moveTo(p.x - s, p.y + flap * s * 0.4);
    ctx.quadraticCurveTo(p.x, p.y - s * 0.4, p.x + s, p.y + flap * s * 0.4);
    ctx.stroke();
  }
}

// ---- beacon rings, rafts, crates -------------------------------------------------

function drawRing(ctx, cam, r, pulse, isNext, t) {
  const N = 22;
  const pts = [];
  let okAny = false;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    // ring lies in the plane perpendicular to its course direction
    const rx = -r.nz;
    const rz = r.nx;
    const x = r.x + (rx * Math.cos(a) + r.nx * Math.sin(a)) * r.r;
    const z = r.z + (rz * Math.cos(a) + r.nz * Math.sin(a)) * r.r;
    const y = r.y + Math.sin(a) * r.r;
    const p = project(cam, x, y, z);
    if (p.ok) okAny = true;
    pts.push(p);
  }
  if (!okAny) return;
  const center = project(cam, r.x, r.y, r.z);
  if (!center.ok || center.depth > 3600) return;
  const glowA = isNext ? 0.62 + 0.34 * pulse : 0.2;
  // glow halo at the centre
  radialGlow(ctx, center.x, center.y, Math.max(20, r.r * 2.9 * center.s) * (isNext ? 1 + 0.1 * pulse : 1), C.beacon, glowA * 0.62);
  const drawPath = (width, color, alpha, blur) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = rgb(color);
    ctx.lineWidth = Math.max(1.2, width * center.s);
    if (blur) {
      ctx.shadowColor = rgb(C.beacon, 0.9);
      ctx.shadowBlur = blur;
    }
    ctx.beginPath();
    let started = false;
    for (const p of pts) {
      if (!started) {
        ctx.moveTo(p.x, p.y);
        started = true;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  };
  // torus look: outer hot ring + inner thin ring + bright pulse ring for the next beacon
  drawPath(5.4, C.beacon, isNext ? 0.5 + 0.14 * pulse : 0.42, isNext ? 34 : 24);
  drawPath(2.6, C.beaconHot, isNext ? 1.0 : 0.6, isNext ? 20 : 12);
  drawPath(0.9, C.beaconHot, 0.85, 0);
  if (isNext) {
    const k = 1 + 0.06 * pulse;
    const inner = pts.map((p) => ({
      x: center.x + (p.x - center.x) * k,
      y: center.y + (p.y - center.y) * k,
    }));
    ctx.save();
    ctx.globalAlpha = 0.68 + 0.32 * pulse;
    ctx.strokeStyle = rgb(C.amber);
    ctx.lineWidth = Math.max(1, 1.8 * center.s);
    ctx.beginPath();
    inner.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.restore();
    // beacon column of light rising from the ring
    const top = project(cam, r.x, r.y + 420, r.z);
    if (top.ok) {
      const grad = ctx.createLinearGradient(center.x, center.y, top.x, top.y);
      grad.addColorStop(0, rgb(C.beacon, 0.2));
      grad.addColorStop(0.45, rgb(C.beacon, 0.07));
      grad.addColorStop(1, rgb(C.beacon, 0));
      ctx.save();
      ctx.fillStyle = grad;
      const wBot = Math.max(1.4, 3.2 * center.s);
      const wTop = Math.max(1, 1.2 * top.s);
      ctx.beginPath();
      ctx.moveTo(center.x - wBot, center.y);
      ctx.lineTo(top.x - wTop, top.y);
      ctx.lineTo(top.x + wTop, top.y);
      ctx.lineTo(center.x + wBot, center.y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // index label
    ctx.save();
    ctx.font = `bold ${Math.max(10, Math.round(46 * center.s))}px monospace`;
    ctx.fillStyle = rgb(C.beaconHot, 0.85);
    ctx.textAlign = 'center';
    ctx.fillText(String(r.index + 1), center.x, center.y + Math.max(10, 40 * center.s));
    ctx.restore();
  }
  void t;
}

export function drawRings(ctx, cam, m, t) {
  const list = RINGS.map((r) => ({ r, p: project(cam, r.x, r.y, r.z) })).filter((o) => o.p.ok);
  list.sort((a, b) => b.p.depth - a.p.depth);
  for (const { r } of list) {
    const isNext = r.index === m.progress && m.index === 0 && m.phase === 'fly';
    const passed = m.ringsPassed && m.ringsPassed.has(r.index);
    if (passed && !isNext) continue;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
    drawRing(ctx, cam, r, pulse, isNext, t);
  }
}

export function drawGuideArrow(ctx, cam, plane, m, t) {
  if (m.index !== 0 || m.phase !== 'fly') return;
  const r = RINGS.find((x) => !m.ringsPassed.has(x.index));
  if (!r) return;
  const p = project(cam, r.x, r.y, r.z);
  if (!p.ok || p.depth > 1200) return;
  const bob = Math.sin(t * 3) * 6 * p.s;
  ctx.save();
  ctx.translate(p.x, p.y - Math.max(24, 70 * p.s) + bob);
  ctx.fillStyle = rgb(C.beaconHot, 0.9);
  ctx.beginPath();
  ctx.moveTo(0, 16);
  ctx.lineTo(-12, -6);
  ctx.lineTo(12, -6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  void plane;
}

export function drawRafts(ctx, cam, m, t) {
  for (const raft of RAFTS) {
    const p = project(cam, raft.x, 2.2, raft.z);
    if (!p.ok || p.depth > 3000) continue;
    const s = Math.max(1.5, 12 * p.s);
    // raft deck
    ctx.fillStyle = rgb(hazeMix(C.beachPale, p.depth));
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, s, s * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgb(C.coral, 0.95);
    ctx.lineWidth = Math.max(1, 2.2 * p.s);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, s * 1.05, s * 0.46, 0, 0, Math.PI * 2);
    ctx.stroke();
    // flare / beacon on the raft
    const lit = raft.lit || m.index === 2;
    if (lit) {
      const fl = 0.65 + 0.35 * Math.sin(t * 6 + raft.index * 2);
      radialGlow(ctx, p.x, p.y - s * 1.4, Math.max(8, 90 * p.s), C.coral, 0.5 + 0.25 * fl);
      radialGlow(ctx, p.x, p.y - s * 1.4, Math.max(4, 34 * p.s), C.beaconHot, 0.8 * fl);
      ctx.strokeStyle = rgb(C.beaconHot, 0.8);
      ctx.lineWidth = Math.max(1, 1.8 * p.s);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y - s * 2.4);
      ctx.stroke();
    }
    if (m.index === 2 && m.phase === 'fly') {
      // target reticle + nearest raft highlight
      ctx.strokeStyle = rgb(C.coral, 0.85);
      ctx.lineWidth = Math.max(1, 1.6 * p.s);
      ctx.setLineDash([6 * p.s, 5 * p.s]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(14, s * 4.6), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

export function drawCrates(ctx, cam, m, t) {
  for (const c of m.crates) {
    const p = project(cam, c.x, c.y, c.z);
    if (!p.ok) continue;
    const s = Math.max(2, 10 * p.s);
    if (!c.landed) {
      // parachute canopy
      const topP = project(cam, c.x - 12, c.y + 26, c.z);
      ctx.strokeStyle = rgb(C.hudInk, 0.9);
      ctx.lineWidth = Math.max(1, 1.2 * p.s);
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y - s * 0.4);
      ctx.lineTo(topP.x - s * 2.2, topP.y);
      ctx.moveTo(p.x + s, p.y - s * 0.4);
      ctx.lineTo(topP.x + s * 2.2, topP.y);
      ctx.stroke();
      const g = ctx.createLinearGradient(topP.x, topP.y - s * 3, topP.x, topP.y + s);
      g.addColorStop(0, rgb(C.coral));
      g.addColorStop(1, rgb(C.beaconHot));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(topP.x, topP.y, s * 3.1, s * 1.9, Math.sin(t * 2) * 0.15, Math.PI, 0);
      ctx.fill();
      radialGlow(ctx, p.x, p.y, Math.max(6, 40 * p.s), C.coral, 0.35);
    }
    // crate box
    ctx.fillStyle = rgb(C.amber);
    ctx.fillRect(p.x - s, p.y - s, s * 2, s * 2);
    ctx.strokeStyle = rgb(C.plum, 0.9);
    ctx.lineWidth = Math.max(1, 1.2 * p.s);
    ctx.strokeRect(p.x - s, p.y - s, s * 2, s * 2);
    ctx.beginPath();
    ctx.moveTo(p.x - s, p.y - s);
    ctx.lineTo(p.x + s, p.y + s);
    ctx.moveTo(p.x + s, p.y - s);
    ctx.lineTo(p.x - s, p.y + s);
    ctx.stroke();
  }
}

// ---- the aeroplane ---------------------------------------------------------------

export function drawShadow(ctx, cam, plane, t) {
  const g = Math.max(heightAt(plane.x, plane.z), 0);
  const p = project(cam, plane.x, g + 0.8, plane.z);
  if (!p.ok) return;
  const s = Math.max(6, 34 * p.s);
  const over = clamp(plane.alt - g, 0, 260);
  const alpha = clamp(0.42 - over / 620, 0.05, 0.42);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = over < 2 ? 'rgba(20,14,26,0.55)' : rgb(C.plum);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, s, s * 0.42, cam.roll * 0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = alpha * 0.4;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, s * 2.4, s * 0.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  void t;
}

function exhaust(ctx, S, t, roll) {
  for (let i = 0; i < 9; i++) {
    const k = ((t * 2.2 + i * 0.14) % 1);
    const y = 74 + k * 130;
    const x = -20 - k * 40 + Math.sin(t * 3 + i) * 4;
    ctx.globalAlpha = (1 - k) * 0.3;
    ctx.fillStyle = rgb([226, 216, 224]);
    ctx.beginPath();
    ctx.ellipse(x * S, y * S, (10 + k * 26) * S, (6 + k * 14) * S, roll, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function drawPlaneChase(ctx, plane, t, opts = {}) {
  const S = (opts.scale ?? 0.72) * (VIEW_H / 720);
  const cx = opts.x ?? CX;
  const cy = opts.y ?? 470;
  const roll = -plane.roll * D2R * 0.85;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.save();
  ctx.rotate(roll);
  ctx.scale(S, S);

  exhaust(ctx, S, t, roll * 0.4);

  const body = '#f7f3ec';
  const bodyShade = '#d8cfc7';
  const bodyDark = '#b9aea6';
  const coral = '#f2604f';
  const coralDark = '#c33f2e';
  const outline = 'rgba(52,32,40,0.72)';

  // ---- far (left) wing
  ctx.beginPath();
  ctx.moveTo(-30, -96);
  ctx.lineTo(-232, -60);
  ctx.quadraticCurveTo(-246, -54, -244, -32);
  ctx.lineTo(-30, -56);
  ctx.closePath();
  const wg = ctx.createLinearGradient(-240, -70, -30, -30);
  wg.addColorStop(0, bodyDark);
  wg.addColorStop(1, bodyShade);
  ctx.fillStyle = wg;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // far horizontal stabiliser
  ctx.fillStyle = bodyShade;
  ctx.beginPath();
  ctx.moveTo(-22, 80);
  ctx.lineTo(-132, 96);
  ctx.quadraticCurveTo(-142, 100, -140, 108);
  ctx.lineTo(-22, 100);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.stroke();

  // ---- tail fin (behind the fuselage)
  ctx.beginPath();
  ctx.moveTo(-26, 106);
  ctx.lineTo(-16, 52);
  ctx.quadraticCurveTo(-8, 18, 0, 6);
  ctx.quadraticCurveTo(8, 18, 16, 52);
  ctx.lineTo(26, 106);
  ctx.closePath();
  const tg = ctx.createLinearGradient(-26, 90, 26, 10);
  tg.addColorStop(0, bodyShade);
  tg.addColorStop(1, body);
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // coral fin flash + roundel
  ctx.fillStyle = coral;
  ctx.beginPath();
  ctx.moveTo(-24, 100);
  ctx.lineTo(-14, 54);
  ctx.lineTo(14, 54);
  ctx.lineTo(24, 100);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff8f0';
  ctx.beginPath();
  ctx.arc(0, 76, 12.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = coralDark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 76, 8.4, 0, Math.PI * 2);
  ctx.stroke();

  // ---- fuselage: rounded body, widest near the wing root
  const fus = () => {
    ctx.beginPath();
    ctx.moveTo(0, -168);
    ctx.bezierCurveTo(22, -168, 32, -142, 34, -108);
    ctx.bezierCurveTo(40, -70, 48, -30, 48, 14);
    ctx.bezierCurveTo(48, 62, 38, 96, 24, 108);
    ctx.lineTo(-24, 108);
    ctx.bezierCurveTo(-38, 96, -48, 62, -48, 14);
    ctx.bezierCurveTo(-48, -30, -40, -70, -34, -108);
    ctx.bezierCurveTo(-32, -142, -22, -168, 0, -168);
    ctx.closePath();
  };
  fus();
  const fg = ctx.createLinearGradient(-48, -120, 48, 60);
  fg.addColorStop(0, '#ffffff');
  fg.addColorStop(0.36, body);
  fg.addColorStop(1, bodyShade);
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.7;
  ctx.stroke();

  // belly shadow line
  ctx.save();
  fus();
  ctx.clip();
  const belly = ctx.createLinearGradient(0, 20, 0, 108);
  belly.addColorStop(0, 'rgba(120,96,104,0)');
  belly.addColorStop(1, 'rgba(96,68,80,0.45)');
  ctx.fillStyle = belly;
  ctx.fillRect(-48, 0, 96, 110);
  // coral cheat line down the flanks
  ctx.fillStyle = coral;
  ctx.fillRect(-48, -34, 96, 16);
  ctx.fillStyle = coralDark;
  ctx.fillRect(-48, -18, 96, 5);
  // rescue cross panel on the rear fuselage
  ctx.fillStyle = coral;
  ctx.fillRect(-20, 38, 40, 30);
  ctx.fillStyle = '#fffaf4';
  ctx.fillRect(-6, 42, 12, 22);
  ctx.fillRect(-15, 49, 30, 8);
  // panel lines
  ctx.strokeStyle = 'rgba(140,120,124,0.45)';
  ctx.lineWidth = 1;
  for (const yy of [-62, 84]) {
    ctx.beginPath();
    ctx.moveTo(-48, yy);
    ctx.lineTo(48, yy);
    ctx.stroke();
  }
  ctx.restore();

  // ---- canopy behind the wing, glinting
  const cg = ctx.createLinearGradient(-14, -150, 14, -96);
  cg.addColorStop(0, 'rgba(178,236,250,0.95)');
  cg.addColorStop(0.5, 'rgba(96,164,206,0.92)');
  cg.addColorStop(1, 'rgba(38,58,92,0.95)');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.ellipse(0, -124, 15, 27, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-6, -142);
  ctx.quadraticCurveTo(-10, -124, -5, -104);
  ctx.stroke();

  // ---- near (right) wing, above the body
  ctx.beginPath();
  ctx.moveTo(30, -92);
  ctx.lineTo(238, -58);
  ctx.quadraticCurveTo(252, -52, 250, -28);
  ctx.lineTo(30, -48);
  ctx.closePath();
  const wg2 = ctx.createLinearGradient(30, -80, 250, -30);
  wg2.addColorStop(0, body);
  wg2.addColorStop(1, bodyShade);
  ctx.fillStyle = wg2;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // wing walkway + coral tip cap
  ctx.strokeStyle = 'rgba(120,100,104,0.55)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(60, -78);
  ctx.lineTo(232, -48);
  ctx.stroke();
  ctx.fillStyle = coral;
  ctx.beginPath();
  ctx.moveTo(214, -54);
  ctx.lineTo(250, -28);
  ctx.lineTo(206, -40);
  ctx.closePath();
  ctx.fill();

  // ---- struts and jury braces
  ctx.strokeStyle = 'rgba(56,40,48,0.9)';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(-40, 18);
  ctx.lineTo(-124, -44);
  ctx.moveTo(40, 18);
  ctx.lineTo(126, -40);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-44, 44);
  ctx.lineTo(-136, -38);
  ctx.moveTo(44, 44);
  ctx.lineTo(138, -34);
  ctx.stroke();

  // ---- near horizontal stabiliser
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(22, 80);
  ctx.lineTo(132, 96);
  ctx.quadraticCurveTo(142, 100, 140, 108);
  ctx.lineTo(22, 100);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.stroke();
  ctx.strokeStyle = coral;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(96, 90);
  ctx.lineTo(134, 100);
  ctx.stroke();

  // ---- propeller blur disc + spinner
  const pr = ctx.createRadialGradient(0, -168, 2, 0, -168, 118);
  pr.addColorStop(0, 'rgba(255,252,244,0.55)');
  pr.addColorStop(0.3, 'rgba(232,226,220,0.26)');
  pr.addColorStop(0.8, 'rgba(206,198,192,0.14)');
  pr.addColorStop(1, 'rgba(198,190,186,0)');
  ctx.fillStyle = pr;
  ctx.beginPath();
  ctx.ellipse(0, -168, 118, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,250,240,0.3)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(0, -168, 98, 10, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = coral;
  ctx.beginPath();
  ctx.arc(0, -168, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,50,50,0.6)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#ffe9c8';
  ctx.beginPath();
  ctx.arc(-3, -171, 4, 0, Math.PI * 2);
  ctx.fill();

  // ---- gear legs
  ctx.strokeStyle = 'rgba(48,36,44,0.95)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-22, 100);
  ctx.lineTo(-30, 128);
  ctx.moveTo(22, 100);
  ctx.lineTo(30, 128);
  ctx.stroke();
  ctx.fillStyle = '#241e28';
  ctx.beginPath();
  ctx.arc(-30, 130, 5.6, 0, Math.PI * 2);
  ctx.arc(30, 130, 5.6, 0, Math.PI * 2);
  ctx.fill();

  // ---- navigation lights
  radialGlow(ctx, -240, -46, 24, [255, 70, 70], 0.9);
  radialGlow(ctx, 246, -40, 24, [92, 255, 140], 0.9);
  radialGlow(ctx, 0, 118, 16, [255, 248, 226], 0.7);
  radialGlow(ctx, 0, 78, 12, [255, 90, 80], 0.55);

  ctx.restore();
  ctx.restore();
}

export function drawCockpitFrame(ctx, plane, t) {
  const W = VIEW_W;
  const H = VIEW_H;
  // prop arc across the top
  ctx.save();
  const pr = ctx.createRadialGradient(W / 2, -140, 40, W / 2, -140, 620);
  pr.addColorStop(0, 'rgba(255,250,240,0.10)');
  pr.addColorStop(0.6, 'rgba(230,220,214,0.16)');
  pr.addColorStop(1, 'rgba(200,190,186,0)');
  ctx.fillStyle = pr;
  ctx.beginPath();
  ctx.ellipse(W / 2, -120, 720, 210, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,248,236,0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(W / 2, -118, 640, 168, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // window pillars
  const pillar = (x0, x1) => {
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, 'rgba(26,16,32,0.92)');
    g.addColorStop(1, 'rgba(46,30,52,0.98)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0 - 46, 0);
    ctx.lineTo(x0 + 16, 0);
    ctx.lineTo(x1 + 10, 130);
    ctx.lineTo(x1 - 34, 130);
    ctx.closePath();
    ctx.fill();
  };
  pillar(96, 150);
  pillar(W - 96, W - 150);

  // glareshield + coaming
  const panelTop = 604;
  const g = ctx.createLinearGradient(0, panelTop - 60, 0, H);
  g.addColorStop(0, 'rgba(20,12,24,0.55)');
  g.addColorStop(0.22, 'rgba(24,14,28,0.94)');
  g.addColorStop(1, 'rgba(14,9,18,0.99)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-20, H + 10);
  ctx.lineTo(-20, panelTop + 26);
  ctx.quadraticCurveTo(W * 0.26, panelTop - 46, W / 2, panelTop - 40);
  ctx.quadraticCurveTo(W * 0.74, panelTop - 46, W + 20, panelTop + 26);
  ctx.lineTo(W + 20, H + 10);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,140,110,0.30)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // gauge cluster
  const gauge = (x, y, r, label, frac, colA = '#5ef0c0', ticks = 8) => {
    ctx.save();
    ctx.translate(x, y);
    const bg = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 1, 0, 0, r);
    bg.addColorStop(0, '#1d2a30');
    bg.addColorStop(1, '#0b1418');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,120,0.75)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(180,210,210,0.55)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i <= ticks; i++) {
      const a = Math.PI * 0.75 + (i / ticks) * Math.PI * 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
      ctx.lineTo(Math.cos(a) * r * 0.64, Math.sin(a) * r * 0.64);
      ctx.stroke();
    }
    ctx.strokeStyle = colA;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.lineTo(Math.cos(na) * r * 0.72, Math.sin(na) * r * 0.72);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,220,180,0.9)';
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(214,236,226,0.7)';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, r * 0.66);
    ctx.restore();
  };
  gauge(392, 664, 34, 'ALT', clamp(plane.alt / 900, 0, 1));
  gauge(478, 668, 30, 'ASI', clamp(plane.speed / 200, 0, 1), '#ffd166');
  gauge(560, 670, 26, 'HDG', 0.5, '#ff9f8a');
  gauge(720, 670, 26, 'VSI', clamp(0.5 + plane.sink / 30, 0, 1), '#9ad6ff');
  gauge(802, 668, 30, 'RPM', clamp(plane.throttle, 0, 1), '#ffd166');
  gauge(888, 664, 34, 'FUEL', clamp(plane.fuel / 100, 0, 1), '#8ef0b0');

  // centre pedestal: throttle lever + trim wheel
  ctx.fillStyle = 'rgba(30,20,32,0.95)';
  ctx.beginPath();
  ctx.roundRect(W / 2 - 54, 640, 108, 74, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,170,120,0.35)';
  ctx.stroke();
  ctx.fillStyle = '#d8cec4';
  ctx.fillRect(W / 2 - 26, 686 - plane.throttle * 34, 8, 34);
  ctx.fillStyle = '#f2604f';
  ctx.fillRect(W / 2 - 30, 682 - plane.throttle * 34, 16, 8);
  ctx.fillStyle = 'rgba(220,236,228,0.55)';
  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('THR', W / 2, 708);

  // window reflections + warm panel glow
  const glow = ctx.createLinearGradient(0, panelTop - 40, 0, panelTop + 40);
  glow.addColorStop(0, 'rgba(255,170,110,0)');
  glow.addColorStop(1, 'rgba(255,150,100,0.14)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, panelTop - 40, W, 80);
  void t;
}

// ---- full frame -----------------------------------------------------------------

export function renderScene(ctx, scene) {
  const { cam, plane, mission, t, mode } = scene;
  ctx.save();
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);

  ctx.save();
  ctx.translate(CX, CY);
  ctx.rotate(cam.roll * 0.22);
  ctx.translate(-CX, -CY);
  drawSky(ctx, cam, t, scene.tint ?? 0);
  ctx.restore();

  drawClouds(ctx, cam, t, true);

  ctx.save();
  ctx.translate(CX, CY);
  ctx.rotate(cam.roll);
  ctx.translate(-CX, -CY);
  drawTerrain(ctx, cam, t);
  drawVolcanoSmoke(ctx, cam, t);
  drawLavaGlow(ctx, cam, t);
  drawRunway(ctx, cam, t);
  drawRafts(ctx, cam, mission, t);
  drawCrates(ctx, cam, mission, t);
  drawRings(ctx, cam, mission, t);
  ctx.restore();

  drawClouds(ctx, cam, t, false);

  if (mode === 'cockpit') {
    drawGuideArrow(ctx, cam, plane, mission, t);
    drawCockpitFrame(ctx, plane, t);
  } else {
    drawShadow(ctx, cam, plane, t);
    drawGuideArrow(ctx, cam, plane, mission, t);
    drawPlaneChase(ctx, plane, t, { scale: scene.planeScale ?? 0.7, y: scene.planeY ?? 470 });
  }

  // warm sunset bloom over the whole frame + vignette
  const bloom = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  bloom.addColorStop(0, 'rgba(255,170,120,0.05)');
  bloom.addColorStop(0.55, 'rgba(255,150,110,0.02)');
  bloom.addColorStop(1, 'rgba(40,16,40,0.16)');
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  const vig = ctx.createRadialGradient(CX, CY * 0.92, VIEW_H * 0.34, CX, CY, VIEW_H * 0.92);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(16,8,22,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  ctx.restore();
  void onRunway;
  void runwayLocal;
  void smoothstep;
  void lerp;
  void PHYSICS;
}
