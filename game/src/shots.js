// shots.js — deterministic scenes for the four screenshots. Each one places the plane, sets the
// mission state and lets the normal loop render it live, so a headless capture after a virtual
// time budget grabs a real frame of the game's own code.

import { RINGS, RAFTS, RUNWAY, RAFTS as R, heightAt } from './world.js';
import { makeState, placePlane, runwayApproach } from './physics.js';
import { makeMissionState, startMission, popup, say } from './missions.js';

export const SHOT_NAMES = ['cover', 'cockpit', 'beacon', 'rescue'];

export function shotFromQuery(search) {
  const params = new URLSearchParams(search);
  const name = params.get('shot');
  if (!name || !SHOT_NAMES.includes(name)) return null;
  return { name, seed: Number(params.get('seed') || 1) };
}

export function buildShotScene(name, seed = 1) {
  const plane = makeState(seed);
  const mission = makeMissionState();
  const scene = { name, mode: 'chase', plane, mission, tint: 0, planeScale: 0.72, planeY: 470, skyOffset: 0 };

  if (name === 'cover') {
    // banking toward ring 3, volcano behind-right, cliff runway and lagoon below
    startMission(mission, 0);
    mission.phase = 'fly';
    mission.progress = 3;
    mission.ringsPassed = new Set([0, 1, 2]);
    mission.score = 800;
    mission.timer = 196;
    mission.message = 'BEACON 4 AHEAD';
    mission.messageAge = 1.2;
    placePlane(plane, {
      x: -1450,
      z: -1050,
      alt: 188,
      speed: 158,
      heading: 17.6,
      roll: 16,
      pitch: 3,
      throttle: 0.86,
    });
    scene.mode = 'chase';
    scene.planeScale = 0.68;
    scene.planeY = 536;
  } else if (name === 'cockpit') {
    startMission(mission, 1);
    mission.phase = 'fly';
    mission.progress = 0;
    mission.score = 1450;
    mission.timer = 118;
    mission.ringsPassed = new Set([0, 1, 2, 3, 4, 5, 6, 7]);
    mission.message = 'RUNWAY AHEAD — GEAR DOWN';
    mission.messageAge = 0.6;
    const app = runwayApproach(600, -8);
    placePlane(plane, {
      x: app.x,
      z: app.z,
      alt: app.alt,
      speed: 124,
      heading: app.heading,
      roll: 0,
      pitch: -5,
      throttle: 0.5,
    });
    scene.mode = 'cockpit';
    scene.skyOffset = 0;
  } else if (name === 'beacon') {
    startMission(mission, 0);
    mission.phase = 'fly';
    mission.progress = 4;
    mission.ringsPassed = new Set([0, 1, 2, 3]);
    mission.score = 1650;
    mission.timer = 171;
    // just threading ring 4, close to the camera, town + lighthouse below
    const ring = RINGS[4];
    placePlane(plane, {
      x: ring.x - ring.nx * 250,
      z: ring.z - ring.nz * 250,
      alt: ring.y - 34,
      speed: 150,
      heading: (Math.atan2(ring.nx, ring.nz) * 180) / Math.PI,
      roll: -8,
      pitch: 1,
      throttle: 0.9,
    });
    popup(mission, '+250 BEACON', 'good', 9);
    mission.message = 'BEACON 5 / 8 CLEARED';
    mission.messageAge = 0.4;
    scene.planeScale = 0.62;
    scene.planeY = 548;
  } else if (name === 'rescue') {
    startMission(mission, 2);
    mission.phase = 'fly';
    mission.progress = 1;
    mission.score = 2100;
    mission.timer = 96;
    mission.message = 'CRATE AWAY — HOLD THE RAFT IN THE RETICLE';
    mission.messageAge = 0.5;
    const raft = RAFTS[1];
    placePlane(plane, {
      x: raft.x + 20,
      z: raft.z + 300,
      alt: 178,
      speed: 132,
      heading: 6,
      roll: 9,
      pitch: -3,
      throttle: 0.62,
    });
    // crate already falling toward the raft, under its chute
    mission.crates.push({
      x: raft.x + 12,
      z: raft.z + 128,
      y: 96,
      vx: 1.2,
      vz: 3.4,
      vy: 6.5,
      landed: false,
      chute: 1,
    });
    RAFTS[0].lit = true;
    scene.tint = 0.28;
    scene.planeScale = 0.66;
    scene.planeY = 500;
  }
  void R;
  void heightAt;
  void say;
  return scene;
}
