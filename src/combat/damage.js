// One door for all damage: bullets, blasts, fire, melee and vehicles call applyDamage(), which
// routes to owner.damage(amount, info) (peds, vehicles, ragdolls, props) or, for the Player
// (which only has hurt(n)), to hurt() plus hit reactions. Credit for kills goes to info.attacker.
import { ownerKind } from './util.js';

/**
 * info = { point, dir, impulse, attacker, weapon, kind: 'bullet'|'melee'|'explosion'|'fire'|'vehicle'|'fall' }
 * Returns true if something took the damage.
 */
export function applyDamage(game, owner, amount, info = {}) {
  if (!owner || !(amount > 0)) return false;
  const k = ownerKind(owner);
  if (k === 'player') {
    if (owner.dead || owner.health <= 0) return false;
    let n = amount;
    // the HUD has no hit-location UI; head hits on the player hurt more but are not one-shot kills
    if (info.point && info.kind === 'bullet' && info.point.y - owner.pos.y > 1.5) n *= 1.6;
    owner.hurt(n);
    owner.lastAttacker = info.attacker || null;
    if (owner === game.player) {
      game.cam && (game.cam.shake = Math.max(game.cam.shake, Math.min(0.25, n / 120)));
      if (info.kind === 'bullet' || info.kind === 'melee') game.effects?.blood?.(info.point || owner.pos, info.dir);
    }
    // a hard blast or a car at speed knocks the player over (ragdoll), like GTA
    if (owner === game.player && (info.kind === 'explosion' || info.kind === 'vehicle') && (info.impulse?.length?.() || 0) > 4 && !owner.vehicle) game.wanted?.knockDown?.(owner, info);
    return true;
  }
  if (typeof owner.damage === 'function') {
    owner.damage(amount, info);
    return true;
  }
  return false;
}
