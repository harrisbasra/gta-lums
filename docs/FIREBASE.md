# Cloud saves (Firebase)

GTA LUMS saves to `localStorage` in the browser (three slots plus an autosave). With Firebase, players can also **sign in** (Google, or email and password) and their saves are stored in Firestore, so they follow them to any computer.

**Project:** "GTA LUMS", project id `smd-assignment-four-2b38b` (an older project of the owner's, cleaned and renamed). Its web config is in `src/core/firebase-config.js` and `.firebaserc` points the Firebase CLI at it.

**Status:**

| Piece | State |
|---|---|
| Web config in `src/core/firebase-config.js` | done |
| Email / password sign-in | enabled |
| Google sign-in | **not enabled yet** (one click, step 2 below). Until then the game says so and points players at the email form. |
| Authorized domains | `localhost`, `harrisbasra.github.io` |
| Firestore (default) database | created, empty |
| `firestore.rules` | **not deployed yet** (step 3). Until they are, Firestore is in whatever mode it was created in. |

Set the config to `null` to switch cloud saves off: the ONLINE menu then shows "Sign in (not set up)", everything works locally, and nothing from the `firebase` package is downloaded (it is loaded with a dynamic `import()`).

## How it works

- `src/game/save.js` captures and restores saves and keeps them in `localStorage` under `gta-lums-saves-v1`.
- `src/core/cloud.js` signs in with Google (a popup, or a full-page redirect where popups are blocked) or email and password (with create account and password reset), and reads and writes Firestore.
- On sign-in the local and cloud saves are merged: for each slot the newest copy wins and the other is kept as `<slot>-backup` (shown under "Autosave and backups"). Both sides end up the same.
- Writes are debounced (2.5 s) and batched, so an autosave right after a manual save costs one round trip.

Firestore layout:

```
players/{uid}                 { name, updatedAt }
players/{uid}/slots/{slotId}  { v, savedAt, summary, data, updatedAt }
```

`slotId` is `slot1`, `slot2`, `slot3` or `auto`, optionally followed by `-backup`. `data` is the save as a JSON string (at most 200 kB, a real save is about 2 kB), `summary` is the small map the slot cards show, `savedAt` is the client time in ms and `updatedAt` a server timestamp.

`firestore.rules` lets a signed-in user read and write only their own `players/{uid}` document and its `slots`, checks the field names and types, the slot id and the size of `data`, and denies every other path.

## Setting it up

1. **Config.** Already in `src/core/firebase-config.js` (from *Project settings → General → Your apps → Web app*). The web config is not a secret; the rules protect the data.
2. **Enable Google sign-in.** <https://console.firebase.google.com/project/smd-assignment-four-2b38b/authentication/providers> → *Add new provider* → **Google** → *Enable*, pick the project support email, *Save*. Nothing in the code changes: the "Sign in with Google" button starts working (until then it answers `auth/operation-not-allowed`, which the game shows as "Google sign-in is not switched on yet. Use email and password below.").
3. **Deploy the rules** from the repo root (`firebase.json` points only at `firestore.rules`, `.firebaserc` at the project):
   ```sh
   npm install -g firebase-tools   # or use npx firebase-tools
   firebase login
   firebase deploy --only firestore:rules
   ```
   Re-run the deploy whenever `firestore.rules` changes. Check it in the console under *Firestore Database → Rules*.
4. **Authorized domains** (*Authentication → Settings → Authorized domains*): `localhost` and `harrisbasra.github.io` are there. Add any other host the game is served from, or sign-in fails with `auth/unauthorized-domain`.
5. **Email/password** is enabled (*Authentication → Sign-in method → Email/Password*). Password reset emails come from Firebase's default template (*Authentication → Templates* to change the wording or sender name).
6. Run `npm run dev`, open the game, *Online*, and sign in. The profile chip (top right of the main menu, and in the pause menu's GAME tab) shows your name and "Saves synced" after the first save. Saves appear in Firestore under `players/<uid>/slots`.

### Sign-in in the game

- Main menu → **Online**: *Sign in with Google*, or *Sign in with email* (the panel on the right has the form: *Sign in*, *Create account*, *Forgot password?*). *Sign out* once signed in.
- Pause menu → **GAME** tab: the same form under "Sign in to keep your saves in the cloud".
- Google uses a popup and falls back to a full-page redirect where popups are blocked.

## Costs

Everything fits the free Spark plan: each save is one small document write (debounced), and sign-in reads a player's slots once (at most eight documents).

## Testing the rules

With the Firebase emulator (`firebase emulators:start --only firestore,auth`) you can try the rules locally; in the console, *Firestore → Rules → Rules playground* checks single requests (for example a `create` on `players/<your uid>/slots/slot1` while signed in as another uid must be denied).
