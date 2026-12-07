// Reads whatever the weapons system exposes (defs + inventory + current) into one plain list,
// and draws simple, original weapon silhouettes as SVG for the HUD and the weapon wheel.

export const CATEGORIES = ['melee', 'pistols', 'smgs', 'rifles', 'shotguns', 'snipers', 'heavy', 'throwables'];
export const CATEGORY_NAMES = { melee: 'Melee', pistols: 'Pistols', smgs: 'SMGs', rifles: 'Rifles', shotguns: 'Shotguns', snipers: 'Snipers', heavy: 'Heavy', throwables: 'Throwables' };

const ALIAS = {
  melee: 'melee', fist: 'melee', fists: 'melee', unarmed: 'melee',
  pistol: 'pistols', pistols: 'pistols', handgun: 'pistols', revolver: 'pistols',
  smg: 'smgs', smgs: 'smgs',
  rifle: 'rifles', rifles: 'rifles', assault: 'rifles', ar: 'rifles',
  shotgun: 'shotguns', shotguns: 'shotguns',
  sniper: 'snipers', snipers: 'snipers',
  heavy: 'heavy', launcher: 'heavy', rpg: 'heavy',
  throwable: 'throwables', throwables: 'throwables', thrown: 'throwables', grenade: 'throwables', explosive: 'throwables',
};
export const normCategory = (c) => ALIAS[String(c || 'melee').toLowerCase()] || 'melee';

const values = (c) => (!c ? [] : Array.isArray(c) ? c : c instanceof Map ? [...c.values()] : Object.values(c));

/** Owned weapons as [{id, name, category, clip, ammo, melee}] (empty list without a weapons system). */
export function ownedWeapons(game) {
  const w = game.weapons;
  if (!w) return [];
  const defs = values(w.defs);
  const inv = w.inventory;
  const entry = (id) => {
    if (inv == null) return true;
    if (inv instanceof Map) return inv.get(id);
    if (inv instanceof Set) return inv.has(id) || undefined;
    if (Array.isArray(inv)) return inv.find((e) => (e?.id ?? e) === id);
    return inv[id];
  };
  const out = [];
  for (const d of defs) {
    if (!d || d.id == null) continue;
    const e = entry(d.id);
    if (e === undefined || e === false || e === null) continue;
    const o = typeof e === 'object' ? e : {};
    out.push({
      id: d.id,
      name: d.name || d.id,
      category: normCategory(d.category),
      clip: o.clip ?? o.mag ?? o.inClip ?? (typeof e === 'number' ? undefined : d.clipNow),
      ammo: o.ammo ?? o.reserve ?? o.count ?? (typeof e === 'number' ? e : undefined),
      melee: normCategory(d.category) === 'melee',
      def: d,
    });
  }
  return out;
}

/** Id of the weapon in hand (current may be an id, a def, or an inventory entry). */
export function currentId(game) {
  const c = game.weapons?.current;
  if (c == null) return null;
  return typeof c === 'object' ? c.id ?? c.def?.id ?? null : c;
}

/** "12 / 84", "3", or "" for melee. */
export function ammoText(w) {
  if (!w || w.melee) return '';
  if (w.clip != null && w.ammo != null) return `${w.clip} / ${w.ammo}`;
  if (w.ammo != null) return String(w.ammo);
  if (w.clip != null) return String(w.clip);
  return '';
}

// Original silhouettes, drawn in a 96 x 40 box. Not traced from any real product or game.
const SHAPES = {
  melee: 'M10 30 L70 10 L78 14 L18 34 Z M70 10 L84 6 L88 12 L78 14 Z', // bat
  fist: 'M30 12 h30 a6 6 0 0 1 6 6 v10 a8 8 0 0 1 -8 8 h-24 a8 8 0 0 1 -8 -8 v-10 a6 6 0 0 1 4 -6 Z',
  pistols: 'M20 12 h52 v8 h-34 l-6 16 h-12 l5 -16 h-5 Z',
  smgs: 'M10 12 h62 v4 h10 v4 h-10 v4 h-30 l-4 12 h-8 l3 -12 h-4 l-3 10 h-8 l3 -10 h-11 Z',
  rifles: 'M4 16 h18 l4 -4 h50 v3 h14 v3 h-14 v4 h-30 l-3 12 h-8 l2 -12 h-8 l-2 6 h-10 l2 -6 h-15 Z',
  shotguns: 'M4 18 h24 l4 -4 h60 v5 h-60 v3 h26 v3 h-30 l-4 10 h-8 l3 -10 h-15 Z',
  snipers: 'M2 18 h22 l6 -4 h62 v3 h-62 v3 h20 v3 h-26 l-3 10 h-8 l2 -10 h-13 Z M36 8 h20 v5 h-20 Z',
  heavy: 'M8 14 h70 l10 -4 v16 l-10 -4 h-70 Z M30 22 h8 v12 h-8 Z M50 22 h6 v8 h-6 Z',
  throwables: 'M48 12 a12 12 0 1 1 -0.1 0 Z M44 6 h8 v6 h-8 Z M52 6 l10 -3 v4 l-10 2 Z',
};

/** SVG markup for a weapon icon (by category; fists for unarmed). */
export function weaponIcon(cat, id = '', fill = '#fff') {
  const key = cat === 'melee' && /fist|unarmed|punch/.test(String(id)) ? 'fist' : cat;
  const d = SHAPES[key] || SHAPES.fist;
  return `<svg viewBox="0 0 96 40" class="icon"><path d="${d}" fill="${fill}" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}
/** Just the path, for embedding in a bigger SVG. */
export function weaponPath(cat, id = '') {
  const key = cat === 'melee' && /fist|unarmed|punch/.test(String(id)) ? 'fist' : cat;
  return SHAPES[key] || SHAPES.fist;
}
