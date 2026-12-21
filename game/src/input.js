// input.js — keyboard and mouse steering. Keys map to intents, the loop reads the intents;
// pointer position only pulls the bank gently toward the cursor.

import { KEY_ACTION, clamp } from './config.js';

export function makeInput(canvas) {
  const held = new Set();
  const presses = [];
  const mouse = { x: 0.5, y: 0.5, inside: false };
  let audioKick = null;

  const codeToAction = (code) => KEY_ACTION[code] || null;

  function onKey(e, down) {
    const action = codeToAction(e.code);
    if (!action) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.code)) e.preventDefault();
    if (down) {
      if (!held.has(e.code)) presses.push(action);
      held.add(e.code);
      if (audioKick) audioKick();
    } else {
      held.delete(e.code);
    }
  }

  const onDown = (e) => onKey(e, true);
  const onUp = (e) => onKey(e, false);
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', () => held.clear());

  const onMove = (e) => {
    const r = canvas.getBoundingClientRect();
    const nx = (e.clientX - r.left) / Math.max(1, r.width);
    const ny = (e.clientY - r.top) / Math.max(1, r.height);
    mouse.x = clamp(nx, 0, 1);
    mouse.y = clamp(ny, 0, 1);
    mouse.inside = true;
  };
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mouseleave', () => (mouse.inside = false));
  canvas.addEventListener('mousedown', () => {
    if (audioKick) audioKick();
  });

  function state() {
    const s = {
      bankLeft: held.has('ArrowLeft') || held.has('KeyA'),
      bankRight: held.has('ArrowRight') || held.has('KeyD'),
      climb: held.has('ArrowUp'),
      descend: held.has('ArrowDown'),
      throttleUp: held.has('KeyW'),
      throttleDown: held.has('KeyS'),
      mouseSteer: 0,
    };
    if (mouse.inside) {
      const dx = mouse.x - 0.5;
      s.mouseSteer = clamp(dx * 2.4, -1, 1) * (Math.abs(dx) > 0.12 ? 1 : 0);
    }
    return s;
  }

  function takePresses() {
    const out = presses.slice();
    presses.length = 0;
    return out;
  }

  return {
    state,
    takePresses,
    mouse,
    onFirstInteraction(fn) {
      audioKick = fn;
    },
    dispose() {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    },
  };
}
