// Cloud saves: Firebase Auth (Google, or email + password) + Firestore, behind a tiny interface the save system
// uses. The `firebase` package is only imported (dynamically) when src/core/firebase-config.js holds
// a config, so the game downloads none of it until cloud saves are set up (docs/FIREBASE.md).
//
// Firestore layout: players/{uid} = { name, updatedAt }, players/{uid}/slots/{slotId} =
// { v, savedAt (client ms), summary (small map for slot cards), data (the save, JSON string),
// updatedAt (server timestamp) }. firestore.rules lets each user touch only their own subtree.
import config from './firebase-config.js';

const WRITE_DELAY = 2500; // ms: debounce writes so an autosave right after a manual save costs one write

export default class Cloud {
  constructor() {
    this.configured = !!config;
    this.user = null; // { uid, name, photo }
    this.status = this.configured ? 'signed-out' : 'off'; // off | signed-out | signing-in | syncing | synced | error
    this.error = '';
    this.notice = ''; // a friendly line for the sign-in form (wrong password, Google not enabled, reset sent)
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
          this.user = u ? { uid: u.uid, name: u.displayName || u.email || 'Player', photo: u.photoURL || '' } : null;
          if (!u) this.set('signed-out');
          else if (this.status === 'signed-out' || this.status === 'signing-in' || this.status === 'off') this.set('syncing');
          else this.emit();
          resolve();
        });
      });
      return this.fb;
    })().catch((e) => {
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

  /** Email + password: sign in, or create the account first when create is true. */
  async signInEmail(email, password, create = false) {
    const fb = await this.init();
    if (!fb) return null;
    const { A, auth } = fb;
    this.notice = '';
    this.set('signing-in');
    try {
      if (create) await A.createUserWithEmailAndPassword(auth, email.trim(), password);
      else await A.signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) {
      this.notice = friendly(e);
      this.set('signed-out');
      return null;
    }
    return this.user;
  }

  async resetPassword(email) {
    const fb = await this.init();
    if (!fb) return false;
    try {
      await fb.A.sendPasswordResetEmail(fb.auth, email.trim());
      this.notice = `Password reset email sent to ${email.trim()}.`;
      this.emit();
      return true;
    } catch (e) {
      this.notice = friendly(e);
      this.emit();
      return false;
    }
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
      const batch = F.writeBatch(db);
      batch.set(F.doc(db, 'players', uid), { name: String(this.user.name).slice(0, 80), updatedAt: F.serverTimestamp() });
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
      'signed-out': 'Not signed in · local saves',
      'signing-in': 'Signing in…',
      syncing: 'Syncing saves…',
      synced: 'Saves synced',
      error: `Sync failed · saved locally${this.error ? ` (${this.error})` : ''}`,
    }[this.status] || '';
  }
}

/** What to tell the player when sign-in fails. */
function friendly(e) {
  return {
    'auth/operation-not-allowed': 'Google sign-in is not switched on yet. Use email and password below.',
    'auth/popup-closed-by-user': '',
    'auth/cancelled-popup-request': '',
    'auth/invalid-email': 'That email address does not look right.',
    'auth/missing-email': 'Type your email address first.',
    'auth/missing-password': 'Type a password.',
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/user-not-found': 'No account with that email. Use Create account.',
    'auth/email-already-in-use': 'There is already an account with that email. Sign in instead.',
    'auth/weak-password': 'Pick a password of at least 6 characters.',
    'auth/too-many-requests': 'Too many tries. Wait a minute and try again.',
    'auth/network-request-failed': 'No connection. Your saves are still kept on this computer.',
    'auth/unauthorized-domain': 'Sign-in is not allowed from this address (add it under Authorized domains).',
  }[e?.code] ?? `Sign-in failed (${message(e)}).`;
}

function message(e) {
  return String(e?.code || e?.message || e).replace(/^auth\//, '').slice(0, 80);
}
