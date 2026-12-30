import { Response, NextFunction } from 'express';
import { AuthenticatedRegionRequest } from './regionSecurity';
import { ACTIVE_SUBSCRIPTION_STATUSES } from '../../config/plans.js';

export type SubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'canceled' | 'inactive';
export type SubscriptionPlanId = 'free' | 'start' | 'pro';

export interface AuthoritativeSubscriptionRecord {
  userId: string;
  userEmail?: string;
  plan: SubscriptionPlanId;
  status: SubscriptionStatus;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  stripePriceId?: string;
  planInterval?: 'monthly' | 'yearly';
  startedAt?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  lastVerifiedStripeSessionId?: string;
  source: 'webhook' | 'stripe_api' | 'firestore' | 'none';
  updatedAt: string;
}

const PLAN_RANK: Record<SubscriptionPlanId, number> = {
  free: 0,
  start: 1,
  pro: 2,
};

/**
 * Source de vérité unique : un abonnement donne accès aux routes premium
 * UNIQUEMENT lorsque son statut vérifié par webhook/Stripe est "active" ou "trialing".
 */
export function hasActiveSubscriptionStatus(status?: string | null): boolean {
  if (!status || typeof status !== 'string') return false;
  return ACTIVE_SUBSCRIPTION_STATUSES.includes(status.trim().toLowerCase());
}

export function meetsRequiredPlan(
  currentPlan: SubscriptionPlanId,
  requiredPlan?: SubscriptionPlanId
): boolean {
  if (!requiredPlan || requiredPlan === 'free') return true;
  return (PLAN_RANK[currentPlan] ?? 0) >= (PLAN_RANK[requiredPlan] ?? 1);
}

/**
 * Middleware Express de protection des routes premium.
 * Interroge la source de vérité serveur (webhooks Stripe + Stripe API / Firestore),
 * et ne fait JAMAIS confiance au plan ou au statut transmis par le client.
 */
export function createRequireActiveSubscription(
  resolveSubscription: (userId: string, verifiedEmail?: string) => Promise<AuthoritativeSubscriptionRecord | null>,
  options?: { minPlan?: 'start' | 'pro'; allowAdminEmails?: string[] }
) {
  const minPlan = options?.minPlan || 'start';
  const adminEmails = (options?.allowAdminEmails || []).map((e) => e.toLowerCase().trim());

  return async (req: AuthenticatedRegionRequest, res: Response, next: NextFunction): Promise<void> => {
    const uid = req.authUser?.uid;
    const email = (req.authUser?.email || '').toLowerCase().trim();

    if (!uid) {
      res.status(401).json({
        success: false,
        error: 'Authentification requise pour accéder à cette fonctionnalité premium.',
      });
      return;
    }

    // Les administrateurs vérifiés (courriel confirmé) conservent l'accès de supervision
    if (req.authUser?.emailVerified === true && email && adminEmails.includes(email)) {
      next();
      return;
    }

    try {
      const sub = await resolveSubscription(uid, email || undefined);
      const isStatusActive = Boolean(sub && hasActiveSubscriptionStatus(sub.status));
      const isPlanSufficient = Boolean(sub && meetsRequiredPlan(sub.plan, minPlan));

      if (!isStatusActive || !isPlanSufficient) {
        const message = !sub || sub.status === 'inactive' || sub.status === 'canceled'
          ? 'Aucun abonnement actif trouvé. Souscrivez à un forfait StartBill pour débloquer cette fonctionnalité.'
          : sub.status === 'past_due'
            ? 'Votre paiement d’abonnement est en retard (past_due). Veuillez mettre à jour votre moyen de paiement depuis votre espace Abonnement.'
            : `Cette fonctionnalité nécessite le forfait ${minPlan.toUpperCase()} ou supérieur.`;

        res.status(402).json({
          success: false,
          code: 'SUBSCRIPTION_REQUIRED',
          requiredPlan: minPlan,
          currentPlan: sub?.plan || 'free',
          subscriptionStatus: sub?.status || 'inactive',
          error: message,
        });
        return;
      }

      // Attache l'abonnement vérifié côté serveur à la requête pour les handlers suivants
      (req as any).activeSubscription = sub;
      next();
    } catch (err: any) {
      console.error('[SubscriptionGuard] Verification error:', err?.message || err);
      res.status(503).json({
        success: false,
        error: 'Impossible de vérifier votre abonnement pour le moment. Veuillez réessayer.',
      });
    }
  };
}
