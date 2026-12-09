# Cheat codes

Type a code while playing (any case, no Enter needed), or press **F1** to open the cheat console,
type a code or its console alias and press Enter (Esc closes it). A "Cheat activated" message
confirms it. Codes marked *toggle* switch off when you type them again.

The first two letters of a typed code reach the game as normal keys (so typing `HILUX` honks once);
from the third letter on, keys that spell a code are kept from the game, so `GOLFCART` will not throw
you out of your car on the F.

Using cheats is counted (`stats.cheats`, saved with your other stats).

| Code | Console alias | What it does |
|---|---|---|
| **Vehicles** (dropped in front of you) | | |
| `OLDMEHRAN` | `MEHRAN` | Zuzuki Mehrban |
| `ALTOGETHER` | `ALTO` | Zuzuki Aalto |
| `UNCLESCAR` | `COROLLA` | Toyoka Karolla |
| `CIVICLOVE` | `CIVIC` | Hondu Civvic |
| `ROCKET` | `TYPER` | The fastest car: Hondu Civvic Type-Arr (235 kW, 275 km/h) |
| `HILUX` | `PICKUP` | Toyoka Highlux Rewo |
| `LANDLORD` | `FORTUNER` | Toyoka Fortunate |
| `RICKSHAW` | `CHINGCHI` | Chingchi rickshaw |
| `CD70` | `SEVENTY` | Hondu SD 70 |
| `BIKERBOY` | `YBR` | Yamahaa YBX 125 |
| `GOLFCART` | `CART` | Campus kart |
| `CHOPPER` | `HELI` | Belle 206 JetRunner helicopter, on the nearest clear patch ahead (it needs ~8 m all round) |
| **Weapons and health** | | |
| `ARMSRACE` | `TOOLUP` | Every weapon, full ammo |
| `BAZOOKA` | `RPG` | Rocket launcher and a full bag of rockets |
| `CHAIBREAK` | `HEAL` | Full health and armour |
| **Wanted level and money** | | |
| `DEANSAYSOK` | `CLEAR` | Clear your wanted level |
| `BUNKCLASS` | `WANTED` | Wanted level +2 stars |
| `EXPELLED` | `MAXWANTED` | Five stars |
| `NEEDBASED` | `FEESPAID` | Rs 250,000 |
| **Toggles** | | |
| `KANGAROO` | `SUPERJUMP` | Super jump (~4 m) |
| `LATEFORCLASS` | `FASTRUN` | Run about 1.8 times faster |
| `BULLETPROOF` | `GODMODE` | Invincible |
| `EXAMWEEK` | `SLOWMO` | Slow motion (half speed) |
| `SKYRIDE` | `FLYINGCARS` | Your car lifts off at speed (~90 km/h) and steers in the air with WASD |
| `DHAMAKA` | `BOOMFISTS` | Explosive punches (fists only; you are not hurt) |
| **The world** | | |
| `ALLNIGHTER` | `TIMEWARP` | Clock forward 6 hours |
| `LAHORISUN` | `SUNNY` | Clear midday sun |
| `DHARNA` | `RIOT` | Everyone nearby starts a fight |
| `GUARDDUTY` | `SECURITY` | A campus security pickup comes after you (and you get a star) |
| **Teleports** (you, or you and your vehicle) | | |
| `GATEPASS` | `MAINGATE` | Main gate |
| `KHOKA` | `TEAPLEASE` | Khoka |
| `BOOKWORM` | `LIBRARY` | Library |
| `SYEDBABAR` | `SSE` | SSE (Syed Babar Ali School of Science and Engineering) |

The list lives in `src/game/cheats.js` (`table()`); add a code there and here.

## Flying the helicopter

There is one on the helipad on the cricket ground (or type `CHOPPER`). <kbd>F</kbd> gets in and
starts the engine (the rotor takes ~4 s to come up to speed).

| Input | Does |
|---|---|
| <kbd>W</kbd> / <kbd>S</kbd> | Collective: climb / descend. Let go and it holds the height. |
| <kbd>A</kbd> / <kbd>D</kbd> | Pedals: turn left / right on the spot (in fast flight the bank turns you). |
| Mouse, arrow keys or <kbd>I</kbd> <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd> | Cyclic: nose down to fly forward, bank to turn. Let go and it levels and slows to a hover. |
| Right mouse button (held) | Look around with the mouse instead. |
| Gamepad | Left stick cyclic, triggers collective, bumpers pedals. |

The campus airspace ends at the boundary wall and at about 150 m up. If the engine is shot out the
rotor keeps turning in the airflow (autorotation): keep some forward speed, and hold <kbd>W</kbd>
just before the ground to cushion the landing. At five stars Campus Security sends its own
helicopter, with a searchlight after dark and a door gunner.
