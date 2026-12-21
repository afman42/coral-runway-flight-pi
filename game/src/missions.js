// missions.js — three missions in sequence: Beacon Run (8 rings), Cliff Landing (runway) and
// Raft Rescue (timed supply drops). Owns score, timer, win/lose panels and restart.

import { MISSION_DEFS, clamp } from './config.js';
import { RINGS, RAFTS, onRunway, RUNWAY, heightAt } from './world.js';

export function makeMissionState() {
  return {
    index: 0,
    phase: 'brief', // brief | fly | done | failed | complete
    score: 0,
    timer: MISSION_DEFS[0].time,
    progress: 0,
    message: 'PRESS ENTER TO FLY',
    messageAge: 0,
    popups: [],
    ringsPassed: new Set(),
    ringSide: 0,
    crates: [],
    drops: 0,
    landed: false,
    totalTime: 0,
    bestDrop: 0,
  };
}

export const currentMission = (m) => MISSION_DEFS[Math.min(m.index, MISSION_DEFS.length - 1)];

export function say(m, text, tone = 'info') {
  m.message = text;
  m.messageTone = tone;
  m.messageAge = 0;
}

export function popup(m, text, tone = 'amber', life = 2.2) {
  m.popups.push({ text, tone, life, t: 0 });
  if (m.popups.length > 4) m.popups.shift();
}

export function startMission(m, index = m.index) {
  m.index = index;
  m.phase = 'fly';
  m.timer = MISSION_DEFS[index].time;
  m.progress = 0;
  m.ringsPassed = new Set();
  m.crates = [];
  m.drops = 0;
  m.landed = false;
  m.ringSide = 0;
  m.bestDrop = 0;
  say(m, MISSION_DEFS[index].objective, 'info');
}

export function updateMission(m, plane, dt, events) {
  for (const p of m.popups) p.t += dt;
  m.popups = m.popups.filter((p) => p.t < p.life);
  m.messageAge += dt;
  m.totalTime += dt;

  if (m.phase !== 'fly') return;

  const def = currentMission(m);
  m.timer -= dt;
  if (m.timer <= 0) {
    m.timer = 0;
    m.phase = 'failed';
    say(m, 'OUT OF TIME — PRESS R TO RETRY', 'bad');
    return;
  }

  if (def.kind === 'rings') {
    // crossing test: plane must move through the ring plane inside the ring radius
    const next = RINGS.find((r) => !m.ringsPassed.has(r.index));
    for (const r of RINGS) {
      if (m.ringsPassed.has(r.index)) continue;
      const before = (plane.px - r.x) * r.nx + (plane.pz - r.z) * r.nz;
      const after = (plane.x - r.x) * r.nx + (plane.z - r.z) * r.nz;
      if (before < 0 && after >= 0) {
        const t = before === after ? 0 : before / (before - after);
        const cx = plane.px + (plane.x - plane.px) * t;
        const cz = plane.pz + (plane.z - plane.pz) * t;
        const cy = plane.palt + (plane.alt - plane.palt) * t;
        const d = Math.hypot(cx - r.x, cz - r.z, cy - r.y);
        if (d < r.r + 26) {
          m.ringsPassed.add(r.index);
          m.progress = m.ringsPassed.size;
          const bonus = d < r.r * 0.45 ? 100 : 0;
          m.score += 250 + bonus;
          popup(m, bonus ? '+350 BEACON CENTRE' : '+250 BEACON', 'good');
          say(m, `BEACON ${m.progress} / ${def.total} CLEARED`, 'good');
          if (m.progress >= def.total) {
            m.phase = 'done';
            m.score += 500;
            popup(m, '+500 MISSION BONUS', 'good');
            say(m, 'BEACON RUN COMPLETE — PRESS ENTER', 'good');
          }
          break;
        }
      }
    }
    if (next && m.progress === 0) void next;
  } else if (def.kind === 'landing') {
    if (plane.touchdown) {
      const td = plane.touchdown;
      if (td.ok) {
        m.landed = true;
        m.progress = 1;
        m.phase = 'done';
        const finesse = Math.round(clamp((6.2 - td.sink) / 6.2, 0, 1) * 300);
        m.score += 600 + finesse;
        popup(m, `+${600 + finesse} TOUCHDOWN`, 'good');
        say(m, 'LANDED — PRESS ENTER FOR RAFT RESCUE', 'good');
      } else {
        m.phase = 'failed';
        say(m, td.strip ? 'HARD LANDING — PRESS R TO RETRY' : 'TERRAIN IMPACT — PRESS R TO RETRY', 'bad');
        if (plane.hull <= 0) say(m, 'HULL DESTROYED — PRESS R TO RETRY', 'bad');
      }
    }
    if (!plane.touchdown && m.timer < 60) say(m, 'RUNWAY AHEAD — GEAR DOWN, WATCH THE SINK', 'warn');
  } else if (def.kind === 'drops') {
    // crates fall under a chute; score by distance to the nearest un-hit raft
    for (const c of m.crates) {
      if (c.landed) continue;
      c.vy = Math.min(c.vy + 7.5 * dt, 9.5);
      c.y -= c.vy * dt;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      c.vx *= 1 - dt * 0.8;
      c.vz *= 1 - dt * 0.8;
      const g = Math.max(heightAt(c.x, c.z), 0);
      if (c.y <= g + 1.2) {
        c.y = g + 1.2;
        c.landed = true;
        let best = 1e9;
        let bestRaft = null;
        for (const raft of RAFTS) {
          const d = Math.hypot(c.x - raft.x, c.z - raft.z);
          if (d < best) {
            best = d;
            bestRaft = raft;
          }
        }
        const hit = best < 85;
        const pts = hit ? Math.round(420 - best * 1.4) : 60;
        m.score += Math.max(40, pts);
        m.bestDrop = Math.max(m.bestDrop, hit ? Math.max(0, 420 - best * 1.4) : 0);
        if (hit && bestRaft) bestRaft.lit = true;
        popup(m, hit ? `+${Math.max(40, pts)} CRATE ON TARGET` : `+60 CRATE MISSED`, hit ? 'good' : 'warn');
        if (hit) {
          m.progress += 1;
          say(m, `SUPPLIES DELIVERED ${m.progress} / ${def.total}`, 'good');
          if (m.progress >= def.total) {
            m.phase = 'done';
            m.score += 400;
            popup(m, '+400 RESCUE BONUS', 'good');
            say(m, 'ALL RAFTS SUPPLIED — PRESS ENTER', 'good');
          }
        }
        events.push({ type: 'thud', x: c.x, z: c.z });
      }
    }
  }
}

export function dropCrate(m, plane) {
  const c = {
    x: plane.x + Math.sin((plane.heading * Math.PI) / 180) * 6,
    z: plane.z + Math.cos((plane.heading * Math.PI) / 180) * 6,
    y: plane.alt - 4,
    vx: Math.sin((plane.heading * Math.PI) / 180) * plane.speed * 0.35,
    vz: Math.cos((plane.heading * Math.PI) / 180) * plane.speed * 0.35,
    vy: 2,
    landed: false,
    chute: 1,
  };
  m.crates.push(c);
  m.drops += 1;
  popup(m, 'CRATE AWAY', 'amber', 1.4);
  if (m.crates.length > 8) m.crates.shift();
  return c;
}

export function advance(m) {
  if (m.phase === 'done') {
    if (m.index < MISSION_DEFS.length - 1) {
      startMission(m, m.index + 1);
      m.phase = 'brief';
    } else {
      m.phase = 'complete';
      say(m, 'ALL MISSIONS COMPLETE', 'good');
    }
  } else if (m.phase === 'brief') {
    m.phase = 'fly';
    m.timer = currentMission(m).time;
    say(m, currentMission(m).objective, 'info');
  } else if (m.phase === 'complete') {
    m.phase = 'brief';
    m.index = 0;
    m.score = 0;
    startMission(m, 0);
    m.phase = 'brief';
  }
}

export function restartMission(m, plane) {
  startMission(m, m.index);
  m.phase = 'brief';
  m.crates = [];
  for (const r of RAFTS) r.lit = false;
  plane.hull = 100;
  plane.fuel = 100;
  plane.touchdown = null;
  plane.crashFlash = 0;
  say(m, 'MISSION RESET — PRESS ENTER', 'warn');
  void onRunway;
  void RUNWAY;
}
