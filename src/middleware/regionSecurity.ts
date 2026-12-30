import { Request, Response, NextFunction } from 'express';
import { doc, getDoc, Firestore } from 'firebase/firestore';
import { FEATURE_FLAGS, resolveActiveRegion } from '../config/featureFlags';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthenticatedRegionRequest extends Request {
  authUser?: VerifiedFirebaseUser;
  userRegion?: 'canada' | 'afrique' | 'haiti';
  userId?: string;
}

/**
 * Middleware de sécurité backend : RÈGLE D'OR DE CLOISONNEMENT STRICT DES DONNÉES (Strict Data Isolation)
 *
 * 1. Utilise exclusivement l'UID authentifié et vérifié par jeton Firebase (`req.authUser.uid`).
 * 2. Ne fait jamais confiance aux en-têtes ou paramètres falsifiables (`x-user-id`, `query.userId`, `body.userId`).
 * 3. Vérifie dans Firestore (`users/{uid}`) la région irréversible choisie à l'inscription.
 * 4. Rejette (403 Forbidden) toute tentative de ciblage d'une autre région.
 */
const USER_REGION_CACHE_TTL_MS = 30_000;
const MAX_REGION_CACHE_ENTRIES = 2000;
const userRegionCache = new Map<string, { region?: 'canada' | 'afrique' | 'haiti'; role?: string; cachedAt: number }>();

export function createRegionIsolationMiddleware(db: Firestore | null) {
  return async (req: AuthenticatedRegionRequest, res: Response, next: NextFunction): Promise<void> => {
    if (
      req.path.startsWith('/api/stripe/webhook') ||
      req.path.startsWith('/api/stripe/config') ||
      req.path.startsWith('/api/domain-config')
    ) {
      next();
      return;
    }

    try {
      const verifiedUid = req.authUser?.uid;
      const verifiedEmail = (req.authUser?.email || '').toLowerCase();
      const requestedRegion = (req.query.region || req.body?.region) as string | undefined;

      if (verifiedUid && db) {
        req.userId = verifiedUid;
        const now = Date.now();
        let cachedEntry = userRegionCache.get(verifiedUid);
        if (cachedEntry && now - cachedEntry.cachedAt > USER_REGION_CACHE_TTL_MS) {
          userRegionCache.delete(verifiedUid);
          cachedEntry = undefined;
        }

        let registeredRegion: 'canada' | 'afrique' | 'haiti' | undefined;
        let userRole: string | undefined;
        let hasUserRecord = false;

        if (cachedEntry) {
          registeredRegion = cachedEntry.region;
          userRole = cachedEntry.role;
          hasUserRecord = true;
        } else {
          const userRef = doc(db, 'users', verifiedUid);
          const userSnap = await getDoc(userRef);
          if (userSnap.exists()) {
            const userData = userSnap.data();
            registeredRegion = userData.region as 'canada' | 'afrique' | 'haiti' | undefined;
            userRole = typeof userData.role === 'string' ? userData.role : undefined;
            hasUserRecord = true;
            userRegionCache.set(verifiedUid, { region: registeredRegion, role: userRole, cachedAt: now });
            if (userRegionCache.size > MAX_REGION_CACHE_ENTRIES) {
              const oldestKey = userRegionCache.keys().next().value;
              if (oldestKey) userRegionCache.delete(oldestKey);
            }
          }
        }

        if (hasUserRecord) {
          const isSuperAdmin =
            req.authUser?.emailVerified === true && (
              verifiedEmail === 'contact@startbill.ca' ||
              verifiedEmail === 'contact.startbill@gmail.com' ||
              verifiedEmail === 'admin.canada@startbill.com' ||
              userRole === 'admin'
            );

          if (isSuperAdmin) {
            req.userRegion = resolveActiveRegion((requestedRegion as any) || registeredRegion);
            next();
            return;
          }

          if (registeredRegion && requestedRegion && requestedRegion !== registeredRegion) {
            console.warn(
              `[SECURITY 403] Violation de cloisonnement détectée pour ${verifiedUid}: "${requestedRegion}" vs "${registeredRegion}"`
            );
            res.status(403).json({
              error: 'Forbidden (403) : Violation du cloisonnement strict des données.',
              message: `Sécurité StartBill : Votre compte est strictement rattaché à la zone "${registeredRegion}". Vous ne pouvez pas accéder aux données d'une autre région.`,
              registeredRegion,
            });
            return;
          }

          const effectiveRegion = FEATURE_FLAGS.MULTI_REGION_ENABLED
            ? resolveActiveRegion(registeredRegion)
            : resolveActiveRegion(registeredRegion);
          req.userRegion = effectiveRegion;
          if (req.body && typeof req.body === 'object') {
            req.body.region = effectiveRegion;
          }
        }
      }

      next();
    } catch (err: any) {
      console.error('[RegionIsolationMiddleware Error]:', err);
      next();
    }
  };
}
