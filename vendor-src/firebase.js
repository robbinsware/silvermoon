// Entry point for the bundled Firebase SDK (built into public/vendor/firebase.js).
export { initializeApp } from 'firebase/app';
export {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where,
  writeBatch, serverTimestamp, setDoc, deleteDoc,
} from 'firebase/firestore';
export {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
} from 'firebase/auth';
