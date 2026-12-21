// main.js — boot, canvas sizing, the game loop and the wiring between input, physics, missions,
// audio, the renderer and the HUD. ?shot=... swaps in a deterministic screenshot scene.

import { VIEW_W, VIEW_H } from './config.js';
import { makeInput } from './input.js';
import { makeAudio } from './audio.js';
import { makeState, stepPlane, placePlane, runwayApproach } from './physics.js';
import { makeMissionState, startMission, advance, restartMission, updateMission, dropCrate, currentMission, say } from './missions.js';
import { renderScene, makeCamera } from './render.js';
import { drawHud, drawStartOverlay, drawPause, drawEndPanel, drawCompletePanel } from './hud.js';
import { shotFromQuery, buildShotScene } from './shots.js';
import { RINGS, RUNWAY, RAFTS } from './world.js';

const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d', { alpha: false });
const input = makeInput(canvas);
const audio = makeAudio();

let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(VIEW_W * Math.min(dpr, 1.5));
  canvas.height = Math.round(VIEW_H * Math.min(dpr, 1.5));
  canvas.style.width = VIEW_W + 'px';
  canvas.style.height = VIEW_H + 'px';
  fitCss();
}

function fitCss() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const scale = Math.min(w / VIEW_W, h / VIEW_H);
  canvas.style.transform = `scale(${scale})`;
  const overlay = document.getElementById('overlay');
  if (overlay) overlay.style.display = 'none';
}

window.addEventListener('resize', fitCss);

const shot = shotFromQuery(window.location.search);
let scene;
let mode = 'chase';
let paused = false;
let started = false;
let endKind = null;

function newFlight() {
  const plane = makeState(1);
  const mission = makeMissionState();
  const start = RINGS[0];
  placePlane(plane, {
    x: -1130,
    z: -2450,
    alt: 210,
    speed: 150,
    heading: 0,
    roll: 0,
    pitch: 2,
    throttle: 0.8,
  });
  mission.phase = 'brief';
  mission.message = 'PRESS ENTER TO FLY';
  scene = { plane, mission, mode: 'chase', tint: 0, planeScale: 0.7, planeY: 470, skyOffset: 0 };
  void start;
  return scene;
}

newFlight();
if (shot) {
  scene = buildShotScene(shot.name, shot.seed);
  mode = scene.mode;
  started = true;
} else {
  started = false;
}

input.onFirstInteraction(() => {
  audio.ensure();
});

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function handlePress(action) {
  if (action === 'mute') {
    const m = audio.toggleMute();
    say(scene.mission, m ? 'SOUND OFF' : 'SOUND ON', 'info');
    return;
  }
  if (shot) return; // shot scenes are frozen dioramas: no state changes
  if (action === 'camera') {
    mode = mode === 'chase' ? 'cockpit' : 'chase';
    return;
  }
  if (action === 'pause') {
    if (scene.mission.phase !== 'brief') paused = !paused;
    return;
  }
  if (action === 'restart') {
    paused = false;
    endKind = null;
    const m = scene.mission;
    restartMission(m, scene.plane);
    // put the plane back on the approach for this mission
    respawnPlane(m);
    return;
  }
  if (action === 'start') {
    if (!started) {
      started = true;
      audio.ensure();
    }
    const m = scene.mission;
    if (paused) {
      paused = false;
      return;
    }
    if (m.phase === 'done') {
      advance(m);
      endKind = null;
      respawnPlane(m);
      return;
    }
    if (m.phase === 'complete') {
      newFlight();
      started = false;
      return;
    }
    if (m.phase === 'brief') {
      m.phase = 'fly';
      m.messageAge = 5;
      return;
    }
  }
  if (action === 'drop') {
    const m = scene.mission;
    if (m.phase === 'fly' && m.index === 2 && !scene.plane.onGround) dropCrate(m, scene.plane);
  }
}

function respawnPlane(m) {
  const plane = scene.plane;
  plane.hull = 100;
  plane.fuel = 100;
  plane.touchdown = null;
  plane.crashFlash = 0;
  plane.onGround = false;
  if (m.index === 0) {
    const r = RINGS.find((x) => !m.ringsPassed.has(x.index)) || RINGS[0];
    const prev = RINGS[Math.max(0, r.index - 2)];
    const hx = r.x - (prev.x - r.x) * 0.6;
    const hz = r.z - (prev.z - r.z) * 0.6;
    placePlane(plane, {
      x: hx,
      z: hz,
      alt: r.y + 30,
      speed: 152,
      heading: (Math.atan2(r.x - hx, r.z - hz) * 180) / Math.PI,
      roll: 0,
      pitch: 2,
      throttle: 0.82,
    });
  } else if (m.index === 1) {
    const app = runwayApproach(1500, 0);
    placePlane(plane, {
      x: app.x,
      z: app.z,
      alt: app.alt,
      speed: 132,
      heading: app.heading,
      roll: 0,
      pitch: -2,
      throttle: 0.5,
    });
  } else {
    const raft = RAFTS.find((r) => !r.lit) || RAFTS[0];
    const fx = raft.x - RUNWAY.dirX * 0 - 120;
    const fz = raft.z + 620;
    placePlane(plane, {
      x: fx,
      z: fz,
      alt: 190,
      speed: 140,
      heading: (Math.atan2(raft.x - fx, raft.z - fz) * 180) / Math.PI,
      roll: 0,
      pitch: 0,
      throttle: 0.7,
    });
  }
}

let prevX = 0;
let prevZ = 0;
let prevAlt = 0;
let last = performance.now();
let elapsed = 0;
const events = [];

function frame(now) {
  const rawDt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const dt = shot ? 1 / 60 : rawDt;
  elapsed += dt;
  const t = elapsed;

  for (const a of input.takePresses()) handlePress(a);

  const controls = input.state();
  const plane = scene.plane;
  const m = scene.mission;
  plane.px = prevX;
  plane.pz = prevZ;
  plane.palt = prevAlt;

  if (shot) {
    // keep the diorama alive: rings pulse, props spin, nothing changes state
    stepPlane(plane, { ...controls, bankLeft: false, bankRight: false, climb: false, descend: false, throttleUp: false, throttleDown: false, mouseSteer: 0 }, 0);
  } else if (started && !paused && m.phase === 'fly') {
    stepPlane(plane, controls, dt);
    updateMission(m, plane, dt, events);
    if (m.phase === 'done') endKind = 'done';
    if (m.phase === 'failed') endKind = 'failed';
  } else if (!paused && m.phase !== 'fly') {
    // panels: let the plane keep flying gently so the scene breathes behind them
    stepPlane(plane, { ...controls, bankLeft: false, bankRight: false, climb: false, descend: false }, dt * 0.35);
  }

  // audio events
  while (events.length) {
    const e = events.shift();
    if (e.type === 'thud') audio.thud();
  }
  if (m.phase === 'fly' && m.popups.length && m.popups[m.popups.length - 1].t < 0.02) audio.chime();
  audio.update(plane, dt);

  prevX = plane.x;
  prevZ = plane.z;
  prevAlt = plane.alt;

  const cam = makeCamera(plane, mode, { skyOffset: scene.skyOffset || 0 });
  const plan = {
    cam,
    plane,
    mission: m,
    t,
    mode,
    tint: scene.tint || 0,
    planeScale: scene.planeScale,
    planeY: scene.planeY,
  };
  renderScene(ctx, plan);

  drawHud(ctx, plane, m, { viewLabel: mode === 'cockpit' ? 'COCKPIT VIEW — C TO SWITCH' : 'CHASE VIEW — C TO SWITCH' });

  if (!shot) {
    if (m.phase === 'brief') drawStartOverlay(ctx, m);
    if (paused) drawPause(ctx);
    if (m.phase === 'done') drawEndPanel(ctx, m, 'done');
    if (m.phase === 'failed') drawEndPanel(ctx, m, 'failed');
    if (m.phase === 'complete') drawCompletePanel(ctx, m);
    if (!started) drawStartOverlay(ctx, m);
  }

  requestAnimationFrame(frame);
}

resize();
ctx.imageSmoothingEnabled = true;
// prime the projection once so the first frame already has the plane placed
prevX = scene.plane.x;
prevZ = scene.plane.z;
prevAlt = scene.plane.alt;
requestAnimationFrame(frame);

// expose a tiny hook for the screenshot harness: it only reads state, never mutates it
window.__coral = {
  get scene() {
    return scene;
  },
  get shot() {
    return shot;
  },
  currentMission,
};
