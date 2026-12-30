/**
 * Stripe Client Integration Service
 * Communicates with backend endpoints (/api/stripe/*) configured with Restricted Keys
 * and Access Policies (https://docs.stripe.com/keys#access-policies).
 */
import { getAuthHeaders } from './authHeaders';
import { isSafeStripeRedirectUrl } from './inputSecurity';
import { apiUrl } from './apiBase';
import type { SubscriptionPolicyEvaluation } from './subscriptionPolicy';

export interface StripeConfigResponse {
  publishableKey: string;
  isConfigured: boolean;
  keyType: 'restricted' | 'standard' | 'org' | 'none';
  mode?: 'live' | 'test' | 'none';
  keyPrefix?: string;
  isLive: boolean;
  hasWebhookSecret: boolean;
  modeMismatch?: boolean;
  accessPolicyCompliant: boolean;
  documentation: string;
}

export interface StripePermissionDiagnostic {
  resource: string;
  category: string;
  requiredPermission: 'Write' | 'Read' | 'None';
  status: 'granted' | 'denied' | 'skipped' | 'unknown';
  message: string;
  details?: string;
}

export interface StripePolicyVerificationResult {
  success: boolean;
  isConfigured: boolean;
  keyType: 'restricted' | 'standard' | 'org' | 'none';
  mode?: 'live' | 'test' | 'none';
  isLive: boolean;
  modeMismatch?: boolean;
  accessPolicyBlocked?: boolean;
  complianceScore: number; // 0 to 100
  accessPolicyCompliant: boolean;
  message: string;
  diagnostics: StripePermissionDiagnostic[];
  recommendations: string[];
  requiredPermissions?: Array<{
    resource: string;
    permission: 'Write' | 'Read' | 'None';
    note: string;
  }>;
  testedAt: string;
  documentationUrl: string;
}

export interface StripeAdminKeyUpdate {
  restrictedKey?: string;
  publishableKey?: string;
  webhookSecret?: string;
}

export interface CheckoutSessionParams {
  planId: 'start' | 'pro';
  interval?: 'monthly' | 'yearly';
  userEmail?: string;
  userId?: string;
  region?: string;
}

export const STRIPE_ACCESS_POLICY_SPEC = [
  {
    resource: 'Customers (Clients)',
    apiEndpoint: '/v1/customers',
    recommended: 'Écriture (Write) — inclut Lecture',
    description: 'Créer, lire et mettre à jour la fiche client Stripe associée au compte StartBill.',
    riskIfOmitted: 'Impossible d’associer les clients et abonnements récurrents.'
  },
  {
    resource: 'Checkout Sessions',
    apiEndpoint: '/v1/checkout/sessions',
    recommended: 'Écriture (Write) — inclut Lecture',
    description: 'Créer et vérifier côté serveur les sessions de paiement d’abonnements et factures.',
    riskIfOmitted: 'Échec de redirection ou de validation des paiements Stripe.'
  },
  {
    resource: 'Subscriptions (Abonnements)',
    apiEndpoint: '/v1/subscriptions',
    recommended: 'Écriture (Write) — ou Lecture seule',
    description: 'Lire, synchroniser, annuler en fin de période et clôturer l’ancien forfait Start lors d’une mise à niveau vers Pro.',
    riskIfOmitted: 'Synchronisation incomplète des renouvellements et annulations automatiques.'
  },
  {
    resource: 'Coupons (Remises ponctuelles)',
    apiEndpoint: '/v1/coupons',
    recommended: 'Écriture (Write)',
    description: 'Appliquer automatiquement le crédit de différence (Pro − Start) lors d’une mise à niveau dans les 14 premiers jours.',
    riskIfOmitted: 'La mise à niveau Start → Pro à la différence est bloquée par sécurité pour éviter toute surfacturation.'
  },
  {
    resource: 'Customer Portal (Portail Client)',
    apiEndpoint: '/v1/billing_portal/sessions',
    recommended: 'Écriture (Write)',
    description: 'Permettre aux abonnés de gérer leurs cartes et factures en libre-service.',
    riskIfOmitted: 'Impossible d’ouvrir le portail client Stripe.'
  },
  {
    resource: 'Invoices & Webhook Endpoints',
    apiEndpoint: '/v1/invoices, /v1/webhook_endpoints',
    recommended: 'Aucun (None)',
    description: 'Non appelés par le serveur. Les événements webhook sont vérifiés localement avec STRIPE_WEBHOOK_SECRET (whsec_...).',
    riskIfOmitted: 'Principe du moindre privilège respecté sans impact fonctionnel.'
  },
  {
    resource: 'Autorisations à risque élevé',
    apiEndpoint: 'Payouts, Transfers, Issuing, Connect, IAM, Identity',
    recommended: 'Aucun (None — Bloqué)',
    description: 'Aucune clé StartBill ne doit pouvoir déplacer des fonds, émettre des cartes, gérer l’IAM ou lire des données KYC.',
    riskIfOmitted: 'Protection essentielle contre tout mouvement de fonds non autorisé.'
  }
];

export async function getStripeConfig(): Promise<StripeConfigResponse> {
  try {
    const res = await fetch(apiUrl('/api/stripe/config'));
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    return {
      publishableKey: '',
      isConfigured: false,
      keyType: 'none',
      mode: 'none',
      isLive: false,
      hasWebhookSecret: false,
      modeMismatch: false,
      accessPolicyCompliant: false,
      documentation: 'https://docs.stripe.com/keys#access-policies'
    };
  }
}

/**
 * Runs active diagnostic verification of Stripe Access Policies
 */
export async function verifyStripeAccessPolicies(candidateKey?: string): Promise<StripePolicyVerificationResult> {
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(apiUrl('/api/stripe/verify-access-policies'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ candidateKey }),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        success: false,
        isConfigured: false,
        keyType: 'none',
        mode: 'none',
        isLive: false,
        complianceScore: 0,
        accessPolicyCompliant: false,
        message: data?.error || data?.message || `Erreur HTTP ${res.status} lors du test Stripe.`,
        diagnostics: [],
        recommendations: [],
        testedAt: new Date().toISOString(),
        documentationUrl: 'https://docs.stripe.com/keys#access-policies',
      };
    }
    return data;
  } catch (err: any) {
    return {
      success: false,
      isConfigured: false,
      keyType: 'none',
      mode: 'none',
      isLive: false,
      complianceScore: 0,
      accessPolicyCompliant: false,
      message: `Erreur de connexion lors du test : ${err.message}`,
      diagnostics: [],
      recommendations: [
        'Assurez-vous que le serveur StartBill est démarré et que la clé Stripe est renseignée.',
        'Consultez https://docs.stripe.com/keys#access-policies pour configurer une clé restreinte.'
      ],
      testedAt: new Date().toISOString(),
      documentationUrl: 'https://docs.stripe.com/keys#access-policies'
    };
  }
}

/**
 * Super Admin updates Stripe Keys in server memory for verification
 * (persistent storage must be configured in Settings -> Secrets)
 */
export async function updateStripeAdminKeys(keys: StripeAdminKeyUpdate): Promise<{
  success: boolean;
  message: string;
  config?: StripeConfigResponse;
}> {
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(apiUrl('/api/stripe/admin/update-keys'), {
      method: 'POST',
      headers,
      body: JSON.stringify(keys),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        success: false,
        message: data?.message || data?.error || `Erreur HTTP ${res.status}.`,
      };
    }
    return data;
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'Impossible de mettre à jour les clés Stripe.',
    };
  }
}

/**
 * Test checkout session generation directly from Admin
 */
export async function testCreateDemoCheckout(): Promise<{
  success: boolean;
  url?: string;
  sessionId?: string;
  error?: string;
}> {
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(apiUrl('/api/stripe/create-checkout-session'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        planId: 'start',
        interval: 'monthly',
        region: 'canada'
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data.message || data.error };
    }
    return { success: true, url: data.url, sessionId: data.sessionId };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function startStripeCheckout(params: CheckoutSessionParams): Promise<{
  success: boolean;
  url?: string;
  error?: string;
  isMockMode?: boolean;
}> {
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(apiUrl('/api/stripe/create-checkout-session'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });

    const data = await res.json();

    if (!res.ok) {
      return {
        success: false,
        error: data.message || data.error || 'Erreur lors de la création de la session Stripe.',
        isMockMode: data.isMockMode,
      };
    }

    if (data.url && isSafeStripeRedirectUrl(data.url)) {
      window.location.href = data.url;
      return { success: true, url: data.url };
    }

    return {
      success: false,
      error: data.url ? 'URL de redirection Stripe non autorisée.' : 'URL de session Stripe introuvable.',
    };
  } catch (err: any) {
    console.error('[Stripe Client] Checkout error:', err);
    return {
      success: false,
      error: err.message || 'Impossible de joindre le serveur de paiement Stripe.',
    };
  }
}

export interface StripeSubscriptionStatus {
  success: boolean;
  isActive: boolean;
  plan: 'free' | 'start' | 'pro';
  status: 'active' | 'trialing' | 'past_due' | 'canceled' | 'inactive';
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  stripePriceId: string | null;
  planInterval: 'monthly' | 'yearly' | null;
  startedAt?: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  lastVerifiedStripeSessionId?: string | null;
  source: 'webhook' | 'stripe_api' | 'firestore' | 'none';
  updatedAt: string | null;
  policy?: SubscriptionPolicyEvaluation | null;
  error?: string;
}

export interface CancelSubscriptionResult {
  success: boolean;
  cancelAtPeriodEnd?: boolean;
  currentPeriodEnd?: string | null;
  refundEligible?: boolean;
  refundStatus?: 'none' | 'refunded' | 'pending_manual_review';
  stripeRefundId?: string | null;
  cutoffAt?: string | null;
  fallbackToPortal?: boolean;
  code?: string;
  message?: string;
  error?: string;
}

export async function cancelStripeSubscription(params?: {
  requestRefund?: boolean;
  reason?: string;
}): Promise<CancelSubscriptionResult> {
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(apiUrl('/api/stripe/cancel-subscription'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        requestRefund: Boolean(params?.requestRefund),
        reason: params?.reason || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        refundEligible: data?.refundEligible,
        cutoffAt: data?.cutoffAt,
        fallbackToPortal: data?.fallbackToPortal,
        error: data?.error || 'Impossible d’annuler l’abonnement pour le moment.',
      };
    }
    return data as CancelSubscriptionResult;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Erreur de connexion lors de l’annulation.',
    };
  }
}

export async function fetchSubscriptionStatus(forceRefresh = false): Promise<StripeSubscriptionStatus | null> {
  try {
    const headers = await getAuthHeaders();
    const path = forceRefresh
      ? '/api/stripe/subscription-status?refresh=true'
      : '/api/stripe/subscription-status';
    const res = await fetch(apiUrl(path), {
      method: 'GET',
      headers,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data as StripeSubscriptionStatus;
  } catch {
    return null;
  }
}

export async function openBillingPortal(customerId?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const body = customerId && customerId.trim() ? { customerId: customerId.trim() } : {};
    const res = await fetch(apiUrl('/api/stripe/create-portal-session'), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data.error || 'Impossible d’ouvrir le portail de facturation Stripe.' };
    }
    if (data.url && isSafeStripeRedirectUrl(data.url)) {
      window.location.href = data.url;
      return { success: true };
    }
    return { success: false, error: data.error || 'URL portail client invalide ou refusée.' };
  } catch (err: any) {
    return { success: false, error: err.message || 'Impossible de joindre le portail de facturation Stripe.' };
  }
}

export async function createInvoiceOnlinePayment(params: {
  invoiceId: string;
  clientName: string;
  clientEmail?: string;
  totalAmount: number;
  currency?: string;
}): Promise<{ success: boolean; url?: string; error?: string }> {
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(apiUrl('/api/stripe/create-invoice-payment'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });

    const data = await res.json();
    if (data.url && isSafeStripeRedirectUrl(data.url)) {
      return { success: true, url: data.url };
    }
    return { success: false, error: data.error || 'Erreur génération lien Stripe' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export interface VerifiedCheckoutResult {
  verified: boolean;
  alreadyCredited?: boolean;
  mode?: 'subscription' | 'payment';
  planId?: 'start' | 'pro';
  status?: 'active' | 'trialing' | 'past_due' | 'canceled' | 'inactive';
  planInterval?: 'monthly' | 'yearly';
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  invoiceId?: string;
  amountPaid?: number;
  currency?: string;
  customerId?: string;
  subscriptionId?: string;
  sessionId?: string;
  error?: string;
}

export async function verifyStripeCheckoutSession(sessionId: string): Promise<VerifiedCheckoutResult> {
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(apiUrl('/api/stripe/verify-checkout-session'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ sessionId }),
    });
    const data = await res.json();
    if (!res.ok || !data?.verified) {
      return {
        verified: false,
        error: data?.error || 'Impossible de vérifier le paiement Stripe.',
      };
    }
    return data as VerifiedCheckoutResult;
  } catch (err: any) {
    return {
      verified: false,
      error: err?.message || 'Erreur lors de la vérification du paiement Stripe.',
    };
  }
}
