// Small shared helpers for combat, peds and effects: scratch vectors (so hot loops allocate
// nothing), random helpers, owner classification and the quality setting.
import * as THREE from 'three';

export const V = () => new THREE.Vector3();
export const rand = (a, b) => a + Math.random() * (b - a);
export const randi = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const clamp = THREE.MathUtils.clamp;
export const lerp = THREE.MathUtils.lerp;
export const UP = new THREE.Vector3(0, 1, 0);

/** Gaussian-ish random in [-1, 1] (sum of three uniforms), used for weapon spread cones. */
export const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

/** 'low' | 'medium' | 'high' | 'ultra', set by the settings menu as window.__lumsQuality. */
export function quality(game) {
  return (typeof window !== 'undefined' && window.__lumsQuality) || game?.settings?.quality || 'medium';
}

/** Position of any game object (Player, Ped, Vehicle, Pickup, Object3D, Rapier body). */
export function posOf(o, out = new THREE.Vector3()) {
  if (!o) return null;
  if (o.isVector3) return out.copy(o);
  if (typeof o.x === 'number' && typeof o.z === 'number') return out.set(o.x, o.y || 0, o.z);
  if (o.pos?.isVector3) return out.copy(o.pos);
  if (o.isObject3D) return o.getWorldPosition(out);
  if (o.body?.translation) {
    const t = o.body.translation();
    return out.set(t.x, t.y, t.z);
  }
  if (o.obj?.isObject3D) return out.copy(o.obj.position);
  if (o.mesh?.isObject3D) return out.copy(o.mesh.position);
  if (o.group?.isObject3D) return out.copy(o.group.position);
  if (o.position?.isVector3) return out.copy(o.position);
  if (o.translation) {
    const t = o.translation();
    return out.set(t.x, t.y, t.z);
  }
  return null;
}

/** What kind of thing a collider owner is: 'player' | 'ped' | 'ragdoll' | 'vehicle' | 'prop' | null. */
export function ownerKind(o) {
  if (!o) return null;
  if (o.def && o.char && o.kcc) return 'player';
  if (o.isPed) return 'ped';
  if (o.isRagdoll) return 'ragdoll';
  const k = o.kind || o.type || o.def?.kind;
  if (k && /car|bike|vehicle|pickup|truck|bus|van|rickshaw|cart|scooter/i.test(k)) return 'vehicle';
  if (o.isVehicle || o.chassis || o.wheels) return 'vehicle';
  return 'prop';
}

/** Linear velocity of an owner's rigid body, if it has a dynamic one. */
export function bodyVel(o, out = new THREE.Vector3()) {
  const b = o?.body || o?.chassis;
  if (b?.linvel) {
    const v = b.linvel();
    return out.set(v.x, v.y, v.z);
  }
  if (o?.vel?.isVector3) return out.copy(o.vel);
  return out.set(0, 0, 0);
}

/** Forward unit vector for a heading (0 = north = -z). */
export const fwdOf = (h, out = new THREE.Vector3()) => out.set(-Math.sin(h), 0, -Math.cos(h));
/** Heading that faces along (dx, dz). */
export const headingOf = (dx, dz) => Math.atan2(-dx, -dz);
/** Signed shortest angle from a to b. */
export const angDiff = (a, b) => ((((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;

/** Play a sound if the audio system is present. */
export function sfx(game, name, pos, volume = 1, pitch = 1) {
  game.audio?.play?.(name, { pos, volume, pitch });
}

/** Canvas helper for procedural textures. */
export function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}
