// physics.js — the flight model. Speed comes from throttle, drag and the gravity component along
// the flight path; lift falls away under stall speed; bank turns the heading; hard contact breaks
// the hull, a gentle aligned touchdown on the cliff strip is a landing and refuels the tanks.

import { PHYSICS, clamp, lerp } from './config.js';
import { heightAt, onRunway, RUNWAY, runwayLocal } from './world.js';

const DEG = Math.PI / 180;

export function makeState(seed = 1) {
  return {
    seed,
    x: -1130,
    z: -2450,
    alt: 190,
    speed: 155,
    heading: 0,
    pitch: 0,
    roll: 0,
    throttle: 0.82,
    fuel: 100,
    hull: 100,
    onGround: false,
    stalled: false,
    sink: 0,
    time: 0,
    crashFlash: 0,
    landFlash: 0,
    touchSink: 0,
    touchdown: null,
  };
}

export function placePlane(s, { x, z, alt, speed, heading, roll = 0, pitch = 0, throttle = 0.8 }) {
  s.x = x;
  s.z = z;
  s.alt = alt;
  s.speed = speed;
  s.heading = heading;
  s.roll = roll;
  s.pitch = pitch;
  s.throttle = throttle;
  s.onGround = false;
  s.stalled = false;
}

export function stepPlane(s, controls, dt) {
  const P = PHYSICS;
  const c = controls;
  // ---- throttle & fuel
  if (c.throttleUp) s.throttle = clamp(s.throttle + P.throttleRate * dt, 0, 1);
  if (c.throttleDown) s.throttle = clamp(s.throttle - P.throttleRate * dt, 0, 1);
  if (s.fuel <= 0) s.throttle = Math.max(0, s.throttle - dt * 0.5);
  s.fuel = clamp(s.fuel - P.fuelBurn * (0.25 + s.throttle) * dt * 10, 0, 100);

  // ---- bank / pitch with an auto-level tendency
  let bankInput = 0;
  if (c.bankLeft) bankInput -= 1;
  if (c.bankRight) bankInput += 1;
  if (c.mouseSteer) bankInput = clamp(bankInput + c.mouseSteer, -1, 1);
  if (bankInput !== 0) s.roll = clamp(s.roll + bankInput * P.bankRate * 46 * dt, -46, 46);
  else s.roll = lerp(s.roll, 0, clamp(P.bankReturn * dt, 0, 1));

  const pitchInput = (c.climb ? 1 : 0) - (c.descend ? 1 : 0);
  const lift = clamp((s.speed - P.stallSpeed) / 40, -1, 1);
  s.stalled = s.speed < P.stallSpeed;
  const targetPitch = pitchInput * 24 - (s.stalled ? 16 : 0) + (s.onGround ? 0 : 0);
  s.pitch = lerp(s.pitch, clamp(targetPitch, -32, 30), clamp(dt * 2.6, 0, 1));

  // ---- heading from bank
  s.heading += Math.sin(s.roll * DEG) * P.turnRate * dt * (0.45 + 0.55 * clamp(lift, 0, 1));

  // ---- speed: thrust vs drag vs gravity along the path
  const climbComp = Math.sin(s.pitch * DEG) * 0.55;
  const thrust = s.throttle * 1.0 * (s.fuel > 0 ? 1 : 0.15);
  const drag = P.drag * s.speed * (0.55 + Math.abs(s.roll) / 46 * 0.5);
  let acc = thrust * 88 - drag * 4.2 - climbComp * 46 - (s.onGround ? 30 : 0);
  s.speed = clamp(s.speed + acc * dt, 12, P.maxSpeed);

  // ---- vertical motion
  const liftFactor = clamp((s.speed - 46) / 120, 0, 1.25);
  const climb = Math.sin(s.pitch * DEG) * s.speed * 0.62 * liftFactor;
  const sinkFromBank = (1 - Math.cos(s.roll * DEG)) * 26;
  let vy = climb - (s.stalled ? 26 : 0) - sinkFromBank * 0.35 - (1 - liftFactor) * 5;
  if (s.onGround) vy = Math.min(vy, 0.4);
  s.sink = -vy;

  s.x += Math.sin(s.heading * DEG) * s.speed * dt;
  s.z += Math.cos(s.heading * DEG) * s.speed * dt;
  s.alt += vy * dt;

  // ---- ground interaction
  const g = heightAt(s.x, s.z);
  const ground = Math.max(g, 0);
  const strip = onRunway(s.x, s.z, 6);
  const surface = Math.max(ground, strip ? RUNWAY.elev : -999);
  if (s.alt <= surface + 0.6) {
    s.alt = surface + 0.6;
    const sink = Math.max(0, -vy);
    const aligned = Math.abs(((s.heading - RUNWAY.heading * (180 / Math.PI)) % 360 + 540) % 360 - 180) < 40;
    if (!s.onGround) {
      s.touchSink = sink;
      if (strip && aligned && sink < PHYSICS.sinkLandLimit) {
        s.touchdown = { ok: true, sink, strip: true };
        s.onGround = true;
        s.landFlash = 1;
        s.fuel = PHYSICS.refuel;
      } else if (sink > PHYSICS.hullHardLimit || (strip && !aligned && sink > 4.5)) {
        s.hull = Math.max(0, s.hull - 100);
        s.crashFlash = 1;
        s.touchdown = { ok: false, sink, strip };
      } else {
        s.hull = clamp(s.hull - sink * 7.5, 0, 100);
        s.crashFlash = sink > 5.5 ? 1 : 0.35;
        s.touchdown = { ok: false, sink, strip, soft: true };
        s.onGround = strip;
      }
    }
  } else if (s.alt > surface + 2.5) {
    s.onGround = false;
  }

  // ---- world bounds turn us back toward the coast
  const edge = 4800;
  if (Math.abs(s.x) > edge || Math.abs(s.z) > edge) {
    const toCentre = Math.atan2(-s.x, -s.z) / DEG;
    let d = ((toCentre - s.heading + 540) % 360) - 180;
    s.heading += clamp(d, -60 * dt, 60 * dt);
  }

  s.time += dt;
  s.crashFlash = Math.max(0, s.crashFlash - dt * 1.4);
  s.landFlash = Math.max(0, s.landFlash - dt * 1.1);
  return s;
}

// Runway approach geometry used by the landing mission and the cockpit shot.
export function runwayApproach(distance = 1600, offset = 0) {
  const l = runwayLocal(RUNWAY.x, RUNWAY.z);
  // start on the extended centreline, past the threshold, pointing at the far end of the strip
  const backX = RUNWAY.x - RUNWAY.dirX * (RUNWAY.length / 2 + distance) + RUNWAY.dirZ * offset;
  const backZ = RUNWAY.z - RUNWAY.dirZ * (RUNWAY.length / 2 + distance) - RUNWAY.dirX * offset;
  const glide = Math.max(14, distance * 0.068);
  return {
    x: backX,
    z: backZ,
    alt: RUNWAY.elev + glide,
    heading: (Math.atan2(RUNWAY.x - backX, RUNWAY.z - backZ) * 180) / Math.PI,
    along: l.along,
    distance,
  };
}

export function groundClearance(s) {
  return s.alt - Math.max(heightAt(s.x, s.z), 0);
}
