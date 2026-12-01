// Firebase setup. The web config comes from Firebase Hosting itself (/__/firebase/init.json),
// so nothing needs to be pasted in here. These config values are public identifiers, not secrets;
// access is controlled by firestore.rules.
import * as fb from '/vendor/firebase.js';

export { fb };

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

async function loadConfig() {
  try {
    const res = await fetch('/__/firebase/init.json');
    if (res.ok) return await res.json();
  } catch { /* fall through */ }
  if (isLocal) return { apiKey: 'demo-key', projectId: 'silvermoon-199e7', authDomain: 'localhost' };
  throw new Error('Firebase is not configured for this site.');
}

const app = fb.initializeApp(await loadConfig());
export const db = fb.getFirestore(app);
export const auth = fb.getAuth(app);

if (isLocal && new URLSearchParams(location.search).has('emulator')) {
  fb.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  fb.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
}
