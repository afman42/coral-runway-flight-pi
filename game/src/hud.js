// hud.js — the instrument panel drawn over every frame: tapes, horizon, compass, gauges,
// mission banner, minimap and message line, plus the start/pause/complete overlays.

import { VIEW_W, VIEW_H, PALETTE, HUD_FONT, clamp, lerp, rgb } from './config.js';
import { RINGS, RAFTS, RUNWAY, heightAt, onRunway } from './world.js';
import { currentMission } from './missions.js';

const C = PALETTE;
const D2R = Math.PI / 180;

function panel(ctx, x, y, w, h, alpha = 0.55, stroke = 0.5) {
  ctx.fillStyle = rgb(C.plum, alpha);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 7);
  ctx.fill();
  ctx.strokeStyle = rgb(C.amber, stroke);
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function label(ctx, text, x, y, size = 13, color = C.hudDim, align = 'left', weight = '600') {
  ctx.font = `${weight} ${size}px ${HUD_FONT}`;
  ctx.fillStyle = rgb(color);
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

function bigNum(ctx, text, x, y, size = 40, color = C.hudInk) {
  ctx.font = `700 ${size}px ${HUD_FONT}`;
  ctx.fillStyle = rgb(color);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

const pad3 = (n) => String(Math.round(((n % 360) + 360) % 360)).padStart(3, '0');

// ---- tapes ----------------------------------------------------------------------

function altTape(ctx, plane) {
  const x = 22;
  const y = 214;
  const h = 268;
  panel(ctx, x, y, 96, h, 0.5);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 2, y + 2, 92, h - 4);
  ctx.clip();
  const pxPerFt = 0.34;
  const base = plane.alt;
  for (let ft = Math.floor((base - 400) / 100) * 100; ft < base + 400; ft += 100) {
    const yy = y + h / 2 - (ft - base) * pxPerFt;
    if (yy < y + 6 || yy > y + h - 6) continue;
    const major = ft % 500 === 0;
    ctx.strokeStyle = rgb(C.hudInk, major ? 0.8 : 0.3);
    ctx.lineWidth = major ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(x + 60, yy);
    ctx.lineTo(x + 88, yy);
    ctx.stroke();
    if (major) label(ctx, String(ft), x + 56, yy + 4, 12, C.hudInk, 'right');
  }
  ctx.restore();
  // current value box
  ctx.fillStyle = rgb(C.plumSoft, 0.95);
  ctx.beginPath();
  ctx.roundRect(x + 8, y + h / 2 - 15, 74, 30, 4);
  ctx.fill();
  ctx.strokeStyle = rgb(C.amber, 0.9);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  bigNum(ctx, String(Math.round(plane.alt)).padStart(4, ' '), x + 46, y + h / 2 + 9, 21);
  label(ctx, 'ALT FT', x + 48, y - 8, 13, C.amber, 'center', '700');
  // vertical speed caret
  const vsi = clamp(plane.sink / 12, -1, 1);
  ctx.fillStyle = rgb(vsi > 0 ? C.coral : C.green, 0.9);
  ctx.beginPath();
  ctx.moveTo(x + 80, y + h / 2 + vsi * 60);
  ctx.lineTo(x + 92, y + h / 2 + vsi * 60 - 5);
  ctx.lineTo(x + 92, y + h / 2 + vsi * 60 + 5);
  ctx.closePath();
  ctx.fill();
}

function spdTape(ctx, plane) {
  const x = VIEW_W - 118;
  const y = 214;
  const h = 268;
  panel(ctx, x, y, 96, h, 0.5);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 2, y + 2, 92, h - 4);
  ctx.clip();
  const pxPerKt = 1.05;
  const base = plane.speed;
  for (let kt = Math.floor((base - 120) / 10) * 10; kt < base + 120; kt += 10) {
    const yy = y + h / 2 - (kt - base) * pxPerKt;
    if (yy < y + 6 || yy > y + h - 6) continue;
    const major = kt % 50 === 0;
    ctx.strokeStyle = rgb(C.hudInk, major ? 0.8 : 0.3);
    ctx.lineWidth = major ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(x + 8, yy);
    ctx.lineTo(x + 36, yy);
    ctx.stroke();
    if (major) label(ctx, String(kt), x + 40, yy + 4, 12, C.hudInk, 'left');
  }
  // stall band
  ctx.fillStyle = rgb(C.red, 0.22);
  const stallY = y + h / 2 - (78 - base) * pxPerKt;
  ctx.fillRect(x + 2, stallY, 92, h - (stallY - y));
  ctx.restore();
  ctx.fillStyle = rgb(C.plumSoft, 0.95);
  ctx.beginPath();
  ctx.roundRect(x + 14, y + h / 2 - 15, 74, 30, 4);
  ctx.fill();
  ctx.strokeStyle = rgb(C.amber, 0.9);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  bigNum(ctx, String(Math.round(plane.speed)).padStart(3, ' '), x + 52, y + h / 2 + 9, 21);
  label(ctx, 'SPD KT', x + 48, y - 8, 13, C.amber, 'center', '700');
  if (plane.speed < 82) {
    ctx.fillStyle = rgb(C.red, 0.5 + 0.5 * Math.sin(Date.now() / 120));
    ctx.beginPath();
    ctx.roundRect(x - 6, y + h + 8, 108, 26, 4);
    ctx.fill();
    label(ctx, 'STALL', x + 48, y + h + 27, 18, C.white, 'center', '800');
  }
}

// ---- compass -------------------------------------------------------------------

function compass(ctx, plane, target) {
  const cx = VIEW_W / 2;
  const y = 18;
  const w = 470;
  panel(ctx, cx - w / 2, y, w, 54, 0.52);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - w / 2 + 6, y + 2, w - 12, 50);
  ctx.clip();
  const span = 70;
  const pxDeg = w / span;
  for (let d = -span / 2; d <= span / 2; d += 5) {
    const hdg = plane.heading + d;
    const x = cx + d * pxDeg;
    const major = Math.abs(Math.round(hdg / 10) * 10 - hdg) < 0.001 && Math.round(hdg) % 10 === 0;
    const isCard = Math.abs(((hdg % 360) + 360) % 360 % 90) < 0.001;
    ctx.strokeStyle = rgb(isCard ? C.beaconHot : C.hudInk, isCard ? 0.95 : major ? 0.55 : 0.28);
    ctx.lineWidth = isCard ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y + 34);
    ctx.lineTo(x, y + (isCard ? 44 : major ? 41 : 38));
    ctx.stroke();
    if (isCard) {
      const name = ['N', 'E', 'S', 'W'][Math.round((((hdg % 360) + 360) % 360) / 90) % 4];
      label(ctx, name, x, y + 26, 15, C.beaconHot, 'center', '800');
    } else if (major) {
      label(ctx, String(Math.round(((hdg % 360) + 360) % 360)).padStart(3, '0'), x, y + 26, 11, C.hudDim, 'center');
    }
  }
  ctx.restore();
  // centre pointer + digital heading
  ctx.fillStyle = rgb(C.coral);
  ctx.beginPath();
  ctx.moveTo(cx, y + 52);
  ctx.lineTo(cx - 8, y + 42);
  ctx.lineTo(cx + 8, y + 42);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = rgb(C.plum, 0.96);
  ctx.beginPath();
  ctx.roundRect(cx - 36, y + 52, 72, 22, 4);
  ctx.fill();
  ctx.strokeStyle = rgb(C.amber, 0.8);
  ctx.stroke();
  bigNum(ctx, pad3(plane.heading), cx, y + 70, 17, C.beaconHot);
  // bearing bug toward the active target
  if (target) {
    const brg = Math.atan2(target.x - plane.x, target.z - plane.z) / D2R;
    let d = ((brg - plane.heading + 540) % 360) - 180;
    d = clamp(d, -span / 2, span / 2);
    const bx = cx + d * pxDeg;
    ctx.strokeStyle = rgb(C.green, 0.9);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, y + 34);
    ctx.lineTo(bx - 5, y + 44);
    ctx.lineTo(bx + 5, y + 44);
    ctx.closePath();
    ctx.stroke();
  }
}

// ---- mission banner, score, timer ----------------------------------------------

function banner(ctx, plane, m) {
  const def = currentMission(m);
  panel(ctx, 18, 16, 322, 108, 0.58);
  label(ctx, def.name, 34, 44, 24, C.beaconHot, 'left', '800');
  label(ctx, def.objective, 34, 66, 12, C.hudInk, 'left', '500');
  const prog = def.kind === 'rings' ? `${m.progress} / ${def.total} RINGS` : def.kind === 'drops' ? `${m.progress} / ${def.total} RAFTS` : m.landed ? 'ON THE STRIP' : 'ALIGN 20°  GEAR DOWN';
  label(ctx, prog, 34, 88, 15, C.green, 'left', '700');
  // progress pips
  const n = Math.min(def.total, 8);
  for (let i = 0; i < n; i++) {
    const px = 34 + i * 20;
    const done = i < m.progress;
    ctx.fillStyle = done ? rgb(C.beacon) : rgb(C.hudDim, 0.28);
    ctx.beginPath();
    ctx.roundRect(px, 96, 14, 8, 2);
    ctx.fill();
  }
  // distance to next target
  const tgt = activeTarget(m, plane);
  if (tgt) {
    const d = Math.hypot(tgt.x - plane.x, tgt.z - plane.z) / 1000;
    label(ctx, `${d.toFixed(1)} km AHEAD`, 34, 116, 11, C.hudDim, 'left', '500');
  }
}

function activeTarget(m, plane) {
  if (m.index === 0) return RINGS.find((r) => !m.ringsPassed.has(r.index)) || null;
  if (m.index === 1) return { x: RUNWAY.x, z: RUNWAY.z };
  if (m.index === 2) {
    let best = null;
    let bd = 1e9;
    for (const r of RAFTS) {
      if (r.lit) continue;
      const d = Math.hypot(r.x - plane.x, r.z - plane.z);
      if (d < bd) {
        bd = d;
        best = r;
      }
    }
    return best;
  }
  return null;
}

function statusBlock(ctx, m) {
  panel(ctx, VIEW_W - 322, 16, 304, 108, 0.58);
  label(ctx, 'SCORE', VIEW_W - 304, 42, 12, C.hudDim, 'left', '700');
  bigNum(ctx, String(m.score).padStart(5, '0'), VIEW_W - 196, 46, 26, C.hudInk);
  label(ctx, 'TIME', VIEW_W - 304, 74, 12, C.hudDim, 'left', '700');
  const t = Math.max(0, m.timer);
  const mm = Math.floor(t / 60);
  const ss = Math.floor(t % 60);
  bigNum(ctx, `${mm}:${String(ss).padStart(2, '0')}`, VIEW_W - 196, 78, 26, t < 30 ? C.red : C.hudInk);
  // fuel / hull / throttle bars
  const bar = (x, y, w, frac, col, text) => {
    ctx.fillStyle = rgb(C.hudDim, 0.22);
    ctx.beginPath();
    ctx.roundRect(x, y, w, 10, 4);
    ctx.fill();
    ctx.fillStyle = rgb(col);
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(3, w * clamp(frac, 0, 1)), 10, 4);
    ctx.fill();
    label(ctx, text, x, y - 4, 10, C.hudDim, 'left', '700');
  };
  bar(VIEW_W - 304, 100, 130, planeFuel, C.green, 'FUEL');
  bar(VIEW_W - 160, 100, 130, planeHull, planeHull < 40 ? C.red : C.coral, 'HULL');
  void m;
}

let planeFuel = 1;
let planeHull = 1;

// ---- horizon + gauges ----------------------------------------------------------

function horizon(ctx, plane) {
  const x = 22;
  const y = VIEW_H - 196;
  const w = 214;
  const h = 176;
  panel(ctx, x, y, w, h, 0.55);
  const cx = x + w / 2;
  const cy = y + h / 2 - 8;
  const r = 68;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll * D2R);
  const pitchOff = -plane.pitch * 1.6;
  // sky / ground
  const g = ctx.createLinearGradient(0, -r + pitchOff, 0, r + pitchOff);
  g.addColorStop(0, '#2c4a72');
  g.addColorStop(0.49, '#7fb0d8');
  g.addColorStop(0.51, '#8a5a3a');
  g.addColorStop(1, '#3a2418');
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.strokeStyle = '#f4ecdc';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-r, pitchOff);
  ctx.lineTo(r, pitchOff);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(244,236,220,0.6)';
  for (let p = -30; p <= 30; p += 10) {
    if (p === 0) continue;
    const py = pitchOff + p * 1.6;
    const ww = p % 20 === 0 ? 26 : 14;
    ctx.beginPath();
    ctx.moveTo(-ww, py);
    ctx.lineTo(ww, py);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = rgb(C.amber, 0.85);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // fixed aircraft symbol
  ctx.strokeStyle = rgb(C.beaconHot);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy);
  ctx.lineTo(cx - 12, cy);
  ctx.moveTo(cx + 12, cy);
  ctx.lineTo(cx + 34, cy);
  ctx.moveTo(cx, cy - 3);
  ctx.lineTo(cx, cy + 3);
  ctx.stroke();
  // turn indicator arc below
  const ti = clamp(plane.roll / 46, -1, 1);
  ctx.strokeStyle = rgb(C.hudDim, 0.6);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, y + h - 14, 30, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  const ta = Math.PI * 1.5 + ti * Math.PI * 0.32;
  ctx.fillStyle = rgb(C.green, 0.95);
  ctx.beginPath();
  ctx.arc(cx + Math.cos(ta) * 30, y + h - 14 + Math.sin(ta) * 30, 4, 0, Math.PI * 2);
  ctx.fill();
  label(ctx, 'ATTITUDE', cx, y + 18, 10, C.hudDim, 'center', '700');
}

function gauges(ctx, plane) {
  const x = VIEW_W - 236;
  const y = VIEW_H - 196;
  panel(ctx, x, y, 214, 176, 0.55);
  label(ctx, 'THROTTLE', x + 16, y + 22, 11, C.hudDim, 'left', '700');
  const barW = 182;
  ctx.fillStyle = rgb(C.hudDim, 0.22);
  ctx.beginPath();
  ctx.roundRect(x + 16, y + 30, barW, 14, 5);
  ctx.fill();
  const tg = ctx.createLinearGradient(x + 16, 0, x + 16 + barW, 0);
  tg.addColorStop(0, '#ffb56b');
  tg.addColorStop(1, '#ff6a58');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.roundRect(x + 16, y + 30, Math.max(4, barW * plane.throttle), 14, 5);
  ctx.fill();
  bigNum(ctx, `${Math.round(plane.throttle * 100)}%`, x + 107, y + 70, 30, C.beaconHot);
  // gear + flaps + brake lamps
  const lamp = (lx, ly, on, col, text) => {
    ctx.fillStyle = rgb(on ? col : C.hudDim, on ? 0.95 : 0.18);
    ctx.beginPath();
    ctx.roundRect(lx, ly, 56, 22, 4);
    ctx.fill();
    label(ctx, text, lx + 28, ly + 15, 11, on ? C.plum : C.hudDim, 'center', '800');
  };
  lamp(x + 16, y + 86, plane.alt < 620, C.green, 'GEAR');
  lamp(x + 80, y + 86, true, C.beaconHot, 'LTS');
  lamp(x + 144, y + 86, plane.onGround, C.coral, 'BRAKE');
  // heading rose
  const cx = x + 107;
  const cy = y + 140;
  ctx.strokeStyle = rgb(C.hudDim, 0.5);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 23, cy + Math.sin(a) * 23);
    ctx.lineTo(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28);
    ctx.stroke();
  }
  const ha = plane.heading * D2R;
  ctx.strokeStyle = rgb(C.coral);
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.sin(ha) * 22, cy - Math.cos(ha) * 22);
  ctx.stroke();
  label(ctx, `${Math.round(plane.fuel)}% FUEL`, cx, cy + 44, 11, C.hudDim, 'center', '700');
}

// ---- minimap -------------------------------------------------------------------

function minimap(ctx, plane, m) {
  const w = 190;
  const h = 190;
  const x = VIEW_W - w - 20;
  const y = VIEW_H - h - 214;
  panel(ctx, x, y, w, h, 0.6);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const scale = w / 5400;
  const px = (wx) => cx + (wx - plane.x) * scale;
  const py = (wz) => cy - (wz - plane.z) * scale;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 2, w - 4, h - 4, 6);
  ctx.clip();
  ctx.fillStyle = rgb([20, 46, 62], 0.85);
  ctx.fillRect(x, y, w, h);
  // coastline strip: sea to the west
  ctx.fillStyle = rgb([38, 78, 60], 0.9);
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let i = 0; i <= 24; i++) {
    const wz = plane.z - 2700 + (5400 * i) / 24;
    ctx.lineTo(px(-1000 + 340 * Math.sin(wz * 0.0006)) , py(wz));
  }
  ctx.lineTo(x + w, y);
  ctx.closePath();
  ctx.fill();
  // lagoon
  ctx.fillStyle = rgb(C.lagoon, 0.85);
  ctx.beginPath();
  ctx.ellipse(px(-1290), py(-620), 265 * scale, 350 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  // volcano
  ctx.fillStyle = rgb([92, 52, 48], 0.9);
  ctx.beginPath();
  ctx.ellipse(px(500), py(1450), 1250 * scale, 1250 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  // runway strip
  ctx.strokeStyle = rgb(C.runwayMark, 0.95);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(px(RUNWAY.x - RUNWAY.dirX * 450), py(RUNWAY.z - RUNWAY.dirZ * 450));
  ctx.lineTo(px(RUNWAY.x + RUNWAY.dirX * 450), py(RUNWAY.z + RUNWAY.dirZ * 450));
  ctx.stroke();
  // rings
  for (const r of RINGS) {
    const done = m.ringsPassed.has(r.index);
    ctx.fillStyle = rgb(done ? C.hudDim : C.beacon, done ? 0.5 : 1);
    ctx.beginPath();
    ctx.arc(px(r.x), py(r.z), done ? 2 : 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // mission target line
  const tgt = activeTarget(m, plane);
  if (tgt) {
    ctx.strokeStyle = rgb(C.coral, 0.7);
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px(tgt.x), py(tgt.z));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // rafts
  if (m.index === 2) {
    for (const r of RAFTS) {
      ctx.fillStyle = rgb(r.lit ? C.green : C.coral, 0.95);
      ctx.beginPath();
      ctx.arc(px(r.x), py(r.z), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // own plane arrow
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.heading * D2R);
  ctx.fillStyle = rgb(C.beaconHot);
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(6, 7);
  ctx.lineTo(0, 4);
  ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.restore();
  label(ctx, 'NORTH', x + 8, y + 16, 10, C.hudDim, 'left', '700');
  ctx.strokeStyle = rgb(C.hudDim, 0.7);
  ctx.beginPath();
  ctx.moveTo(x + w - 16, y + 26);
  ctx.lineTo(x + w - 16, y + 10);
  ctx.stroke();
}

// ---- popups + message line ------------------------------------------------------

function messages(ctx, m) {
  let y = VIEW_H - 118;
  for (const p of m.popups) {
    const a = clamp(1 - p.t / p.life, 0, 1);
    const rise = Math.min(p.t * 34, 40);
    ctx.globalAlpha = Math.min(1, a * 1.6);
    const col = p.tone === 'good' ? C.green : p.tone === 'bad' ? C.red : C.beaconHot;
    ctx.font = `800 28px ${HUD_FONT}`;
    ctx.textAlign = 'center';
    ctx.strokeStyle = rgb(C.plum, 0.85);
    ctx.lineWidth = 5;
    ctx.strokeText(p.text, VIEW_W / 2, y - rise);
    ctx.fillStyle = rgb(col);
    ctx.fillText(p.text, VIEW_W / 2, y - rise);
    ctx.globalAlpha = 1;
    y -= 36;
  }
  if (m.message && m.messageAge < 5.5) {
    const a = clamp((5.5 - m.messageAge) / 0.8, 0, 1);
    ctx.globalAlpha = a;
    const col = m.messageTone === 'good' ? C.green : m.messageTone === 'bad' ? C.red : m.messageTone === 'warn' ? C.amber : C.hudInk;
    const w = Math.min(700, 26 + m.message.length * 12);
    panel(ctx, VIEW_W / 2 - w / 2, VIEW_H - 62, w, 34, 0.66);
    label(ctx, m.message, VIEW_W / 2, VIEW_H - 39, 17, col, 'center', '800');
    ctx.globalAlpha = 1;
  }
}

// ---- public entry ---------------------------------------------------------------

export function drawHud(ctx, plane, m, opts = {}) {
  planeFuel = plane.fuel / 100;
  planeHull = plane.hull / 100;
  const tgt = activeTarget(m, plane);
  compass(ctx, plane, tgt);
  banner(ctx, plane, m);
  statusBlock(ctx, m);
  altTape(ctx, plane);
  spdTape(ctx, plane);
  horizon(ctx, plane);
  gauges(ctx, plane);
  minimap(ctx, plane, m);
  messages(ctx, m);
  if (opts.viewLabel) {
    label(ctx, opts.viewLabel, VIEW_W / 2, VIEW_H - 74, 11, C.hudDim, 'center', '700');
  }
  void heightAt;
  void onRunway;
  void lerp;
}

export function drawStartOverlay(ctx, m) {
  // title card on the left, so the plane and terrain stay visible
  const x = 60;
  const y = 176;
  panel(ctx, x, y, 486, 322, 0.72, 0.65);
  label(ctx, 'CORAL RUNWAY', x + 28, y + 62, 44, C.beaconHot, 'left', '800');
  label(ctx, 'SUNSET RESCUE FLIGHT', x + 30, y + 90, 15, C.hudInk, 'left', '600');
  const lines = [
    ['ARROWS / A D', 'bank left - right'],
    ['UP / DOWN', 'climb - descend'],
    ['W / S', 'throttle up - down'],
    ['MOUSE', 'gentle steering'],
    ['SPACE', 'drop crate / brake'],
    ['C   P   M   R', 'camera pause mute restart'],
  ];
  lines.forEach(([k, v], i) => {
    const ly = y + 128 + i * 26;
    label(ctx, k, x + 30, ly, 13, C.amber, 'left', '700');
    label(ctx, v, x + 200, ly, 13, C.hudInk, 'left', '500');
  });
  label(ctx, currentMission(m).name + ' — ' + currentMission(m).brief, x + 28, y + 288, 11, C.hudDim, 'left', '500');
  const pulse = 0.6 + 0.4 * Math.sin(Date.now() / 320);
  ctx.globalAlpha = pulse;
  label(ctx, 'PRESS ENTER TO FLY', x + 28, y + 312, 17, C.green, 'left', '800');
  ctx.globalAlpha = 1;
}

export function drawPause(ctx) {
  ctx.fillStyle = 'rgba(12,8,18,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(ctx, VIEW_W / 2 - 190, VIEW_H / 2 - 70, 380, 140, 0.9);
  label(ctx, 'PAUSED', VIEW_W / 2, VIEW_H / 2 - 20, 34, C.beaconHot, 'center', '800');
  label(ctx, 'P RESUME    R RESTART    M MUTE', VIEW_W / 2, VIEW_H / 2 + 14, 13, C.hudInk, 'center', '600');
  label(ctx, 'ARROWS BANK   UP/DOWN CLIMB   W/S THROTTLE', VIEW_W / 2, VIEW_H / 2 + 40, 11, C.hudDim, 'center', '500');
}

export function drawEndPanel(ctx, m, kind) {
  const good = kind === 'done';
  ctx.fillStyle = good ? 'rgba(14,26,20,0.55)' : 'rgba(30,8,14,0.6)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const w = 560;
  const h = 232;
  const x = VIEW_W / 2 - w / 2;
  const y = VIEW_H / 2 - h / 2 - 20;
  panel(ctx, x, y, w, h, 0.92, 0.8);
  label(ctx, good ? 'MISSION COMPLETE' : 'MISSION FAILED', VIEW_W / 2, y + 54, 34, good ? C.green : C.red, 'center', '800');
  label(ctx, currentMission(m).name, VIEW_W / 2, y + 84, 15, C.hudInk, 'center', '700');
  bigNum(ctx, String(m.score).padStart(5, '0'), VIEW_W / 2, y + 136, 44, C.beaconHot);
  label(ctx, 'TOTAL SCORE', VIEW_W / 2, y + 156, 12, C.hudDim, 'center', '700');
  label(ctx, good ? 'PRESS ENTER TO CONTINUE' : 'PRESS R TO RETRY THIS MISSION', VIEW_W / 2, y + 200, 16, good ? C.green : C.amber, 'center', '800');
}

export function drawCompletePanel(ctx, m) {
  ctx.fillStyle = 'rgba(16,10,24,0.68)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const w = 600;
  const h = 280;
  const x = VIEW_W / 2 - w / 2;
  const y = VIEW_H / 2 - h / 2 - 10;
  panel(ctx, x, y, w, h, 0.94, 0.9);
  label(ctx, 'ALL MISSIONS COMPLETE', VIEW_W / 2, y + 56, 30, C.beaconHot, 'center', '800');
  label(ctx, 'THE COAST IS RESCUED BEFORE THE SUN GOES DOWN', VIEW_W / 2, y + 84, 12, C.hudInk, 'center', '500');
  bigNum(ctx, String(m.score).padStart(5, '0'), VIEW_W / 2, y + 152, 52, C.green);
  label(ctx, 'FINAL SCORE', VIEW_W / 2, y + 174, 12, C.hudDim, 'center', '700');
  label(ctx, `FLIGHT TIME ${Math.round(m.totalTime)} s`, VIEW_W / 2, y + 204, 13, C.hudInk, 'center', '600');
  label(ctx, 'PRESS ENTER TO FLY AGAIN', VIEW_W / 2, y + 244, 16, C.amber, 'center', '800');
}
