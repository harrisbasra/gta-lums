// The whole story script, normalised: every spoken line gets a stable id `<scene>.<nn>` (its
// position in the scene), which names its voice file public/audio/voice/<id>.ogg.
// Re-ordering lines inside a scene changes ids: run `python3 scripts/voice/generate.py` afterwards
// (it re-renders only lines whose text or voice changed, see manifest.json).
import { SPEAKERS, LOOKS } from './cast.js';
import * as harris from './harris.js';
import * as zuri from './zuri.js';
import * as player from './player.js';
import * as finale from './finale.js';

const parts = [harris, zuri, player, finale];

export const MISSIONS = parts.flatMap((p) => p.MISSIONS);
export const SCENES = Object.assign({}, ...parts.map((p) => p.SCENES));
export { SPEAKERS, LOOKS };

/** Arc colours and the order missions appear in the menu. */
export const ARCS = {
  harris: { name: 'Harris', color: SPEAKERS.harris.color, letter: 'H' },
  zuri: { name: 'Zuri', color: SPEAKERS.zuri.color, letter: 'Z' },
  player: { name: '{player}', color: SPEAKERS.player.color, letter: 'Y' },
};
export const STORY_TITLE = 'Paper Trail';

// [who, text, opts] -> { id, who, text, say, ...opts }; caption objects stay as they are
for (const [sid, sc] of Object.entries(SCENES)) {
  sc.id = sid;
  let n = 0;
  sc.lines = sc.lines.map((l) => {
    const line = Array.isArray(l) ? { who: l[0], text: l[1], ...(l[2] || {}) } : { ...l };
    if (line.who) {
      n++;
      line.id = `${sid}.${String(n).padStart(2, '0')}`;
      if (!SPEAKERS[line.who]) throw new Error(`story: unknown speaker ${line.who} in ${line.id}`);
      // the caller on a phone call sounds like a phone; the character you play does not
      if (sc.phone && line.who === sc.caller) line.phone = true;
    }
    return line;
  });
}

/** Every voiced line, for scripts/voice/generate.py (via scripts/voice/export-lines.mjs). */
export function voiceLines() {
  const out = [];
  for (const sc of Object.values(SCENES)) {
    for (const l of sc.lines) {
      if (!l.id) continue;
      const sp = SPEAKERS[l.who];
      out.push({ id: l.id, who: l.who, text: l.text, say: (l.say || l.text).replace(/\{player\}[.,!?]?\s*/g, ''), voice: sp.voice, speed: sp.speed, phone: !!l.phone });
    }
  }
  return out;
}
