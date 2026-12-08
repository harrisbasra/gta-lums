// Cloud saves and the player's identity: Firebase Auth (Google) + Firestore, behind a tiny interface
// the save system and the startup's sign-in screen use. The `firebase` package is only imported (dynamically) when src/core/firebase-config.js holds
// a config, so the game downloads none of it until cloud saves are set up (docs/FIREBASE.md).
//
// Firestore layout: players/{uid} = { name, charName, updatedAt }, players/{uid}/slots/{slotId} =
// { v, savedAt (client ms), summary (small map for slot cards), data (the save, JSON string),
// updatedAt (server timestamp) }. firestore.rules lets each user touch only their own subtree.
import config from './firebase-config.js';

const WRITE_DELAY = 2500; // ms: debounce writes so an autosave right after a manual save costs one write

export default class Cloud {
  constructor() {
    this.configured = !!config;
    this.user = null; // { uid, name, first, photo }
    this.known = false; // true once Firebase has said whether someone is signed in
    this.status = this.configured ? 'signed-out' : 'off'; // off | signed-out | signing-in | syncing | synced | error
    this.error = '';
    this.notice = ''; // a friendly line for the sign-in screen (Google not enabled, no connection)
    this.fb = null;
    this.ready = null;
    this.listeners = new Set();
    this.pending = new Map(); // slotId -> save waiting to be written
    this.timer = 0;
  }

  /** Listen for sign-in / status changes. Returns an unsubscribe function. */
  onChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  emit() { for (const cb of this.listeners) cb(this); }
  set(status, error = '') {
    this.status = status;
    this.error = error;
    this.emit();
  }

  /** Load Firebase and start listening for the signed-in user. Safe to call more than once. */
  init() {
    if (!this.configured) return Promise.resolve(null);
    this.ready ||= (async () => {
      const [appMod, authMod, fsMod] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
      const app = appMod.initializeApp(config);
      const auth = authMod.getAuth(app);
      const db = fsMod.getFirestore(app);
      this.fb = { auth, db, A: authMod, F: fsMod };
      // finish a redirect sign-in if we came back from one (errors surface in the status chip)
      authMod.getRedirectResult(auth).catch((e) => this.set('error', message(e)));
      await new Promise((resolve) => {
        authMod.onAuthStateChanged(auth, (u) => {
          this.known = true;
          this.user = u ? { uid: u.uid, name: u.displayName || u.email || 'Player', first: firstName(u.displayName, u.email), photo: u.photoURL || '' } : null;
          if (!u) this.set('signed-out');
          else if (this.status === 'signed-out' || this.status === 'signing-in' || this.status === 'off') this.set('syncing');
          else this.emit();
          resolve();
        });
      });
      return this.fb;
    })().catch((e) => {
      this.ready = null; // let Retry on the sign-in screen try again
      this.notice = friendly(e);
      this.set('error', message(e));
      return null;
    });
    return this.ready;
  }

  /** Google sign-in: a popup, or a full-page redirect where popups are blocked or unsupported. */
  async signIn() {
    const fb = await this.init();
    if (!fb) return null;
    const { A, auth } = fb;
    const provider = new A.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    this.notice = '';
    this.set('signing-in');
    try {
      await A.signInWithPopup(auth, provider);
    } catch (e) {
      const redirect = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'];
      if (redirect.includes(e.code)) {
        await A.signInWithRedirect(auth, provider); // the page navigates away
        return null;
      }
      this.notice = friendly(e);
      this.set('signed-out');
      return null;
    }
    return this.user;
  }

  async signOut() {
    if (!this.fb) return;
    await this.flush();
    await this.fb.A.signOut(this.fb.auth);
    this.user = null;
    this.set('signed-out');
  }

  /** Every slot in the cloud, as {slotId: save}. */
  async list() {
    const fb = await this.init();
    if (!fb || !this.user) return {};
    const { F, db } = fb;
    const snap = await F.getDocs(F.collection(db, 'players', this.user.uid, 'slots'));
    const out = {};
    snap.forEach((d) => {
      const x = d.data();
      try {
        out[d.id] = { id: d.id, v: x.v, savedAt: x.savedAt, summary: x.summary || {}, data: JSON.parse(x.data) };
      } catch { /* a damaged slot is skipped, never fatal */ }
    });
    return out;
  }

  /** Queue a slot write (debounced). */
  write(id, save) {
    if (!this.user) return;
    this.pending.set(id, save);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), WRITE_DELAY);
    if (this.status !== 'error') this.set('syncing');
  }

  /** Write everything queued now. */
  async flush() {
    clearTimeout(this.timer);
    if (!this.fb || !this.user || !this.pending.size) return;
    const { F, db } = this.fb;
    const uid = this.user.uid;
    const jobs = [...this.pending.entries()];
    this.pending.clear();
    try {
      const batch = F.writeBatch(db); // slots only: the profile is written on its own (saveProfile)
      for (const [id, s] of jobs) {
        batch.set(F.doc(db, 'players', uid, 'slots', id), {
          v: s.v, savedAt: s.savedAt, summary: s.summary, data: JSON.stringify(s.data), updatedAt: F.serverTimestamp(),
        });
      }
      await batch.commit();
      this.set('synced');
    } catch (e) {
      for (const [id, s] of jobs) if (!this.pending.has(id)) this.pending.set(id, s); // retry with the next write
      this.set('error', message(e));
    }
  }

  /** The stored profile ({ name, charName }) or null. */
  async profile() {
    const fb = await this.init();
    if (!fb || !this.user) return null;
    try {
      const snap = await fb.F.getDoc(fb.F.doc(fb.db, 'players', this.user.uid));
      return snap.exists() ? snap.data() : null;
    } catch {
      return null;
    }
  }

  /**
   * Write players/{uid} = { name, charName, updatedAt }. Best effort and kept apart from the slot
   * writes, so a profile the rules refuse (for example before a rules deploy) never blocks saves.
   */
  async saveProfile(charName) {
    if (!this.fb || !this.user) return false;
    const { F, db } = this.fb;
    try {
      await F.setDoc(F.doc(db, 'players', this.user.uid), {
        name: String(this.user.name).slice(0, 80), charName: String(charName).slice(0, 24), updatedAt: F.serverTimestamp(),
      });
      return true;
    } catch (e) {
      console.warn('[cloud] profile not saved:', message(e));
      return false;
    }
  }

  async remove(id) {
    this.pending.delete(id);
    if (!this.fb || !this.user) return;
    const { F, db } = this.fb;
    try {
      await F.deleteDoc(F.doc(db, 'players', this.user.uid, 'slots', id));
    } catch (e) {
      this.set('error', message(e));
    }
  }

  /** One line for the profile chip. */
  label() {
    return {
      off: 'Local saves only',
      'signed-out': 'Not signed in · saves stay on this computer',
      'signing-in': 'Signing in…',
      syncing: 'Syncing saves…',
      synced: 'Saves synced',
      error: `Sync failed · saved locally${this.error ? ` (${this.error})` : ''}`,
    }[this.status] || '';
  }
}

/** The first word of a Google display name (or of the email address), for the third character. */
export function firstName(displayName, email) {
  const raw = String(displayName || '').trim().split(/\s+/)[0] || String(email || '').split('@')[0].split(/[._+-]/)[0] || '';
  const clean = raw.replace(/[^\p{L}\p{N}'-]/gu, '').slice(0, 16);
  return clean ? clean[0].toUpperCase() + clean.slice(1) : 'You';
}

/** What to tell the player when sign-in fails. */
function friendly(e) {
  return {
    'auth/operation-not-allowed': 'Google sign-in is not switched on for GTA LUMS yet. It is being enabled: try again in a little while.',
    'auth/popup-closed-by-user': '',
    'auth/cancelled-popup-request': '',
    'auth/user-cancelled': '',
    'auth/too-many-requests': 'Too many tries. Wait a minute and try again.',
    'auth/network-request-failed': 'No connection to Google. Check your internet and try again.',
    'auth/unauthorized-domain': 'Sign-in is not allowed from this address (add it under Authorized domains in the Firebase console).',
    'auth/internal-error': 'Google sign-in hit a problem. Try again.',
  }[e?.code] ?? `Sign-in failed (${message(e)}). Try again.`;
}

function message(e) {
  return String(e?.code || e?.message || e).replace(/^auth\//, '').slice(0, 80);
}
