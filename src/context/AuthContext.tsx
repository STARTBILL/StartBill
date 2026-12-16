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
import { UserPlan, UserRole, FeatureKey, checkFeatureAccess, normalizeUserPlan } from '../lib/planAccess';
import { isSuperAdminEmail } from '../lib/authSecurity';
import { isRegionEnabled, resolveActiveRegion } from '../config/featureFlags';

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
  signOutUser: async () => {},
  canAccess: () => true,
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [adminPreviewPlan, setAdminPreviewPlan] = useState<UserPlan | null>(null);
  const adminPreviewPlanRef = useRef<UserPlan | null>(null);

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
      setFirebaseUser(fbUser);

      if (fbUser) {
        const userDocRef = doc(db, 'users', fbUser.uid);

        // Realtime listener for user profile doc in Firestore
        unsubscribeDoc = onSnapshot(userDocRef, async (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            const effectiveEmail = fbUser.email || data.email || null;
            const isSuper = isSuperAdminEmail(effectiveEmail);
            const userRole: UserRole = isSuper ? 'admin' : ((data.role as UserRole) || 'user');
            let resolvedPlan: UserPlan = normalizeUserPlan(data.plan);

            // Fallback to active subscription doc if users/{uid}.plan is missing or still 'free'
            if (!isSuper && resolvedPlan === 'free') {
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

            const userPlanValue: UserPlan = isSuper
              ? (adminPreviewPlanRef.current || 'enterprise')
              : resolvedPlan;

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
              stripeCustomerId: typeof data.stripeCustomerId === 'string' ? data.stripeCustomerId : undefined,
              stripeSubscriptionId: typeof data.stripeSubscriptionId === 'string' ? data.stripeSubscriptionId : undefined,
              lastVerifiedStripeSessionId: typeof data.lastVerifiedStripeSessionId === 'string' ? data.lastVerifiedStripeSessionId : undefined,
              dismissedNotificationIds: Array.isArray(data.dismissedNotificationIds) ? data.dismissedNotificationIds : [],
              readNotificationIds: Array.isArray(data.readNotificationIds) ? data.readNotificationIds : []
            });
          } else {
            // Default user profile if document doesn't exist yet
            const effectiveEmail = fbUser.email;
            const isSuper = isSuperAdminEmail(effectiveEmail);
            setUser({
              uid: fbUser.uid,
              email: effectiveEmail,
              plan: isSuper ? (adminPreviewPlanRef.current || 'enterprise') : 'free',
              role: isSuper ? 'admin' : 'user',
              fullName: fbUser.displayName || (isSuper ? 'Super Administrateur StartBill' : undefined),
              isAnonymous: fbUser.isAnonymous,
              isSuperAdmin: isSuper
            });
          }
          setLoading(false);
        }, (err) => {
          console.warn("AuthContext doc listener warning:", err);
          const effectiveEmail = fbUser.email;
          const isSuper = isSuperAdminEmail(effectiveEmail);
          setUser({
            uid: fbUser.uid,
            email: effectiveEmail,
            plan: isSuper ? (adminPreviewPlanRef.current || 'enterprise') : 'free',
            role: isSuper ? 'admin' : 'user',
            isAnonymous: fbUser.isAnonymous,
            isSuperAdmin: isSuper
          });
          setLoading(false);
        });
      } else {
        if (unsubscribeDoc) {
          unsubscribeDoc();
          unsubscribeDoc = null;
        }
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
      stripeProof?.stripeSessionId && /^cs_(test|live)_[A-Za-z0-9_]{8,200}$/.test(stripeProof.stripeSessionId)
    );

    if ((safePlan === 'start' || safePlan === 'pro' || safePlan === 'enterprise') && !isAdminActor && !hasValidStripeProof) {
      throw new Error('Un paiement Stripe vérifié est requis pour activer ce forfait.');
    }

    if (isAdminActor) {
      const nextPreview = safePlan === 'enterprise' ? null : safePlan;
      adminPreviewPlanRef.current = nextPreview;
      setAdminPreviewPlan(nextPreview);
    }

    try {
      localStorage.setItem('startbill_user_plan', safePlan);
      localStorage.setItem('startbill_is_pro', safePlan === 'pro' || safePlan === 'enterprise' ? 'true' : 'false');
    } catch {}

    setUser(prev => prev ? {
      ...prev,
      plan: safePlan,
      ...(stripeProof?.stripeCustomerId ? { stripeCustomerId: stripeProof.stripeCustomerId } : {}),
      ...(stripeProof?.stripeSubscriptionId ? { stripeSubscriptionId: stripeProof.stripeSubscriptionId } : {}),
      ...(stripeProof?.stripeSessionId ? { lastVerifiedStripeSessionId: stripeProof.stripeSessionId } : {}),
    } : null);

    // If Super Admin is previewing a plan locally without Stripe checkout, avoid overwriting their Firestore account plan
    if (isAdminActor && !hasValidStripeProof) return;

    const targetUid = firebaseUser?.uid;
    if (!targetUid) return;

    try {
      const userDocRef = doc(db, 'users', targetUid);
      await setDoc(userDocRef, {
        plan: safePlan,
        ...(stripeProof?.stripeCustomerId ? { stripeCustomerId: stripeProof.stripeCustomerId } : {}),
        ...(stripeProof?.stripeSubscriptionId ? { stripeSubscriptionId: stripeProof.stripeSubscriptionId } : {}),
        ...(stripeProof?.stripeSessionId ? { lastVerifiedStripeSessionId: stripeProof.stripeSessionId } : {}),
        updatedAt: new Date().toISOString()
      }, { merge: true });

      const subId = `sub_${targetUid}`;
      await setDoc(doc(db, 'subscriptions', subId), {
        id: subId,
        userId: targetUid,
        userEmail: user?.email || firebaseUser?.email || '',
        plan: safePlan,
        status: safePlan === 'free' ? 'canceled' : 'active',
        ...(stripeProof?.stripeCustomerId ? { stripeCustomerId: stripeProof.stripeCustomerId } : {}),
        ...(stripeProof?.stripeSubscriptionId ? { stripeSubscriptionId: stripeProof.stripeSubscriptionId } : {}),
        ...(stripeProof?.stripeSessionId ? { lastVerifiedStripeSessionId: stripeProof.stripeSessionId } : {}),
        updatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (error) {
      console.warn("Notice updating user plan in Firestore:", error);
    }
  };

  const signOutUser = async () => {
    await signOut(auth);
    adminPreviewPlanRef.current = null;
    setAdminPreviewPlan(null);
    try {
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
      signOutUser,
      canAccess
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
