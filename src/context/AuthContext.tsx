import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { 
  onAuthStateChanged, 
  User as FirebaseUser, 
  signOut,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification
} from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase';
import { UserPlan, UserRole, FeatureKey, PLAN_LEVELS, checkFeatureAccess, normalizeUserPlan } from '../lib/planAccess';
import { isSuperAdminEmail } from '../lib/authSecurity';
import { isRegionEnabled, resolveActiveRegion } from '../config/featureFlags';
import { fetchSubscriptionStatus, StripeSubscriptionStatus } from '../lib/stripeService';

const STRIPE_SESSION_ID_REGEX = /^cs_(test|live)_[A-Za-z0-9_]{8,200}$/;

function pickHigherPlan(a: UserPlan, b: UserPlan): UserPlan {
  return (PLAN_LEVELS[a] ?? 0) >= (PLAN_LEVELS[b] ?? 0) ? a : b;
}

function broadcastPlanChange(plan: UserPlan) {
  try {
    localStorage.setItem('startbill_user_plan', plan);
    localStorage.setItem('startbill_is_pro', plan === 'pro' || plan === 'enterprise' ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('startbill-plan-changed', { detail: { plan } }));
  } catch {}
}

export interface UserProfile {
  uid: string;
  email: string | null;
  plan: UserPlan;
  role: UserRole;
  fullName?: string;
  companyName?: string;
  phone?: string;
  region?: 'canada' | 'afrique' | 'haiti';
  isAnonymous?: boolean;
  isSuperAdmin?: boolean;
  dismissedNotificationIds?: string[];
  readNotificationIds?: string[];
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  lastVerifiedStripeSessionId?: string;
  createdAt?: string;
}

export interface StripeBillingProof {
  stripeSessionId?: string;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
}

interface AuthContextType {
  user: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  userPlan: UserPlan;
  userRole: UserRole;
  isSuperAdmin: boolean;
  emailVerified: boolean;
  loginWithEmail: (email: string, pass: string) => Promise<UserProfile>;
  registerWithEmail: (
    email: string, 
    pass: string, 
    extra?: { 
      fullName?: string; 
      companyName?: string; 
      phone?: string; 
      region?: string;
    }
  ) => Promise<UserProfile>;
  loginWithGoogle: (forceRedirect?: boolean) => Promise<UserProfile>;
  sendVerificationEmail: () => Promise<void>;
  refreshEmailVerification: () => Promise<boolean>;
  updateUserPlan: (newPlan: UserPlan, stripeProof?: StripeBillingProof) => Promise<void>;
  refreshSubscriptionStatus: (forceRefresh?: boolean) => Promise<StripeSubscriptionStatus | null>;
  signOutUser: () => Promise<void>;
  canAccess: (feature: FeatureKey, requiredPlan?: UserPlan) => boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  firebaseUser: null,
  loading: true,
  userPlan: 'free',
  userRole: 'user',
  isSuperAdmin: false,
  emailVerified: false,
  loginWithEmail: async () => { throw new Error('Not initialized'); },
  registerWithEmail: async () => { throw new Error('Not initialized'); },
  loginWithGoogle: async (_forceRedirect?: boolean) => { throw new Error('Not initialized'); },
  sendVerificationEmail: async () => {},
  refreshEmailVerification: async () => false,
  updateUserPlan: async () => {},
  refreshSubscriptionStatus: async () => null,
  signOutUser: async () => {},
  canAccess: () => true,
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [adminPreviewPlan, setAdminPreviewPlan] = useState<UserPlan | null>(null);
  const adminPreviewPlanRef = useRef<UserPlan | null>(null);
  const verifiedServerSubRef = useRef<{
    uid: string;
    plan: UserPlan;
    status: StripeSubscriptionStatus['status'];
    isActive: boolean;
    stripeCustomerId?: string;
    stripeSubscriptionId?: string;
    lastVerifiedStripeSessionId?: string;
  } | null>(null);

  const getSubUiCacheKey = (uid: string) => `startbill_sub_cache_${uid}`;

  const writeSubUiCache = (
    uid: string,
    plan: UserPlan,
    status: StripeSubscriptionStatus['status'],
    isActive: boolean,
    proof?: { stripeCustomerId?: string; stripeSubscriptionId?: string; lastVerifiedStripeSessionId?: string }
  ) => {
    try {
      if (!isActive || plan === 'free') {
        localStorage.removeItem(getSubUiCacheKey(uid));
        return;
      }
      localStorage.setItem(getSubUiCacheKey(uid), JSON.stringify({
        uid,
        plan,
        status,
        isActive,
        stripeCustomerId: proof?.stripeCustomerId,
        stripeSubscriptionId: proof?.stripeSubscriptionId,
        lastVerifiedStripeSessionId: proof?.lastVerifiedStripeSessionId,
        cachedAt: Date.now(),
      }));
    } catch {}
  };

  const readSubUiCache = (uid: string): {
    plan: UserPlan;
    status: StripeSubscriptionStatus['status'];
    isActive: boolean;
    stripeCustomerId?: string;
    stripeSubscriptionId?: string;
    lastVerifiedStripeSessionId?: string;
  } | null => {
    try {
      const raw = localStorage.getItem(getSubUiCacheKey(uid));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.uid !== uid || !parsed?.isActive) return null;
      // Expire non-authoritative UI hint after 6 hours
      if (!Number.isFinite(parsed.cachedAt) || Date.now() - parsed.cachedAt > 6 * 60 * 60_000) {
        localStorage.removeItem(getSubUiCacheKey(uid));
        return null;
      }
      const plan = normalizeUserPlan(parsed.plan);
      if (plan === 'free') return null;
      return {
        plan,
        status: parsed.status || 'active',
        isActive: true,
        stripeCustomerId: parsed.stripeCustomerId,
        stripeSubscriptionId: parsed.stripeSubscriptionId,
        lastVerifiedStripeSessionId: parsed.lastVerifiedStripeSessionId,
      };
    } catch {
      return null;
    }
  };

  const persistVerifiedPlanToFirestore = async (
    uid: string,
    email: string | null,
    plan: UserPlan,
    status: StripeSubscriptionStatus['status'],
    proof: {
      stripeCustomerId?: string;
      stripeSubscriptionId?: string;
      lastVerifiedStripeSessionId?: string;
    }
  ) => {
    try {
      const nowIso = new Date().toISOString();
      await setDoc(doc(db, 'users', uid), {
        plan,
        ...(proof.stripeCustomerId ? { stripeCustomerId: proof.stripeCustomerId } : {}),
        ...(proof.stripeSubscriptionId ? { stripeSubscriptionId: proof.stripeSubscriptionId } : {}),
        ...(proof.lastVerifiedStripeSessionId ? { lastVerifiedStripeSessionId: proof.lastVerifiedStripeSessionId } : {}),
        updatedAt: nowIso,
      }, { merge: true });

      const subId = `sub_${uid}`;
      await setDoc(doc(db, 'subscriptions', subId), {
        id: subId,
        userId: uid,
        userEmail: email || '',
        plan,
        status: status === 'active' || status === 'trialing' || status === 'past_due' || status === 'canceled'
          ? status
          : (plan === 'free' ? 'canceled' : 'active'),
        ...(proof.stripeCustomerId ? { stripeCustomerId: proof.stripeCustomerId } : {}),
        ...(proof.stripeSubscriptionId ? { stripeSubscriptionId: proof.stripeSubscriptionId } : {}),
        ...(proof.lastVerifiedStripeSessionId ? { lastVerifiedStripeSessionId: proof.lastVerifiedStripeSessionId } : {}),
        updatedAt: nowIso,
      }, { merge: true });
    } catch (err) {
      console.warn('Notice syncing verified Stripe plan to Firestore:', err);
    }
  };

  const syncServerSubscriptionForUser = async (
    fbUser: FirebaseUser,
    forceRefresh = false
  ): Promise<StripeSubscriptionStatus | null> => {
    if (!fbUser || fbUser.isAnonymous) return null;
    const isSuper = isSuperAdminEmail(fbUser.email);
    const serverStatus = await fetchSubscriptionStatus(forceRefresh);
    if (!serverStatus || !serverStatus.success) return null;

    const serverPlan = normalizeUserPlan(serverStatus.plan);
    const hasAuthoritativeStripeRecord = Boolean(
      serverStatus.source === 'stripe_api' ||
      serverStatus.source === 'webhook' ||
      serverStatus.stripeSubscriptionId
    );
    // Align strictly with server-side subscriptionGuard: only active/trialing grant paid entitlement
    const isEntitled = Boolean(
      (serverStatus.isActive || serverStatus.status === 'active' || serverStatus.status === 'trialing') &&
      serverPlan !== 'free'
    );

    // CRITICAL: When Stripe returns source === 'none' (no matching Stripe record — e.g. admin-granted
    // Start/Pro/Founding 100 plan, manual Interac payment, restricted key missing read permission,
    // or a different Stripe checkout email), do NOT overwrite a legitimate Firestore plan with 'free'.
    if (!hasAuthoritativeStripeRecord && !isEntitled) {
      return serverStatus;
    }

    const resolvedPlan: UserPlan = isEntitled ? serverPlan : 'free';

    verifiedServerSubRef.current = {
      uid: fbUser.uid,
      plan: resolvedPlan,
      status: serverStatus.status,
      isActive: isEntitled,
      stripeCustomerId: serverStatus.stripeCustomerId || undefined,
      stripeSubscriptionId: serverStatus.stripeSubscriptionId || undefined,
      lastVerifiedStripeSessionId: serverStatus.lastVerifiedStripeSessionId || undefined,
    };

    if (!isSuper) {
      writeSubUiCache(fbUser.uid, resolvedPlan, serverStatus.status, isEntitled, {
        stripeCustomerId: serverStatus.stripeCustomerId || undefined,
        stripeSubscriptionId: serverStatus.stripeSubscriptionId || undefined,
        lastVerifiedStripeSessionId: serverStatus.lastVerifiedStripeSessionId || undefined,
      });
      broadcastPlanChange(resolvedPlan);
      setUser(prev => {
        if (!prev || prev.uid !== fbUser.uid) return prev;
        return {
          ...prev,
          plan: resolvedPlan,
          stripeCustomerId: serverStatus.stripeCustomerId || prev.stripeCustomerId,
          stripeSubscriptionId: serverStatus.stripeSubscriptionId || prev.stripeSubscriptionId,
          lastVerifiedStripeSessionId: serverStatus.lastVerifiedStripeSessionId || prev.lastVerifiedStripeSessionId,
        };
      });
    }

    return serverStatus;
  };

  useEffect(() => {
    let unsubscribeDoc: (() => void) | null = null;

    // Check if user was redirected back from Google OAuth
    getRedirectResult(auth).then(async (cred) => {
      if (cred && cred.user) {
        console.log('[Auth] Google OAuth redirect resolved successfully for:', cred.user.email);
        await syncGoogleUserProfile(cred.user);
      }
    }).catch((redirectErr: any) => {
      if (redirectErr?.code) {
        console.warn('[Auth] getRedirectResult notice:', redirectErr.code, redirectErr.message);
      }
    });

    const unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubscribeDoc) {
        unsubscribeDoc();
        unsubscribeDoc = null;
      }
      setFirebaseUser(fbUser);

      if (fbUser) {
        if (verifiedServerSubRef.current && verifiedServerSubRef.current.uid !== fbUser.uid) {
          verifiedServerSubRef.current = null;
        }
        const userDocRef = doc(db, 'users', fbUser.uid);

        // Immediately reconcile with authoritative Stripe backend (prevents stale 'free' locks)
        if (!fbUser.isAnonymous) {
          syncServerSubscriptionForUser(fbUser, false).catch(() => {});
        }

        // Realtime listener for user profile doc in Firestore
        unsubscribeDoc = onSnapshot(userDocRef, async (snap) => {
          const cachedServer =
            verifiedServerSubRef.current && verifiedServerSubRef.current.uid === fbUser.uid
              ? verifiedServerSubRef.current
              : null;

          if (snap.exists()) {
            const data = snap.data();
            const effectiveEmail = fbUser.email || data.email || null;
            const isSuper = isSuperAdminEmail(effectiveEmail);
            const userRole: UserRole = isSuper ? 'admin' : ((data.role as UserRole) || 'user');
            let resolvedPlan: UserPlan = normalizeUserPlan(data.plan);

            // Honor server-verified subscription status (both upgrades and downgrades) over stale Firestore docs
            if (!isSuper) {
              if (cachedServer) {
                resolvedPlan = cachedServer.isActive ? cachedServer.plan : 'free';
              } else {
                const uiCache = readSubUiCache(fbUser.uid);
                if (uiCache?.isActive) {
                  resolvedPlan = pickHigherPlan(resolvedPlan, uiCache.plan);
                } else if (resolvedPlan === 'free') {
                  try {
                    const subSnap = await getDoc(doc(db, 'subscriptions', `sub_${fbUser.uid}`));
                    if (subSnap.exists()) {
                      const subData = subSnap.data();
                      const subStatus = String(subData.status || '').toLowerCase();
                      const subPlan = normalizeUserPlan(subData.plan);
                      if ((subStatus === 'active' || subStatus === 'trialing') && subPlan !== 'free') {
                        resolvedPlan = subPlan;
                      }
                    }
                  } catch {}
                }
              }
            }

            const userPlanValue: UserPlan = isSuper
              ? (adminPreviewPlanRef.current || 'enterprise')
              : resolvedPlan;

            if (!isSuper) {
              broadcastPlanChange(userPlanValue);
            }

            setUser({
              uid: fbUser.uid,
              email: effectiveEmail,
              plan: userPlanValue,
              role: userRole,
              fullName: data.fullName || (isSuper ? 'Super Administrateur StartBill' : fbUser.displayName || undefined),
              companyName: data.companyName || (isSuper ? 'StartBill HQ' : undefined),
              phone: data.phone || fbUser.phoneNumber || undefined,
              region: data.region || 'canada',
              isAnonymous: fbUser.isAnonymous,
              isSuperAdmin: isSuper,
              createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
              stripeCustomerId: cachedServer?.stripeCustomerId || (typeof data.stripeCustomerId === 'string' ? data.stripeCustomerId : undefined),
              stripeSubscriptionId: cachedServer?.stripeSubscriptionId || (typeof data.stripeSubscriptionId === 'string' ? data.stripeSubscriptionId : undefined),
              lastVerifiedStripeSessionId: cachedServer?.lastVerifiedStripeSessionId || (typeof data.lastVerifiedStripeSessionId === 'string' ? data.lastVerifiedStripeSessionId : undefined),
              dismissedNotificationIds: Array.isArray(data.dismissedNotificationIds) ? data.dismissedNotificationIds : [],
              readNotificationIds: Array.isArray(data.readNotificationIds) ? data.readNotificationIds : []
            });
          } else {
            // Default user profile if document doesn't exist yet
            const effectiveEmail = fbUser.email;
            const isSuper = isSuperAdminEmail(effectiveEmail);
            const fallbackPlan: UserPlan = isSuper
              ? (adminPreviewPlanRef.current || 'enterprise')
              : (cachedServer?.isActive ? cachedServer.plan : 'free');
            setUser({
              uid: fbUser.uid,
              email: effectiveEmail,
              plan: fallbackPlan,
              role: isSuper ? 'admin' : 'user',
              fullName: fbUser.displayName || (isSuper ? 'Super Administrateur StartBill' : undefined),
              stripeCustomerId: cachedServer?.stripeCustomerId,
              stripeSubscriptionId: cachedServer?.stripeSubscriptionId,
              lastVerifiedStripeSessionId: cachedServer?.lastVerifiedStripeSessionId,
              isAnonymous: fbUser.isAnonymous,
              isSuperAdmin: isSuper
            });
          }
          setLoading(false);
        }, (err) => {
          console.warn("AuthContext doc listener warning:", err);
          const effectiveEmail = fbUser.email;
          const isSuper = isSuperAdminEmail(effectiveEmail);
          const cachedServer =
            verifiedServerSubRef.current && verifiedServerSubRef.current.uid === fbUser.uid
              ? verifiedServerSubRef.current
              : null;
          setUser({
            uid: fbUser.uid,
            email: effectiveEmail,
            plan: isSuper ? (adminPreviewPlanRef.current || 'enterprise') : (cachedServer?.isActive ? cachedServer.plan : 'free'),
            role: isSuper ? 'admin' : 'user',
            stripeCustomerId: cachedServer?.stripeCustomerId,
            stripeSubscriptionId: cachedServer?.stripeSubscriptionId,
            lastVerifiedStripeSessionId: cachedServer?.lastVerifiedStripeSessionId,
            isAnonymous: fbUser.isAnonymous,
            isSuperAdmin: isSuper
          });
          setLoading(false);
        });
      } else {
        verifiedServerSubRef.current = null;
        setUser(null);
        setLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeDoc) unsubscribeDoc();
    };
  }, []);

  const loginWithEmail = async (email: string, pass: string): Promise<UserProfile> => {
    const normalizedEmail = email.trim().toLowerCase();
    const cred = await signInWithEmailAndPassword(auth, normalizedEmail, pass);

    const fbUser = cred.user;
    const isSuper = isSuperAdminEmail(fbUser.email);
    
    // Check Firestore doc
    let profileData: any = {};
    try {
      const snap = await getDoc(doc(db, 'users', fbUser.uid));
      const nowIso = new Date().toISOString();
      if (snap.exists()) {
        profileData = snap.data();
        await setDoc(doc(db, 'users', fbUser.uid), {
          emailVerified: fbUser.emailVerified,
          lastLoginAt: nowIso,
          updatedAt: nowIso
        }, { merge: true });
      } else {
        // Seed initial user document without self-elevating privileged DB role
        const inferredRegion = normalizedEmail.includes('afrique') ? 'afrique' : normalizedEmail.includes('haiti') ? 'haiti' : 'canada';
        const initialRegion = resolveActiveRegion(inferredRegion);
        profileData = {
          uid: fbUser.uid,
          email: fbUser.email,
          role: 'user',
          plan: 'free',
          region: initialRegion,
          fullName: isSuper ? 'Ferline ZOGNI' : (fbUser.displayName || ''),
          emailVerified: fbUser.emailVerified,
          lastLoginAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        await setDoc(doc(db, 'users', fbUser.uid), profileData, { merge: true });
      }
    } catch (docErr) {
      console.warn("Notice fetching user doc from Firestore:", docErr);
    }

    const loadedProfile: UserProfile = {
      uid: fbUser.uid,
      email: fbUser.email,
      plan: isSuper ? (adminPreviewPlanRef.current || 'enterprise') : normalizeUserPlan(profileData.plan),
      role: isSuper ? 'admin' : (profileData.role || 'user'),
      fullName: profileData.fullName || fbUser.displayName || undefined,
      companyName: profileData.companyName,
      phone: profileData.phone,
      region: resolveActiveRegion(profileData.region),
      createdAt: typeof profileData.createdAt === 'string' ? profileData.createdAt : undefined,
      isSuperAdmin: isSuper
    };
    setUser(loadedProfile);
    return loadedProfile;
  };

  const registerWithEmail = async (
    email: string, 
    pass: string, 
    extra?: { 
      fullName?: string; 
      companyName?: string; 
      phone?: string; 
      region?: 'canada' | 'afrique' | 'haiti' | string;
    }
  ): Promise<UserProfile> => {
    const normalizedEmail = email.trim().toLowerCase();

    // Règle absolue de sécurité : la sélection de région est obligatoire, restreinte et soumise aux feature flags
    const rawRegion = extra?.region as 'canada' | 'afrique' | 'haiti';
    if (!rawRegion || !['canada', 'afrique', 'haiti'].includes(rawRegion)) {
      const err: any = new Error("La sélection de votre région d'exploitation (Canada, Afrique ou Haïti) est obligatoire à l'inscription pour garantir le cloisonnement strict de vos données.");
      err.code = 'auth/region-required';
      throw err;
    }
    if (!isRegionEnabled(rawRegion)) {
      const err: any = new Error("L'inscription pour cette région n'est pas encore ouverte pour cette version. Seul le Canada (CAD) est actuellement disponible.");
      err.code = 'auth/region-disabled';
      throw err;
    }
    const chosenRegion = rawRegion;

    // Enforce password requirements matching Firebase security policy
    if (pass.length < 8 || !/[A-Z]/.test(pass) || !/[^A-Za-z0-9]/.test(pass)) {
      const err: any = new Error("Le mot de passe doit comporter au moins 8 caractères, une lettre majuscule (A-Z) et un caractère spécial (ex: !?#@$).");
      err.code = 'auth/password-does-not-meet-requirements';
      throw err;
    }

    const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, pass);
    const fbUser = cred.user;
    const isSuper = isSuperAdminEmail(normalizedEmail);

    if (extra?.fullName) {
      await updateProfile(fbUser, { displayName: extra.fullName });
    }

    const effectiveRole: UserRole = isSuper ? 'admin' : 'user';
    const effectivePlan: UserPlan = isSuper ? 'enterprise' : 'free';

    // Stockage immuable de la région et rôle de base non privilégié à l'inscription
    const nowIso = new Date().toISOString();
    const userProfileData: any = {
      uid: fbUser.uid,
      email: normalizedEmail,
      role: 'user',
      plan: 'free',
      fullName: extra?.fullName || '',
      companyName: extra?.companyName || '',
      phone: extra?.phone || '',
      region: chosenRegion,
      regionLocked: true, // Verrouillage strict de sécurité
      emailVerified: fbUser.emailVerified,
      lastLoginAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    await setDoc(doc(db, 'users', fbUser.uid), userProfileData, { merge: true });

    try {
      await sendEmailVerification(fbUser);
    } catch {}

    const newProfile: UserProfile = {
      uid: fbUser.uid,
      email: normalizedEmail,
      role: effectiveRole,
      plan: effectivePlan,
      fullName: extra?.fullName,
      companyName: extra?.companyName,
      phone: extra?.phone,
      region: chosenRegion,
      isSuperAdmin: isSuper
    };

    setUser(newProfile);
    return newProfile;
  };

  const syncGoogleUserProfile = async (fbUser: FirebaseUser): Promise<UserProfile> => {
    const isSuper = isSuperAdminEmail(fbUser.email);
    const userDocRef = doc(db, 'users', fbUser.uid);
    let profile: UserProfile;

    try {
      const snap = await getDoc(userDocRef);

      const nowIso = new Date().toISOString();
      if (snap.exists()) {
        const data = snap.data();
        await setDoc(userDocRef, {
          emailVerified: fbUser.emailVerified,
          lastLoginAt: nowIso,
          updatedAt: nowIso
        }, { merge: true });
        profile = {
          uid: fbUser.uid,
          email: fbUser.email,
          plan: isSuper ? (adminPreviewPlanRef.current || 'enterprise') : normalizeUserPlan(data.plan),
          role: isSuper ? 'admin' : ((data.role as UserRole) || 'user'),
          fullName: data.fullName || fbUser.displayName || (isSuper ? 'Super Administrateur StartBill' : undefined),
          companyName: data.companyName || (isSuper ? 'StartBill HQ' : undefined),
          phone: data.phone || fbUser.phoneNumber || undefined,
          region: data.region || 'canada',
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
          isAnonymous: fbUser.isAnonymous,
          isSuperAdmin: isSuper
        };
      } else {
        const effectiveRole: UserRole = isSuper ? 'admin' : 'user';
        const initialProfile = {
          uid: fbUser.uid,
          email: fbUser.email,
          role: 'user',
          plan: 'free',
          fullName: fbUser.displayName || (isSuper ? 'Super Administrateur StartBill' : ''),
          phone: fbUser.phoneNumber || '',
          region: 'canada',
          emailVerified: fbUser.emailVerified,
          lastLoginAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        await setDoc(userDocRef, initialProfile, { merge: true });

        profile = {
          uid: fbUser.uid,
          email: fbUser.email,
          plan: isSuper ? 'enterprise' : 'free',
          role: effectiveRole,
          fullName: fbUser.displayName || (isSuper ? 'Super Administrateur StartBill' : undefined),
          phone: fbUser.phoneNumber || undefined,
          region: 'canada',
          isAnonymous: fbUser.isAnonymous,
          isSuperAdmin: isSuper
        };
      }
    } catch (docErr) {
      console.warn("Notice fetching Google user profile from Firestore:", docErr);
      profile = {
        uid: fbUser.uid,
        email: fbUser.email,
        plan: isSuper ? 'enterprise' : 'free',
        role: isSuper ? 'admin' : 'user',
        fullName: fbUser.displayName || (isSuper ? 'Super Administrateur StartBill' : undefined),
        phone: fbUser.phoneNumber || undefined,
        region: 'canada',
        isAnonymous: fbUser.isAnonymous,
        isSuperAdmin: isSuper
      };
    }

    setUser(profile);
    return profile;
  };

  const loginWithGoogle = async (forceRedirect: boolean = false): Promise<UserProfile> => {
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

    if (forceRedirect && !isInIframe) {
      await signInWithRedirect(auth, googleProvider);
      return new Promise<UserProfile>(() => {});
    }

    try {
      const cred = await signInWithPopup(auth, googleProvider);
      return await syncGoogleUserProfile(cred.user);
    } catch (popupErr: any) {
      // In top-level tabs, if popup is blocked by the browser, fallback seamlessly to redirect
      if (
        (popupErr.code === 'auth/popup-blocked' || popupErr.code === 'auth/cancelled-popup-request') &&
        !isInIframe
      ) {
        console.warn("[Auth] Popup blocked or cancelled outside iframe, falling back to signInWithRedirect...");
        await signInWithRedirect(auth, googleProvider);
        return new Promise<UserProfile>(() => {});
      }
      throw popupErr;
    }
  };

  const sendVerificationEmail = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const refreshEmailVerification = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    const updatedUser = auth.currentUser;
    setFirebaseUser(updatedUser);
    setEmailVerifiedState(Boolean(updatedUser.emailVerified));
    if (updatedUser.emailVerified && !updatedUser.isAnonymous) {
      try {
        await setDoc(doc(db, 'users', updatedUser.uid), {
          emailVerified: true,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      } catch {}
    }
    return Boolean(updatedUser.emailVerified);
  };

  const updateUserPlan = async (newPlan: UserPlan, stripeProof?: StripeBillingProof) => {
    const safePlan: UserPlan = normalizeUserPlan(newPlan);
    const isAdminActor = Boolean(user?.isSuperAdmin || isSuperAdminEmail(user?.email || firebaseUser?.email));
    const hasValidStripeProof = Boolean(
      stripeProof?.stripeSessionId && STRIPE_SESSION_ID_REGEX.test(stripeProof.stripeSessionId)
    );

    if ((safePlan === 'start' || safePlan === 'pro' || safePlan === 'enterprise') && !isAdminActor && !hasValidStripeProof) {
      throw new Error('Un paiement Stripe vérifié est requis pour activer ce forfait.');
    }

    if (isAdminActor) {
      const nextPreview = safePlan === 'enterprise' ? null : safePlan;
      adminPreviewPlanRef.current = nextPreview;
      setAdminPreviewPlan(nextPreview);
    }

    const targetUid = firebaseUser?.uid || user?.uid;
    if (targetUid && hasValidStripeProof && (safePlan === 'start' || safePlan === 'pro' || safePlan === 'enterprise')) {
      verifiedServerSubRef.current = {
        uid: targetUid,
        plan: safePlan,
        status: 'active',
        isActive: true,
        stripeCustomerId: stripeProof?.stripeCustomerId,
        stripeSubscriptionId: stripeProof?.stripeSubscriptionId,
        lastVerifiedStripeSessionId: stripeProof?.stripeSessionId,
      };
      writeSubUiCache(targetUid, safePlan, 'active', true, {
        stripeCustomerId: stripeProof?.stripeCustomerId,
        stripeSubscriptionId: stripeProof?.stripeSubscriptionId,
        lastVerifiedStripeSessionId: stripeProof?.stripeSessionId,
      });
    } else if (targetUid && safePlan === 'free' && !isAdminActor) {
      verifiedServerSubRef.current = {
        uid: targetUid,
        plan: 'free',
        status: 'canceled',
        isActive: false,
      };
      writeSubUiCache(targetUid, 'free', 'canceled', false);
    }

    broadcastPlanChange(safePlan);

    setUser(prev => prev ? {
      ...prev,
      plan: safePlan,
      ...(stripeProof?.stripeCustomerId ? { stripeCustomerId: stripeProof.stripeCustomerId } : {}),
      ...(stripeProof?.stripeSubscriptionId ? { stripeSubscriptionId: stripeProof.stripeSubscriptionId } : {}),
      ...(stripeProof?.stripeSessionId ? { lastVerifiedStripeSessionId: stripeProof.stripeSessionId } : {}),
    } : null);

    // Billing fields in Firestore are admin-only to prevent client self-upgrades.
    // Regular users stay synchronized directly from the authoritative Stripe API.
    if (!isAdminActor) {
      return;
    }

    // If Super Admin is previewing a plan locally without Stripe checkout, avoid overwriting their Firestore account plan
    if (!hasValidStripeProof) return;

    if (!targetUid) return;

    await persistVerifiedPlanToFirestore(
      targetUid,
      user?.email || firebaseUser?.email || null,
      safePlan,
      safePlan === 'free' ? 'canceled' : 'active',
      {
        stripeCustomerId: stripeProof?.stripeCustomerId,
        stripeSubscriptionId: stripeProof?.stripeSubscriptionId,
        lastVerifiedStripeSessionId: stripeProof?.stripeSessionId,
      }
    );
  };

  const refreshSubscriptionStatus = async (forceRefresh = true): Promise<StripeSubscriptionStatus | null> => {
    const activeFbUser = auth.currentUser || firebaseUser;
    if (!activeFbUser || activeFbUser.isAnonymous) return null;
    return syncServerSubscriptionForUser(activeFbUser, forceRefresh);
  };

  const signOutUser = async () => {
    const prevUid = auth.currentUser?.uid || firebaseUser?.uid || user?.uid;
    await signOut(auth);
    adminPreviewPlanRef.current = null;
    verifiedServerSubRef.current = null;
    setAdminPreviewPlan(null);
    try {
      if (prevUid) {
        localStorage.removeItem(getSubUiCacheKey(prevUid));
      }
      localStorage.removeItem('startbill_active_user');
      localStorage.removeItem('startbill_user_plan');
      localStorage.removeItem('startbill_is_pro');
    } catch {}
    setUser(null);
  };

  const userPlan: UserPlan = isSuperAdminEmail(user?.email || firebaseUser?.email)
    ? (adminPreviewPlan || 'enterprise')
    : normalizeUserPlan(user?.plan);
  const userRole: UserRole = user?.role || 'user';
  const isSuperAdmin: boolean = Boolean(user?.isSuperAdmin || isSuperAdminEmail(user?.email || firebaseUser?.email));
  const [emailVerifiedState, setEmailVerifiedState] = useState<boolean>(false);
  useEffect(() => {
    setEmailVerifiedState(Boolean(firebaseUser?.emailVerified));
  }, [firebaseUser]);
  const emailVerified: boolean = emailVerifiedState || Boolean(firebaseUser?.emailVerified);

  const canAccess = (feature: FeatureKey, requiredPlan?: UserPlan): boolean => {
    if (isSuperAdmin && !adminPreviewPlan) return true;
    return checkFeatureAccess(userPlan, feature, requiredPlan);
  };

  return (
    <AuthContext.Provider value={{
      user,
      firebaseUser,
      loading,
      userPlan,
      userRole,
      isSuperAdmin,
      emailVerified,
      loginWithEmail,
      registerWithEmail,
      loginWithGoogle,
      sendVerificationEmail,
      refreshEmailVerification,
      updateUserPlan,
      refreshSubscriptionStatus,
      signOutUser,
      canAccess
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
