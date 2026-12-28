# Minigames

Four games you can play on campus. Walk into the glowing marker and press <kbd>F</kbd>, or start one from a mission. Each game builds its props and people the first time you play it and removes them when you finish, so a game you are not playing costs nothing.

| Game | Where | Modes |
|---|---|---|
| Cricket | The cricket ground, beside the strip at the striker's (south) end | Nets (face 2 overs), Bowling (bowl an over), Quick match (2 overs a side) |
| Penalty shootout | The football field, at the penalty spot of the east goal | 5 kicks each, then sudden death |
| Basketball | The court by the Sports Complex, at the free-throw line | Free throws (10 shots), 3-point contest (5 racks, 70 s) |
| Carrom | A hostel room table (the interiors' `hostel-room` spot) or, without it, the picnic table nearest the boys' hostels | You (white) against a hostel-mate (black) |

The map shows each one as a lettered ring: **C** cricket, **F** football, **B** basketball, **K** carrom.

## Controls

**Cricket, batting**: <kbd>A</kbd>/<kbd>D</kbd> or the mouse aims the shot (the arrow on the grass), <kbd>W</kbd> front foot, <kbd>S</kbd> back foot (neither: the batsman picks), hold <kbd>Shift</kbd> to loft it, <kbd>Space</kbd> or click to play the shot, <kbd>E</kbd> to defend, <kbd>R</kbd> to push for another run, <kbd>V</kbd> switches between the broadcast camera and the one behind the batsman. Not pressing anything leaves the ball.

**Cricket, bowling**: <kbd>Q</kbd>/<kbd>E</kbd> choose the delivery (outswinger, inswinger, seamer, off-cutter, bouncer, yorker, off-spin, leg-spin, slower ball), <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or the mouse move the target on the pitch, <kbd>Space</kbd> to run in, then <kbd>Space</kbd> again with the needle in the green. Gold is a perfect release: full pace and the most movement; outside the green the ball sprays; right at the end of the meter is a no-ball.

**Penalties**: aim with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or the mouse, <kbd>Q</kbd>/<kbd>E</kbd> curve, hold <kbd>Space</kbd> for power and release. Overhit shots fly high. In goal: hold <kbd>A</kbd> or <kbd>D</kbd> (and <kbd>W</kbd> for high) and press <kbd>Space</kbd> as he strikes it. Dive early and he may pick the other corner.

**Basketball**: <kbd>A</kbd>/<kbd>D</kbd> or the mouse aims, hold <kbd>Space</kbd> or the mouse and release with the needle in the green (gold is the sweet spot).

**Carrom**: <kbd>A</kbd>/<kbd>D</kbd> slide the striker along your baseline, aim with the mouse (or <kbd>←</kbd>/<kbd>→</kbd>), hold <kbd>Space</kbd> or the mouse to charge, release to strike.

<kbd>Esc</kbd> pauses any game (Resume or Quit to campus; quitting pays nothing).

## Cricket rules and physics

- **Ball flight** (`src/minigames/ballphys.js`, `cricket-phys.js`): gravity, quadratic drag (Cd 0.45, 72 mm, 160 g), Magnus lift from spin, and seam swing as a side force that peaks around 30 m/s and fades above ~36 m/s (Mehta 2000). Deliveries are solved by shooting through this model so they pitch where the bowler aimed.
- **Bounce**: vertical restitution 0.6 on the clay strip, friction at the contact point with the spin, limited to the impulse that would make the ball roll, so spinners grip and turn and pace bowlers skid on. Seamers get a random jag off the seam.
- **Batting**: pressing starts a 0.16 s downswing. The timing error is the difference between when the bat arrives and when the ball reaches the hitting point (in front of the pad on the front foot, deeper on the back foot). Windows for a middled / good / ok / edged shot are about 28 / 55 / 90 / 130 ms, widened by the right footwork and defending, narrowed by the wrong foot, lofting and late movement off the pitch. Exit speed comes from a bat-ball collision (effective bat mass ~0.6 kg at the middle, restitution ~0.5, both falling off the middle). Early shots go squarer to the leg side, late ones to the off side.
- **Out**: bowled (including inside edges dragged on), caught (fielders and the keeper catch with a chance that drops with ball speed and how far they had to go), caught behind off outside edges, LBW (hitting the pad in line, not pitching outside leg, the projected path hitting the stumps, the umpire gives most of them), run out (the throw beats a batsman to his crease).
- **Runs**: the batsmen run when the ball is far enough from the nearest fielder to make the crease before the throw; four if the ball crosses the rope (3 m inside the edge of the real ground) after bouncing, six on the full. Nets have no fielders: runs are judged from where the shot would have stopped, and a mistimed lofted shot landing in front of the deep fielders counts as caught.
- **Field**: keeper, slip, point, cover, mid-off, mid-on, midwicket, square leg, fine leg and long-on, brought up for the spinner.
- **Replays** of wickets and sixes, from square leg or high behind the batsman, at about half speed (<kbd>Space</kbd> skips).

## Rewards and records

Cash: nets Rs 15 a run; bowling Rs 400 a wicket plus a bonus for economy; a match win Rs 2,000 plus Rs 10 a run; a shootout win Rs 1,000 plus Rs 100 a goal; basketball Rs 50 a free throw or Rs 40 a contest point; a carrom win Rs 500.

`game.stats` gains `cricketRuns`, `fours`, `sixes`, `wickets`, `penaltiesScored`, `penaltiesSaved`, `basketsMade`, `threePointers`, `carromWins`, `minigamesPlayed` and `minigamesWon`. Best scores (best nets score, matches won, best bowling figures, best shootout, free throws and contest scores, carrom wins) are kept in localStorage under `gta-lums-minigames-v1`.

## For missions and menus

```js
const r = await game.minigames.start('cricket', { mode: 'match', overs: 2, target: 25 });
// r: { id, mode, runs, wickets, balls, fours, sixes, target, won, prize, summary, physics }
```

- `game.minigames.list`: `[{ id, name, place: {x, z}, modes }]` for a menu.
- `start(id, opts)`: `cricket` takes `mode` (`nets` | `bowling` | `match`), `overs`, `target`, `wickets`, `noReplay`; `basketball` takes `mode` (`free` | `three`); `penalties` and `carrom` take none. Without a mode a menu asks. Resolves with the result (`{ quit: true }` if the player quit). Cash, stats and records are applied before it resolves.
- `active`: the running game or `null`. `quit()`: leave it.
- While a game runs `game.state` is `'minigame'`: the player's controls are off, `game.cinematic` drives the camera and the HUD is hidden behind the game's own scoreboard.

## Files

`src/game/minigames.js` (the system: markers, prompts, start/quit, rewards, pause), `src/minigames/common.js` (overlay, synthesised sports sounds, spoken commentary, camera rig, replay recorder), `actors.js` (people placed and moved in a local frame), `models.js` (bat, ball, stumps, creases, rope, sight screens, goal, hoop, balls), `ballphys.js`, `cricket-phys.js`, `cricket.js`, `penalties.js`, `basketball.js`, `carrom.js`.
