// Keyboard, mouse (pointer lock) and gamepad, folded into one set of actions.
// Bindings live here so a contributor can remap everything in one place.

export const BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
  walk: ['AltLeft', 'ControlLeft'],
  enter: ['KeyF'],
  wheel: ['Tab'],
  switcher: ['KeyQ'],
  map: ['KeyM'],
  pause: ['Escape', 'KeyP'],
  reload: ['KeyR'],
  horn: ['KeyH'],
  handbrake: ['Space'],
  camera: ['KeyV'],
  phone: ['ArrowUp'],
  time: ['KeyT'],
  debug: ['Backquote'],
};

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.mouse = { dx: 0, dy: 0, left: false, right: false, wheel: 0, leftPressed: false };
    this.locked = false;
    this.pad = null;
    addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'AltLeft') e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
    });
    addEventListener('blur', () => this.down.clear());
    dom.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouse.dx += e.movementX;
      this.mouse.dy += e.movementY;
    });
    dom.addEventListener('mousedown', (e) => {
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) this.mouse.right = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === dom; });
  }
  lock() { if (!this.locked) this.dom.requestPointerLock?.(); }
  unlock() { if (this.locked) document.exitPointerLock?.(); }
  is(action) { return BINDINGS[action].some((k) => this.down.has(k)) || this.padIs(action); }
  hit(action) { return BINDINGS[action].some((k) => this.pressed.has(k)) || this.padHit(action); }
  up(action) { return BINDINGS[action].some((k) => this.released.has(k)); }

  /** Movement vector from keys or left stick: x right, y forward, each -1..1. */
  move() {
    let x = (this.is('right') ? 1 : 0) - (this.is('left') ? 1 : 0);
    let y = (this.is('forward') ? 1 : 0) - (this.is('back') ? 1 : 0);
    if (this.pad) {
      const [ax, ay] = [this.pad.axes[0], this.pad.axes[1]];
      if (Math.hypot(ax, ay) > 0.15) { x = ax; y = -ay; }
    }
    return { x, y };
  }
  /** Look delta in pixels-equivalent. */
  look() {
    let { dx, dy } = this.mouse;
    if (this.pad) {
      const [rx, ry] = [this.pad.axes[2], this.pad.axes[3]];
      if (Math.abs(rx) > 0.12) dx += rx * 14;
      if (Math.abs(ry) > 0.12) dy += ry * 10;
    }
    return { dx, dy };
  }
  // gamepad: A jump, B enter, X reload, Y switch, LB wheel, RT fire, LT aim, Start pause, Back map
  padIs(a) {
    const p = this.pad;
    if (!p) return false;
    const b = (i) => p.buttons[i] && p.buttons[i].pressed;
    return { jump: b(0), handbrake: b(0), enter: b(3), reload: b(2), wheel: b(4), switcher: b(5) && b(4), sprint: b(10) || b(1), pause: b(9), map: b(8), horn: b(11) }[a] || false;
  }
  padHit(a) {
    return this.padIs(a) && !(this.prevPad && this.prevPad[a]);
  }
  fire() { return this.mouse.left || (this.pad && this.pad.buttons[7]?.value > 0.5); }
  aim() { return this.mouse.right || (this.pad && this.pad.buttons[6]?.value > 0.5); }
  /** Call at the end of each frame. */
  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mouse.dx = this.mouse.dy = 0;
    this.mouse.wheel = 0;
    this.mouse.leftPressed = false;
    if (this.pad) {
      this.prevPad = {};
      for (const a of Object.keys(BINDINGS)) this.prevPad[a] = this.padIs(a);
    }
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.pad = [...pads].find((p) => p && p.connected) || null;
  }
}
