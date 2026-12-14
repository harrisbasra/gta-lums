# Cloud saves (Firebase)

GTA LUMS saves to `localStorage` in the browser (three slots plus an autosave). Players **must sign in with Google** before Story Mode: the sign-in screen comes right after the loading screen. Their saves are then also stored in Firestore, so they follow them to any computer, and signing in unlocks the third playable character, named after the player (the first word of their Google name).

**Project:** "GTA LUMS", project id `smd-assignment-four-2b38b` (an older project of the owner's, cleaned and renamed). Its web config is in `src/core/firebase-config.js` and `.firebaserc` points the Firebase CLI at it.

**Status:**

| Piece | State |
|---|---|
| Web config in `src/core/firebase-config.js` | done |
| Google sign-in | **required by the game; enable it in the console** (one click, step 2 below). Until then the sign-in screen answers "Google sign-in is not switched on for GTA LUMS yet". |
| Email / password sign-in | enabled in the console, but no longer offered in the game (Google only). It can be switched off. |
| Authorized domains | `localhost`, `harrisbasra.github.io, harrisbasra.com, www.harrisbasra.com` |
| Firestore (default) database | created, empty |
| `firestore.rules` | deployed once; **changed since** (the profile gained `charName`): redeploy (step 3). Until then the profile write is refused, which the game ignores (saves still sync). |

Set the config to `null` to switch cloud saves off: there is then no sign-in screen, the Profile menu shows "Sign in" greyed out, everything works locally, and nothing from the `firebase` package is downloaded (it is loaded with a dynamic `import()`).

**`?offline`** in the address (for example `http://localhost:5173/?offline`) skips the sign-in screen: for development and for the automated screenshot scripts. The game then saves locally, the third character stays locked, and you can still sign in from *Profile* in the main menu or the pause menu's GAME tab.

## How it works

- `src/game/save.js` captures and restores saves and keeps them in `localStorage` under `gta-lums-saves-v1`.
- `src/core/cloud.js` signs in with Google (a popup, or a full-page redirect where popups are blocked, which is also what a gamepad press gets since it is not a user gesture to the browser), and reads and writes Firestore.
- `src/ui/startup.js` shows the sign-in screen after the loading screen unless Firebase already has a signed-in user (sessions persist), and moves on to the main menu once someone is signed in. Signing out (main menu *Profile*, or the pause menu's GAME tab, which reloads the page) returns to it.
- `src/game/save.js` (`identity()`, `setPlayerIdentity()`) unlocks the third character (`CAST` entry with id `player`) on sign-in: `locked = false` and `name` = the stored `charName`, or the first word of the Google display name, which is then stored. Signing out locks it again and puts back the default name. A save made as that character loads as the first character while locked.
- On sign-in the local and cloud saves are merged: for each slot the newest copy wins and the other is kept as `<slot>-backup` (shown under "Autosave and backups"). Both sides end up the same.
- Writes are debounced (2.5 s) and batched, so an autosave right after a manual save costs one round trip.

Firestore layout:

```
players/{uid}                 { name, charName, updatedAt }
players/{uid}/slots/{slotId}  { v, savedAt, summary, data, updatedAt }
```

`name` is the Google display name, `charName` the third character's name (at most 24 characters). The profile is written on its own, best effort, never in the same batch as the slots, so a refused profile write cannot block saves.

`slotId` is `slot1`, `slot2`, `slot3` or `auto`, optionally followed by `-backup`. `data` is the save as a JSON string (at most 200 kB, a real save is about 2 kB), `summary` is the small map the slot cards show (character, place, cash, play time, missions and `thumb`, a 256×144 JPEG data URL of the view when it was saved, about 6-10 kB), `savedAt` is the client time in ms and `updatedAt` a server timestamp.

`firestore.rules` lets a signed-in user read and write only their own `players/{uid}` document and its `slots`, checks the field names and types (`charName` optional, a string of at most 24 characters), the slot id and the size of `data`, and denies every other path.

## Setting it up

1. **Config.** Already in `src/core/firebase-config.js` (from *Project settings → General → Your apps → Web app*). The web config is not a secret; the rules protect the data.
2. **Enable Google sign-in.** <https://console.firebase.google.com/project/smd-assignment-four-2b38b/authentication/providers> → *Add new provider* → **Google** → *Enable*, pick the project support email, *Save*. Nothing in the code changes: the "Sign in with Google" button starts working (until then it answers `auth/operation-not-allowed`, which the sign-in screen shows as "Google sign-in is not switched on for GTA LUMS yet").
3. **Deploy the rules** from the repo root (`firebase.json` points only at `firestore.rules`, `.firebaserc` at the project):
   ```sh
   npm install -g firebase-tools   # or use npx firebase-tools
   firebase login
   firebase deploy --only firestore:rules
   ```
   Re-run the deploy whenever `firestore.rules` changes. Check it in the console under *Firestore Database → Rules*.
4. **Authorized domains** (*Authentication → Settings → Authorized domains*): `localhost` and `harrisbasra.github.io` are there. Add any other host the game is served from, or sign-in fails with `auth/unauthorized-domain`.
5. **Email/password** is still enabled in the console but the game no longer offers it; disable it under *Authentication → Sign-in method* if you like.
6. Run `npm run dev`, open the game and sign in on the sign-in screen. The profile card (top right of the main menu, and in the pause menu's GAME tab) shows your Google photo, name and "Saves synced" after the first save. Saves appear in Firestore under `players/<uid>/slots`, the profile under `players/<uid>`.

### Sign-in in the game

- After the loading screen: the sign-in screen (*Sign in with Google*, or <kbd>Enter</kbd> / gamepad A). Skipped when already signed in, or with `?offline`.
- Main menu → **Profile**: your account, sync state and character; *Sign out* returns to the sign-in screen.
- Pause menu → **GAME** tab: *Sign out* (asks once, autosaves, then reloads to the sign-in screen); with `?offline`, *Sign in with Google*.
- Google uses a popup and falls back to a full-page redirect where popups are blocked.

## Costs

Everything fits the free Spark plan: each save is one small document write (debounced), and sign-in reads a player's slots once (at most eight documents).

## Testing the rules

With the Firebase emulator (`firebase emulators:start --only firestore,auth`) you can try the rules locally; in the console, *Firestore → Rules → Rules playground* checks single requests (for example a `create` on `players/<your uid>/slots/slot1` while signed in as another uid must be denied).
