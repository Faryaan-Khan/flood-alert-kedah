import { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut as fbSignOut,
  updateProfile,
} from 'firebase/auth';
import { doc, onSnapshot, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from './firebase.js';

const AuthContext = createContext(null);

/** Creates users/{uid} on first sign-in. New accounts are always residents. */
async function ensureProfile(user, extra = {}) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref).catch(() => null);
  if (snap?.exists()) return;
  await setDoc(ref, {
    displayName: extra.displayName || user.displayName || user.email?.split('@')[0] || 'Resident',
    role: 'resident',
    lang: localStorage.getItem('lang') || 'en',
    createdAt: serverTimestamp(),
  });
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = still loading
  const [profile, setProfile] = useState(null);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    if (!user) {
      setProfile(null);
      return undefined;
    }
    let unsub = () => {};
    let cancelled = false;
    ensureProfile(user)
      .catch((e) => console.warn('profile', e))
      .finally(() => {
        if (cancelled) return;
        unsub = onSnapshot(
          doc(db, 'users', user.uid),
          (s) => setProfile(s.exists() ? { id: s.id, ...s.data() } : null),
          (e) => console.warn('profile listener', e),
        );
      });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [user]);

  const value = {
    user,
    profile,
    loading: user === undefined,
    isAdmin: profile?.role === 'admin',
    signIn: (email, password) => signInWithEmailAndPassword(auth, email, password),
    signUp: async (email, password, displayName) => {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      // The auth listener may create the profile first; either way, then set the name.
      await ensureProfile(cred.user, { displayName }).catch(() => {});
      if (displayName) {
        await updateProfile(cred.user, { displayName });
        await setDoc(doc(db, 'users', cred.user.uid), { displayName }, { merge: true });
      }
      return cred;
    },
    signInWithGoogle: () => signInWithPopup(auth, new GoogleAuthProvider()),
    signOut: () => fbSignOut(auth),
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
