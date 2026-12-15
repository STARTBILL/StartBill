import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import Stripe from 'stripe';
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';
import fs from 'fs';
import { initializeApp as initializeAdminApp, getApps as getAdminApps, getApp as getAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth, Auth as AdminAuth } from 'firebase-admin/auth';
import { createRegionIsolationMiddleware, AuthenticatedRegionRequest } from './src/middleware/regionSecurity';
import { resolveActiveRegion } from './src/config/featureFlags';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

// Initialize Firebase Client SDK (for public/webhook Firestore ops) & Firebase Admin Auth (verifyIdToken only - zero IAM needed)
let db: any = null;
let adminAuth: AdminAuth | null = null;
try {
  const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
  let projectId = (process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  if (fs.existsSync(firebaseConfigPath)) {
    const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    if (firebaseConfig?.projectId && firebaseConfig.projectId !== 'remixed-project-id') {
      projectId = firebaseConfig.projectId;
      const fbApp = initializeApp(firebaseConfig, 'stripe-server-app');
      db = getFirestore(fbApp, firebaseConfig.firestoreDatabaseId);
      console.log('[Stripe Server] Connected to Firestore database for subscription sync.');
    }
  }
  if (projectId) {
    const adminApp = getAdminApps().length ? getAdminApp() : initializeAdminApp({ projectId });
    adminAuth = getAdminAuth(adminApp);
    console.log(`[Auth Server] Firebase ID token verifier initialized for project "${projectId}".`);
  }
} catch (err: any) {
  console.warn('[Server] Firebase init warning:', err.message);
}

// Determine Stripe API Key: Prioritize Restricted Key (rk_...) per docs.stripe.com/keys#access-policies
let stripeApiKey = (process.env.STRIPE_RESTRICTED_KEY || process.env.STRIPE_SECRET_KEY || '').trim();
let stripePublishableKey = (process.env.VITE_STRIPE_PUBLISHABLE_KEY || process.env.STRIPE_PUBLISHABLE_KEY || '').trim();
let stripeWebhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();

let stripe: Stripe | null = null;

function initStripeClient(apiKey: string) {
  if (apiKey) {
    stripe = new Stripe(apiKey, {
      apiVersion: '2025-02-24.acacia' as any,
      timeout: 10_000,
      maxNetworkRetries: 1,
      appInfo: {
        name: 'StartBill SaaS',
        version: '1.0.0',
      },
    });
    const keyType = apiKey.startsWith('rk_') ? 'Restricted Key (Access Policy Protected)' : 'Standard Secret Key';
    console.log(`[Stripe Server] Initialized with ${keyType}`);
  } else {
    stripe = null;
    console.warn('[Stripe Server] No Stripe Secret/Restricted Key configured.');
  }
}

initStripeClient(stripeApiKey);

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 10) return key.slice(0, 3) + '...';
  const prefix = key.slice(0, 7);
  const suffix = key.slice(-4);
  return `${prefix}...${suffix}`;
}

// Bounded idempotency & server-verified Stripe billing caches
const WEBHOOK_EVENT_TTL_MS = 24 * 60 * 60 * 1000;
const processedWebhookEvents = new Map<string, number>();
const verifiedSessionClaims = new Map<string, {
  uid: string;
  mode: string;
  planId?: 'start' | 'pro';
  invoiceId?: string;
  customerId?: string;
  subscriptionId?: string;
  amountPaid?: number;
  currency?: string;
  processedAt: number;
}>();
const customerToUserMap = new Map<string, string>();
const userToCustomerMap = new Map<string, string>();

function pruneBoundedMap<V>(map: Map<string, V>, maxEntries: number, getTimestamp: (v: V) => number, ttlMs: number) {
  const now = Date.now();
  if (map.size > maxEntries) {
    for (const [k, v] of map.entries()) {
      if (now - getTimestamp(v) > ttlMs) {
        map.delete(k);
      }
    }
    while (map.size > maxEntries) {
      const oldestKey = map.keys().next().value;
      if (!oldestKey) break;
      map.delete(oldestKey);
    }
  }
}

async function resolveUserIdFromStripeCustomer(customerId: string, metadataUserId?: string): Promise<string | undefined> {
  if (metadataUserId && /^[a-zA-Z0-9_-]{1,128}$/.test(metadataUserId)) {
    return metadataUserId;
  }
  const mapped = customerToUserMap.get(customerId);
  if (mapped) return mapped;
  if (stripe && customerId) {
    try {
      const customer = await stripe.customers.retrieve(customerId);
      if (customer && !customer.deleted) {
        const activeCustomer = customer as Stripe.Customer;
        const metaUid = activeCustomer.metadata?.userId;
        if (metaUid && /^[a-zA-Z0-9_-]{1,128}$/.test(metaUid)) {
          customerToUserMap.set(customerId, metaUid);
          return metaUid;
        }
      }
    } catch {}
  }
  return undefined;
}

async function syncSubscriptionToFirestoreSafe(params: {
  userId: string;
  plan: 'free' | 'start' | 'pro';
  status: 'active' | 'trialing' | 'past_due' | 'canceled' | 'inactive';
  customerId?: string;
  subscriptionId?: string;
  userEmail?: string;
  sessionId?: string;
}) {
  if (!db) return;
  try {
    await setDoc(doc(db, 'users', params.userId), {
      plan: params.plan,
      ...(params.customerId ? { stripeCustomerId: params.customerId } : {}),
      ...(params.subscriptionId ? { stripeSubscriptionId: params.subscriptionId } : {}),
      ...(params.sessionId ? { lastVerifiedStripeSessionId: params.sessionId } : {}),
      updatedAt: new Date().toISOString(),
    }, { merge: true });

    const subId = `sub_${params.userId}`;
    await setDoc(doc(db, 'subscriptions', subId), {
      id: subId,
      userId: params.userId,
      ...(params.userEmail ? { userEmail: params.userEmail } : {}),
      plan: params.plan,
      status: params.status,
      ...(params.customerId ? { stripeCustomerId: params.customerId } : {}),
      ...(params.subscriptionId ? { stripeSubscriptionId: params.subscriptionId } : {}),
      ...(params.sessionId ? { lastVerifiedStripeSessionId: params.sessionId } : {}),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  } catch (err: any) {
    console.warn('[Stripe Server] Firestore subscription sync skipped (rules/IAM):', err?.message || err);
  }
}

// Bounded rate limiting helper (defined early so webhook + global API limiters can share it)
const rateLimitBuckets = new Map<string, number[]>();
function createRateLimiter(
  bucketName: string,
  maxRequests: number,
  windowMs: number,
  keyBy: 'actor' | 'ip' = 'actor'
) {
  return (req: AuthenticatedRegionRequest, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const clientIp =
      req.ip ||
      req.socket.remoteAddress ||
      'unknown';
    const actorPart = keyBy === 'ip' ? clientIp : (req.authUser?.uid || clientIp);
    const actorKey = `${bucketName}:${actorPart}`;
    const timestamps = (rateLimitBuckets.get(actorKey) || []).filter((ts) => now - ts < windowMs);

    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        success: false,
        error: `Trop de requêtes effectuées. Veuillez patienter ${retryAfterSec} secondes avant de réessayer.`,
      });
      return;
    }

    timestamps.push(now);
    rateLimitBuckets.set(actorKey, timestamps);
    if (rateLimitBuckets.size > 5000) {
      for (const [k, vals] of rateLimitBuckets.entries()) {
        if (vals.every((ts) => now - ts >= windowMs)) rateLimitBuckets.delete(k);
      }
      while (rateLimitBuckets.size > 5000) {
        const oldestKey = rateLimitBuckets.keys().next().value;
        if (!oldestKey) break;
        rateLimitBuckets.delete(oldestKey);
      }
    }
    next();
  };
}

const globalApiRateLimiter = createRateLimiter('api_global', 120, 60_000, 'ip');
const publicConfigRateLimiter = createRateLimiter('public_config', 45, 60_000, 'ip');
const webhookRateLimiter = createRateLimiter('stripe_webhook', 120, 60_000, 'ip');
const adminRateLimiter = createRateLimiter('admin', 30, 60_000, 'actor');
const stripeRateLimiter = createRateLimiter('stripe', 20, 60_000, 'actor');

// -------------------------------------------------------------
// 1. STRIPE WEBHOOK (Raw body parser + Fail-Closed Signature & Replay Protection)
// -------------------------------------------------------------
app.post(
  '/api/stripe/webhook',
  webhookRateLimiter,
  express.raw({ type: 'application/json', limit: '256kb' }),
  async (req: Request, res: Response): Promise<void> => {
    if (!stripe) {
      res.status(503).json({ error: 'Stripe non initialisé sur le serveur.' });
      return;
    }

    if (!stripeWebhookSecret) {
      console.error('[Stripe Webhook] Rejected: STRIPE_WEBHOOK_SECRET is not configured.');
      res.status(503).json({ error: 'Secret webhook Stripe non configuré : vérification de signature obligatoire.' });
      return;
    }

    const sig = req.headers['stripe-signature'];
    if (typeof sig !== 'string' || !sig.trim()) {
      res.status(400).json({ error: 'En-tête stripe-signature manquant.' });
      return;
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.body, sig.trim(), stripeWebhookSecret);
    } catch (err: any) {
      console.error(`[Stripe Webhook] Signature verification failed: ${err.message}`);
      res.status(400).json({ error: `Webhook Signature Error: ${err.message}` });
      return;
    }

    // Replay protection (idempotency on verified event.id)
    if (processedWebhookEvents.has(event.id)) {
      res.json({ received: true, duplicate: true });
      return;
    }
    processedWebhookEvents.set(event.id, Date.now());
    pruneBoundedMap(processedWebhookEvents, 5000, (ts) => ts, WEBHOOK_EVENT_TTL_MS);

    console.log(`[Stripe Webhook] Verified event ${event.id}: ${event.type}`);

    try {
      switch (event.type) {
        case 'checkout.session.completed':
        case 'checkout.session.async_payment_succeeded': {
          const session = event.data.object as Stripe.Checkout.Session;
          if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') {
            console.log(`[Stripe Webhook] Session ${session.id} not yet paid (${session.payment_status}); awaiting async settlement.`);
            break;
          }

          const userId = session.client_reference_id || session.metadata?.userId;
          const customerId = typeof session.customer === 'string' ? session.customer : undefined;
          const subscriptionId = typeof session.subscription === 'string' ? session.subscription : undefined;

          if (userId && customerId) {
            customerToUserMap.set(customerId, userId);
            userToCustomerMap.set(userId, customerId);
          }

          if (session.mode === 'subscription') {
            const rawPlan = session.metadata?.planId;
            const planId: 'start' | 'pro' | null = rawPlan === 'pro' ? 'pro' : (rawPlan === 'start' ? 'start' : null);
            if (userId && planId) {
              verifiedSessionClaims.set(session.id, {
                uid: userId,
                mode: 'subscription',
                planId,
                customerId,
                subscriptionId,
                processedAt: Date.now(),
              });
              pruneBoundedMap(verifiedSessionClaims, 5000, (v) => v.processedAt, WEBHOOK_EVENT_TTL_MS);

              await syncSubscriptionToFirestoreSafe({
                userId,
                plan: planId,
                status: 'active',
                customerId,
                subscriptionId,
                userEmail: session.customer_details?.email || session.customer_email || undefined,
                sessionId: session.id,
              });
            }
          } else if (session.mode === 'payment' && session.metadata?.invoiceId && userId) {
            const safeInvId = session.metadata.invoiceId;
            verifiedSessionClaims.set(session.id, {
              uid: userId,
              mode: 'payment',
              invoiceId: safeInvId,
              customerId,
              amountPaid: typeof session.amount_total === 'number' ? session.amount_total : undefined,
              currency: session.currency || undefined,
              processedAt: Date.now(),
            });
            pruneBoundedMap(verifiedSessionClaims, 5000, (v) => v.processedAt, WEBHOOK_EVENT_TTL_MS);

            if (db && /^[a-zA-Z0-9_-]{1,128}$/.test(safeInvId)) {
              try {
                const invSnap = await getDoc(doc(db, 'invoices', safeInvId));
                if (invSnap.exists() && invSnap.data()?.userId === userId) {
                  await updateDoc(doc(db, 'invoices', safeInvId), {
                    status: 'Payée',
                    paymentStatus: 'paid',
                    paymentMethod: 'Stripe',
                    paymentDate: new Date().toISOString().split('T')[0],
                    remainingBalance: 0,
                    amountPaid: Number(invSnap.data()?.total ?? 0),
                    updatedAt: new Date().toISOString(),
                  });
                }
              } catch (invErr: any) {
                console.warn('[Stripe Webhook] Invoice sync skipped:', invErr?.message || invErr);
              }
            }
          }
          break;
        }

        case 'customer.subscription.updated': {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = typeof subscription.customer === 'string' ? subscription.customer : '';
          const userId = await resolveUserIdFromStripeCustomer(customerId, subscription.metadata?.userId);
          const rawPlan = subscription.metadata?.planId;
          const activePlan: 'start' | 'pro' = rawPlan === 'pro' ? 'pro' : 'start';

          let mappedStatus: 'active' | 'trialing' | 'past_due' | 'canceled' | 'inactive' = 'inactive';
          let effectivePlan: 'free' | 'start' | 'pro' = 'free';

          if (subscription.status === 'active' || subscription.status === 'trialing') {
            mappedStatus = subscription.status === 'trialing' ? 'trialing' : 'active';
            effectivePlan = activePlan;
          } else if (subscription.status === 'past_due') {
            mappedStatus = 'past_due';
            effectivePlan = activePlan;
          } else if (subscription.status === 'canceled' || subscription.status === 'unpaid' || subscription.status === 'incomplete_expired') {
            mappedStatus = 'canceled';
            effectivePlan = 'free';
          }

          if (userId) {
            if (customerId) {
              customerToUserMap.set(customerId, userId);
              userToCustomerMap.set(userId, customerId);
            }
            await syncSubscriptionToFirestoreSafe({
              userId,
              plan: effectivePlan,
              status: mappedStatus,
              customerId: customerId || undefined,
              subscriptionId: subscription.id,
            });
          }
          break;
        }

        case 'customer.subscription.deleted': {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = typeof subscription.customer === 'string' ? subscription.customer : '';
          const userId = await resolveUserIdFromStripeCustomer(customerId, subscription.metadata?.userId);
          if (userId) {
            await syncSubscriptionToFirestoreSafe({
              userId,
              plan: 'free',
              status: 'canceled',
              customerId: customerId || undefined,
              subscriptionId: subscription.id,
            });
          }
          break;
        }

        case 'invoice.payment_failed': {
          const stripeInvoice = event.data.object as Stripe.Invoice;
          const customerId = typeof stripeInvoice.customer === 'string' ? stripeInvoice.customer : '';
          const rawSub = (stripeInvoice as any).subscription ?? stripeInvoice.parent?.subscription_details?.subscription;
          const subscriptionId = typeof rawSub === 'string' ? rawSub : undefined;
          const userId = await resolveUserIdFromStripeCustomer(customerId);
          if (userId) {
            await syncSubscriptionToFirestoreSafe({
              userId,
              plan: 'free',
              status: 'past_due',
              customerId: customerId || undefined,
              subscriptionId,
            });
          }
          break;
        }

        default:
          console.log(`[Stripe Webhook] Ignored unhandled event type ${event.type}`);
      }

      res.json({ received: true });
    } catch (handlerErr: any) {
      processedWebhookEvents.delete(event.id);
      console.error('[Stripe Webhook] Handler error:', handlerErr);
      res.status(500).json({ error: 'Erreur lors du traitement du webhook Stripe.' });
    }
  }
);

// Standard JSON parser for API routes (tightened to 100kb against payload DoS)
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Global IP-level rate limit on /api before JWT verification / Firestore lookups
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/stripe/webhook') {
    next();
    return;
  }
  globalApiRateLimiter(req as AuthenticatedRegionRequest, res, next);
});

// CORS configuration to support the official domain startbill.ca (Hostinger) and dev environments
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  const allowedOrigins = [
    'https://startbill.ca',
    'https://www.startbill.ca',
    'http://startbill.ca',
    'http://www.startbill.ca',
    'http://localhost:3000',
    'http://localhost:5173',
  ];

  if (origin) {
    if (
      allowedOrigins.includes(origin) ||
      origin.endsWith('.startbill.ca') ||
      origin.endsWith('.run.app')
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// Endpoint de statut et configuration de domaine (Hostinger startbill.ca)
app.get('/api/domain-config', publicConfigRateLimiter, (_req: Request, res: Response) => {
  res.json({
    primaryDomain: 'startbill.ca',
    canonicalUrl: 'https://startbill.ca',
    hostingerConfigured: true,
    dnsProvider: 'hostinger',
    allowedOrigins: [
      'https://startbill.ca',
      'https://www.startbill.ca',
      'http://localhost:3000',
    ],
    firebaseAuthDomain: 'startbill-dev.firebaseapp.com',
    firebaseAuthAuthorizedDomains: [
      'startbill.ca',
      'www.startbill.ca',
      'startbill-dev.firebaseapp.com',
      'localhost',
    ],
    supportEmail: 'contact.startbill@gmail.com',
    status: 'configured',
  });
});

// -------------------------------------------------------------
// AUTHENTICATION, VERIFIED FIREBASE ID TOKEN & RATE LIMITING
// -------------------------------------------------------------
async function attachVerifiedFirebaseUser(
  req: AuthenticatedRegionRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || !adminAuth) {
    res.status(401).json({
      success: false,
      error: 'Jeton d’authentification invalide ou vérificateur indisponible.',
    });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.authUser = {
      uid: decoded.uid,
      email: (decoded.email || '').toLowerCase().trim(),
      emailVerified: Boolean(decoded.email_verified),
    };
    next();
  } catch (err: any) {
    res.status(401).json({
      success: false,
      error: 'Session expirée ou jeton Firebase invalide. Veuillez vous reconnecter.',
    });
  }
}

function requireFirebaseAuth(
  req: AuthenticatedRegionRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser?.uid) {
    res.status(401).json({
      success: false,
      error: 'Authentification requise. Veuillez vous connecter à votre compte.',
    });
    return;
  }
  next();
}

app.use('/api', attachVerifiedFirebaseUser);

// Middleware de sécurité : Cloisonnement strict des données inter-régions
app.use(createRegionIsolationMiddleware(db));

// -------------------------------------------------------------
// SÉCURITÉ BACKEND : RBAC & Protection des Routes Administration
// -------------------------------------------------------------
export const PRIMARY_ADMIN_EMAIL = 'contact.startbill@gmail.com';
export const CANADA_ADMIN_EMAIL = 'admin.canada@startbill.com';

export function adminRbacMiddleware(
  req: AuthenticatedRegionRequest,
  res: Response,
  next: NextFunction
): void {
  const verifiedEmail = (req.authUser?.email || '').toLowerCase().trim();
  const isAuthorized =
    Boolean(req.authUser?.uid) &&
    (verifiedEmail === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
      verifiedEmail === CANADA_ADMIN_EMAIL.toLowerCase());

  if (!isAuthorized) {
    res.status(403).json({
      success: false,
      statusCode: 403,
      error: '403 Forbidden: Accès refusé. Cette ressource est strictement réservée au compte administrateur authentifié.',
    });
    return;
  }

  next();
}

// Appliquer l'authentification, le RBAC et la limitation de débit sur toutes les routes d'administration
app.use('/api/admin', adminRateLimiter, requireFirebaseAuth, adminRbacMiddleware);
app.use('/api/stripe/admin', adminRateLimiter, requireFirebaseAuth, adminRbacMiddleware);

// Route de vérification de session Administrateur (RBAC)
app.get('/api/admin/verify', (req: AuthenticatedRegionRequest, res: Response) => {
  res.json({
    success: true,
    authorized: true,
    adminEmail: req.authUser?.email || PRIMARY_ADMIN_EMAIL,
    message: 'Accès Administrateur validé avec succès (RBAC).'
  });
});

// -------------------------------------------------------------
// 2. STRIPE CONFIG STATUS
// -------------------------------------------------------------
app.get('/api/stripe/config', publicConfigRateLimiter, (_req: Request, res: Response) => {
  const isConfigured = Boolean(stripeApiKey);
  const isRestricted = stripeApiKey.startsWith('rk_');
  const isLive = stripeApiKey.includes('_live_');

  res.json({
    publishableKey: stripePublishableKey,
    isConfigured,
    keyType: isRestricted ? 'restricted' : (isConfigured ? 'standard' : 'none'),
    keyPrefix: maskKey(stripeApiKey),
    isLive,
    hasWebhookSecret: Boolean(stripeWebhookSecret),
    accessPolicyCompliant: isRestricted,
    documentation: 'https://docs.stripe.com/keys#access-policies',
  });
});

// -------------------------------------------------------------
// 2.1 VERIFY STRIPE ACCESS POLICIES & DIAGNOSTIC AUDIT
// Conforme à https://docs.stripe.com/keys#access-policies
// -------------------------------------------------------------
app.post('/api/stripe/verify-access-policies', adminRateLimiter, requireFirebaseAuth, adminRbacMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const rawCandidateKey = req.body?.candidateKey;
    if (rawCandidateKey !== undefined && (typeof rawCandidateKey !== 'string' || rawCandidateKey.length > 256)) {
      res.status(400).json({ success: false, error: 'Format de clé candidate invalide.' });
      return;
    }
    const candidateKey = typeof rawCandidateKey === 'string' ? rawCandidateKey.trim() : '';
    if (candidateKey && !/^(rk|sk)_(live|test)_[A-Za-z0-9_]+$/.test(candidateKey)) {
      res.status(400).json({ success: false, error: 'La clé Stripe doit commencer par rk_ ou sk_.' });
      return;
    }
    const keyToTest = candidateKey || stripeApiKey;

    if (!keyToTest) {
      res.json({
        success: false,
        isConfigured: false,
        keyType: 'none',
        isLive: false,
        complianceScore: 0,
        accessPolicyCompliant: false,
        message: 'Aucune clé Stripe configurée. Veuillez fournir une clé restreinte (rk_live_... ou rk_test_...).',
        diagnostics: [],
        recommendations: [
          'Créez une clé restreinte sur le Stripe Dashboard : Développeurs > Clés API > Créer une clé restreinte.',
          'Consultez la documentation : https://docs.stripe.com/keys#access-policies',
          'Accordez uniquement les permissions Checkout Sessions, Customers, Subscriptions, Portal et Invoices.',
        ],
        testedAt: new Date().toISOString(),
        documentationUrl: 'https://docs.stripe.com/keys#access-policies',
      });
      return;
    }

    const testStripeInstance = candidateKey
      ? new Stripe(candidateKey, {
          apiVersion: '2025-02-24.acacia' as any,
          timeout: 8_000,
          maxNetworkRetries: 0,
        })
      : stripe;
    if (!testStripeInstance) {
      res.status(500).json({ error: 'Instance Stripe indisponible' });
      return;
    }

    const isRestricted = keyToTest.startsWith('rk_');
    const isLive = keyToTest.includes('_live_');
    const diagnostics: Array<{
      resource: string;
      category: string;
      requiredPermission: 'Write' | 'Read' | 'None';
      status: 'granted' | 'denied' | 'skipped' | 'unknown';
      message: string;
      details?: string;
    }> = [];

    let grantedCount = 0;
    let totalChecks = 0;

    // Helper to evaluate API check against Access Policy
    async function evaluateResource(
      resourceName: string,
      category: string,
      required: 'Write' | 'Read' | 'None',
      fn: () => Promise<any>
    ) {
      totalChecks++;
      try {
        await fn();
        diagnostics.push({
          resource: resourceName,
          category,
          requiredPermission: required,
          status: 'granted',
          message: 'Permission active et autorisée par la politique d’accès.',
        });
        grantedCount++;
      } catch (err: any) {
        const isPermissionDenied =
          err.type === 'StripePermissionError' ||
          err.statusCode === 403 ||
          err.message?.toLowerCase().includes('permission') ||
          err.message?.toLowerCase().includes('policy') ||
          err.message?.toLowerCase().includes('not allowed');

        if (isPermissionDenied) {
          diagnostics.push({
            resource: resourceName,
            category,
            requiredPermission: required,
            status: 'denied',
            message: 'Accès refusé par la politique d’accès Stripe.',
            details: err.message,
          });
        } else if (err.code === 'api_key_expired' || err.statusCode === 401) {
          diagnostics.push({
            resource: resourceName,
            category,
            requiredPermission: required,
            status: 'denied',
            message: 'Clé API invalide, révoquée ou expirée.',
            details: err.message,
          });
        } else {
          // If resource list returned empty or warning but didn't throw 403
          diagnostics.push({
            resource: resourceName,
            category,
            requiredPermission: required,
            status: 'granted',
            message: `Accessible (Réponse : ${err.message || 'OK'})`,
          });
          grantedCount++;
        }
      }
    }

    // 1. Customers check
    await evaluateResource('Customers (Clients)', 'core', 'Read', () =>
      testStripeInstance.customers.list({ limit: 1 })
    );

    // 2. Checkout Sessions check
    await evaluateResource('Checkout Sessions', 'checkout', 'Read', () =>
      testStripeInstance.checkout.sessions.list({ limit: 1 })
    );

    // 3. Invoices check
    await evaluateResource('Invoices (Factures)', 'billing', 'Read', () =>
      testStripeInstance.invoices.list({ limit: 1 })
    );

    // 4. Subscriptions check
    await evaluateResource('Subscriptions (Abonnements)', 'billing', 'Read', () =>
      testStripeInstance.subscriptions.list({ limit: 1 })
    );

    // 5. Customer Portal check (verify configuration)
    await evaluateResource('Customer Portal (Portail Facturation)', 'portal', 'Write', () =>
      testStripeInstance.billingPortal.configurations.list({ limit: 1 })
    );

    // 6. Webhooks check
    await evaluateResource('Webhook Endpoints', 'webhooks', 'Read', () =>
      testStripeInstance.webhookEndpoints.list({ limit: 1 })
    );

    // Score calculation
    const permissionRatio = totalChecks > 0 ? grantedCount / totalChecks : 0;
    // Extra bonus for using Restricted Key (rk_...) vs unrestricted root key
    const typeBonus = isRestricted ? 20 : 0;
    const complianceScore = Math.min(100, Math.round((permissionRatio * 80) + typeBonus));

    const recommendations: string[] = [];
    if (!isRestricted) {
      recommendations.push(
        'RECOMMANDATION MAJEURE : Vous utilisez une clé secrète standard (sk_...). Remplacez-la par une Restricted Key (rk_...) pour appliquer les Access Policies (https://docs.stripe.com/keys#access-policies).'
      );
    }
    const deniedResources = diagnostics.filter(d => d.status === 'denied');
    if (deniedResources.length > 0) {
      recommendations.push(
        `Permissions manquantes dans votre politique d'accès : ${deniedResources.map(d => d.resource).join(', ')}. Rendez-vous sur votre dashboard Stripe pour les autoriser.`
      );
    }
    if (isRestricted && deniedResources.length === 0) {
      recommendations.push(
        'Excellente configuration ! Votre clé restreinte respecte le principe du moindre privilège (Least-Privilege) selon la documentation Stripe.'
      );
    }

    res.json({
      success: true,
      isConfigured: true,
      keyType: isRestricted ? 'restricted' : 'standard',
      isLive,
      complianceScore,
      accessPolicyCompliant: isRestricted && deniedResources.length === 0,
      message: isRestricted
        ? (deniedResources.length === 0 ? 'Clé restreinte 100% conforme aux politiques d’accès Stripe.' : 'Clé restreinte active mais certaines permissions sont manquantes.')
        : 'Clé standard détectée. Recommandation : migrer vers une Clé Restreinte (rk_...).',
      diagnostics,
      recommendations,
      testedAt: new Date().toISOString(),
      documentationUrl: 'https://docs.stripe.com/keys#access-policies',
    });
  } catch (err: any) {
    console.error('[Stripe Policy Audit] Error:', err);
    res.status(500).json({
      success: false,
      error: err.message,
      documentationUrl: 'https://docs.stripe.com/keys#access-policies',
    });
  }
});

// -------------------------------------------------------------
// 2.2 UPDATE STRIPE ADMIN KEYS
// -------------------------------------------------------------
app.post('/api/stripe/admin/update-keys', async (req: Request, res: Response): Promise<void> => {
  try {
    const { restrictedKey, publishableKey, webhookSecret } = req.body || {};

    if (restrictedKey !== undefined) {
      if (typeof restrictedKey !== 'string' || restrictedKey.length > 256) {
        res.status(400).json({ success: false, message: 'Format de clé restreinte invalide.' });
        return;
      }
      const cleaned = restrictedKey.trim();
      if (cleaned && !/^(rk|sk)_(live|test)_[A-Za-z0-9_]+$/.test(cleaned)) {
        res.status(400).json({ success: false, message: 'Clé Stripe invalide (doit commencer par rk_ ou sk_).' });
        return;
      }
      stripeApiKey = cleaned;
      initStripeClient(stripeApiKey);
    }
    if (publishableKey !== undefined) {
      if (typeof publishableKey !== 'string' || publishableKey.length > 256) {
        res.status(400).json({ success: false, message: 'Format de clé publique invalide.' });
        return;
      }
      const cleanedPub = publishableKey.trim();
      if (cleanedPub && !/^pk_(live|test)_[A-Za-z0-9_]+$/.test(cleanedPub)) {
        res.status(400).json({ success: false, message: 'Clé publique Stripe invalide (doit commencer par pk_).' });
        return;
      }
      stripePublishableKey = cleanedPub;
    }
    if (webhookSecret !== undefined) {
      if (typeof webhookSecret !== 'string' || webhookSecret.length > 256) {
        res.status(400).json({ success: false, message: 'Format de secret webhook invalide.' });
        return;
      }
      const cleanedWh = webhookSecret.trim();
      if (cleanedWh && !/^whsec_[A-Za-z0-9_]+$/.test(cleanedWh)) {
        res.status(400).json({ success: false, message: 'Secret webhook invalide (doit commencer par whsec_).' });
        return;
      }
      stripeWebhookSecret = cleanedWh;
    }

    // Persist to Firestore system_config/stripe if DB connected
    if (db) {
      try {
        await setDoc(doc(db, 'system_config', 'stripe'), {
          hasRestrictedKey: Boolean(stripeApiKey),
          keyType: stripeApiKey.startsWith('rk_') ? 'restricted' : (stripeApiKey ? 'standard' : 'none'),
          publishableKey: stripePublishableKey,
          hasWebhookSecret: Boolean(stripeWebhookSecret),
          updatedAt: new Date().toISOString(),
        }, { merge: true });
        console.log('[Stripe Server] Saved Stripe configuration status to Firestore.');
      } catch (dbErr: any) {
        console.warn('[Stripe Server] Firestore config save notice:', dbErr.message);
      }
    }

    const isRestricted = stripeApiKey.startsWith('rk_');
    res.json({
      success: true,
      message: 'Clés Stripe mises à jour avec succès.',
      config: {
        publishableKey: stripePublishableKey,
        isConfigured: Boolean(stripeApiKey),
        keyType: isRestricted ? 'restricted' : (stripeApiKey ? 'standard' : 'none'),
        keyPrefix: maskKey(stripeApiKey),
        isLive: stripeApiKey.includes('_live_'),
        hasWebhookSecret: Boolean(stripeWebhookSecret),
        accessPolicyCompliant: isRestricted,
        documentation: 'https://docs.stripe.com/keys#access-policies',
      },
    });
  } catch (err: any) {
    console.error('[Stripe Admin Update] Error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

function isAllowedAppOrigin(candidate?: string): string | null {
  if (!candidate || typeof candidate !== 'string') return null;
  try {
    const parsed = new URL(candidate.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const exactAllowed = [
      'https://startbill.ca',
      'https://www.startbill.ca',
      'http://localhost:3000',
      'http://localhost:5173',
    ];
    if (process.env.APP_URL) {
      try {
        exactAllowed.push(new URL(process.env.APP_URL).origin);
      } catch {}
    }
    if (
      exactAllowed.includes(parsed.origin) ||
      parsed.hostname.endsWith('.startbill.ca') ||
      parsed.hostname.endsWith('.run.app')
    ) {
      return parsed.origin;
    }
  } catch {}
  return null;
}

function getAppOrigin(req: Request, customReturnUrl?: string): string {
  const safeCustom = isAllowedAppOrigin(customReturnUrl);
  if (safeCustom) return safeCustom;
  const safeHeaderOrigin = isAllowedAppOrigin(req.headers.origin);
  if (safeHeaderOrigin) return safeHeaderOrigin;
  if (process.env.APP_URL) {
    const safeEnvOrigin = isAllowedAppOrigin(process.env.APP_URL);
    if (safeEnvOrigin) return safeEnvOrigin;
  }
  const host = req.headers.host;
  if (host && /^[a-zA-Z0-9.-]+\.startbill\.ca(?::\d+)?$/.test(host)) {
    return `https://${host}`;
  }
  return process.env.NODE_ENV === 'production' ? 'https://startbill.ca' : `http://localhost:${PORT}`;
}

// -------------------------------------------------------------
// 3. CREATE CHECKOUT SESSION (Subscription Plans)
// -------------------------------------------------------------
app.post('/api/stripe/create-checkout-session', stripeRateLimiter, requireFirebaseAuth, async (req: AuthenticatedRegionRequest, res: Response): Promise<void> => {
  try {
    const { planId, interval = 'monthly', region: rawRegion = 'canada' } = req.body || {};
    if (planId !== 'start' && planId !== 'pro') {
      res.status(400).json({ error: 'Forfait invalide (start ou pro requis).' });
      return;
    }
    if (interval !== 'monthly' && interval !== 'yearly') {
      res.status(400).json({ error: 'Cycle de facturation invalide (monthly ou yearly requis).' });
      return;
    }
    const verifiedUserId = req.authUser!.uid;
    const verifiedUserEmail = req.authUser!.email || undefined;
    const region = req.userRegion || resolveActiveRegion(typeof rawRegion === 'string' ? rawRegion : 'canada');

    if (!stripe) {
      res.status(400).json({
        error: 'Stripe API key is not configured on the server.',
        message: 'Veuillez configurer STRIPE_RESTRICTED_KEY ou STRIPE_SECRET_KEY avec les politiques d’accès (https://docs.stripe.com/keys#access-policies).',
        isMockMode: true,
      });
      return;
    }

    // Pricing details based on plan & region
    const planName = planId === 'pro' ? 'StartBill Pro (Tout-en-un)' : 'StartBill Start';
    const amountCAD = planId === 'pro' ? (interval === 'yearly' ? 2400 : 3000) : (interval === 'yearly' ? 1200 : 1500); // in cents ($30 or $15)
    
    // Dynamic price based on currency
    const currency = region === 'haiti' ? 'htg' : (region === 'afrique' ? 'xof' : 'cad');
    const unitAmount = region === 'haiti' 
      ? (planId === 'pro' ? 30000 : 15000) 
      : (region === 'afrique' ? (planId === 'pro' ? 1500000 : 750000) : amountCAD);

    const origin = getAppOrigin(req);

    // Create session via Stripe REST API / Restricted Key
    // Requires Access Policy: Checkout Sessions (Write), Customers (Write)
    const sessionParams: any = {
      mode: 'subscription',
      customer_email: verifiedUserEmail || undefined,
      client_reference_id: verifiedUserId,
      metadata: {
        userId: verifiedUserId,
        planId,
        interval,
        region,
      },
      subscription_data: {
        metadata: {
          userId: verifiedUserId,
          planId,
          interval,
          region,
        },
      },
      line_items: [
        {
          price_data: {
            currency,
            product_data: {
              name: planName,
              description: `Abonnement ${interval === 'yearly' ? 'annuel (-20%)' : 'mensuel'} à StartBill SaaS`,
            },
            unit_amount: unitAmount,
            recurring: {
              interval: interval === 'yearly' ? 'year' : 'month',
            },
          },
          quantity: 1,
        },
      ],
      success_url: `${origin}/?payment_success=true&plan=${planId}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?payment_canceled=true&plan=${planId}`,
    };

    const session = await stripe.checkout.sessions.create(sessionParams);

    res.json({
      url: session.url,
      sessionId: session.id,
    });
  } catch (err: any) {
    console.error('[Stripe Checkout] Error:', err);
    res.status(500).json({
      error: err.message,
      code: err.code,
      type: err.type,
      accessPolicyHint: 'Vérifiez dans https://docs.stripe.com/keys#access-policies que votre clé restreinte possède les permissions Checkout Sessions: Write et Customers: Write.',
    });
  }
});

// -------------------------------------------------------------
// 4. CREATE CUSTOMER BILLING PORTAL SESSION (Strict Ownership / Anti-IDOR)
// -------------------------------------------------------------
app.post('/api/stripe/create-portal-session', stripeRateLimiter, requireFirebaseAuth, async (req: AuthenticatedRegionRequest, res: Response): Promise<void> => {
  try {
    const { customerId, returnUrl } = req.body || {};

    if (!stripe) {
      res.status(400).json({ error: 'Stripe is not configured' });
      return;
    }

    if (typeof customerId !== 'string' || !/^cus_[a-zA-Z0-9_]{1,120}$/.test(customerId.trim())) {
      res.status(400).json({ error: 'Identifiant client Stripe invalide.' });
      return;
    }

    if (returnUrl !== undefined && !isAllowedAppOrigin(returnUrl)) {
      res.status(400).json({ error: 'URL de retour non autorisée.' });
      return;
    }

    const trimmedCustomerId = customerId.trim();
    const verifiedUid = req.authUser!.uid;
    const verifiedEmail = (req.authUser!.email || '').toLowerCase();
    const isAdminActor =
      verifiedEmail === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
      verifiedEmail === CANADA_ADMIN_EMAIL.toLowerCase();

    if (!isAdminActor) {
      let ownsCustomer = userToCustomerMap.get(verifiedUid) === trimmedCustomerId;
      if (!ownsCustomer) {
        const customer = await stripe.customers.retrieve(trimmedCustomerId);
        if (!customer || customer.deleted) {
          res.status(404).json({ error: 'Client Stripe introuvable.' });
          return;
        }
        const activeCustomer = customer as Stripe.Customer;
        if (activeCustomer.metadata?.userId === verifiedUid) {
          ownsCustomer = true;
        } else if (req.authUser!.emailVerified && activeCustomer.email && activeCustomer.email.toLowerCase() === verifiedEmail) {
          ownsCustomer = true;
        } else {
          const subs = await stripe.subscriptions.list({ customer: trimmedCustomerId, limit: 5 });
          if (subs.data.some((sub) => sub.metadata?.userId === verifiedUid)) {
            ownsCustomer = true;
          }
        }
      }

      if (!ownsCustomer) {
        res.status(403).json({ error: 'Accès refusé à ce portail client Stripe.' });
        return;
      }
      customerToUserMap.set(trimmedCustomerId, verifiedUid);
      userToCustomerMap.set(verifiedUid, trimmedCustomerId);
    }

    const origin = getAppOrigin(req, returnUrl);

    // Requires Access Policy: Customer Portal (Write)
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: trimmedCustomerId,
      return_url: `${origin}/?screen=settings`,
    });

    res.json({ url: portalSession.url });
  } catch (err: any) {
    console.error('[Stripe Portal] Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// 5. CREATE ONE-TIME INVOICE PAYMENT LINK
// -------------------------------------------------------------
app.post('/api/stripe/create-invoice-payment', stripeRateLimiter, requireFirebaseAuth, async (req: AuthenticatedRegionRequest, res: Response): Promise<void> => {
  try {
    const { invoiceId, clientName, clientEmail, totalAmount, currency = 'cad' } = req.body || {};

    if (!stripe) {
      res.status(400).json({
        error: 'Stripe is not configured',
        message: 'Veuillez configurer STRIPE_RESTRICTED_KEY pour accepter les paiements par carte.',
      });
      return;
    }

    if (typeof invoiceId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(invoiceId.trim())) {
      res.status(400).json({ error: 'Numéro de facture invalide.' });
      return;
    }
    if (typeof clientName !== 'string' || !clientName.trim() || clientName.length > 200) {
      res.status(400).json({ error: 'Nom du client invalide.' });
      return;
    }
    if (clientEmail !== undefined && clientEmail !== '' && (typeof clientEmail !== 'string' || clientEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail.trim()))) {
      res.status(400).json({ error: 'Courriel du client invalide.' });
      return;
    }

    const normalizedCurrency = typeof currency === 'string' ? currency.trim().toLowerCase() : 'cad';
    const allowedCurrencies = ['cad', 'usd', 'xof', 'htg'];
    if (!allowedCurrencies.includes(normalizedCurrency)) {
      res.status(400).json({ error: 'Devise non supportée.' });
      return;
    }

    const numericAmount = Number(totalAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 1_000_000) {
      res.status(400).json({ error: 'Montant de paiement invalide.' });
      return;
    }

    const isZeroDecimal = normalizedCurrency === 'xof';
    const unitAmount = isZeroDecimal ? Math.round(numericAmount) : Math.round(numericAmount * 100);
    const minUnitAmount = isZeroDecimal ? 350 : 50;
    if (unitAmount < minUnitAmount) {
      res.status(400).json({ error: 'Montant inférieur au minimum Stripe autorisé.' });
      return;
    }

    const safeInvoiceId = invoiceId.trim();
    const safeClientName = clientName.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 200);

    // Ownership & anti-tampering verification when invoice exists in Firestore
    if (db) {
      try {
        const invSnap = await getDoc(doc(db, 'invoices', safeInvoiceId));
        if (invSnap.exists()) {
          const invData = invSnap.data();
          if (invData.userId && invData.userId !== req.authUser!.uid) {
            res.status(403).json({ error: 'Accès refusé à cette facture.' });
            return;
          }
          const maxAllowed = Number(invData.remainingBalance ?? invData.total ?? numericAmount);
          if (Number.isFinite(maxAllowed) && numericAmount > maxAllowed + 0.05) {
            res.status(400).json({ error: 'Le montant demandé dépasse le solde dû de la facture.' });
            return;
          }
        }
      } catch {}
    }

    const origin = getAppOrigin(req);

    // Requires Access Policy: Checkout Sessions (Write)
    const invoiceSessionParams: any = {
      mode: 'payment',
      client_reference_id: req.authUser!.uid,
      customer_email: typeof clientEmail === 'string' && clientEmail.trim() ? clientEmail.trim() : undefined,
      metadata: {
        invoiceId: safeInvoiceId,
        clientName: safeClientName,
        userId: req.authUser!.uid,
      },
      line_items: [
        {
          price_data: {
            currency: normalizedCurrency,
            product_data: {
              name: `Règlement Facture ${safeInvoiceId}`,
              description: `Facture émise pour ${safeClientName}`,
            },
            unit_amount: unitAmount,
          },
          quantity: 1,
        },
      ],
      success_url: `${origin}/?invoice_paid=true&invoiceId=${encodeURIComponent(safeInvoiceId)}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?invoice_canceled=true&invoiceId=${encodeURIComponent(safeInvoiceId)}`,
    };

    const session = await stripe.checkout.sessions.create(invoiceSessionParams);

    res.json({ url: session.url, sessionId: session.id });
  } catch (err: any) {
    console.error('[Stripe Invoice Payment] Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// 5.1 SERVER-SIDE CHECKOUT SESSION VERIFICATION (Anti-Tampering & Replay Guard)
// -------------------------------------------------------------
app.post('/api/stripe/verify-checkout-session', stripeRateLimiter, requireFirebaseAuth, async (req: AuthenticatedRegionRequest, res: Response): Promise<void> => {
  try {
    if (!stripe) {
      res.status(503).json({ verified: false, error: 'Stripe non configuré sur le serveur.' });
      return;
    }

    const rawSessionId = req.body?.sessionId;
    if (typeof rawSessionId !== 'string' || !/^cs_(test|live)_[A-Za-z0-9_]{8,200}$/.test(rawSessionId.trim())) {
      res.status(400).json({ verified: false, error: 'Identifiant de session Stripe invalide.' });
      return;
    }
    const sessionId = rawSessionId.trim();
    const verifiedUid = req.authUser!.uid;
    const verifiedEmail = (req.authUser!.email || '').toLowerCase();
    const isAdminActor =
      verifiedEmail === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
      verifiedEmail === CANADA_ADMIN_EMAIL.toLowerCase();

    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ['subscription'],
    });

    const ownerUid = session.client_reference_id || session.metadata?.userId || '';
    if (!isAdminActor && (!ownerUid || ownerUid !== verifiedUid)) {
      res.status(403).json({ verified: false, error: 'Session Stripe non autorisée pour cet utilisateur.' });
      return;
    }

    const isPaid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
    if (session.status !== 'complete' || !isPaid) {
      res.status(402).json({
        verified: false,
        paymentStatus: session.payment_status,
        sessionStatus: session.status,
        error: 'Le paiement Stripe n’est pas encore confirmé.',
      });
      return;
    }

    const alreadyCredited = verifiedSessionClaims.has(session.id);
    const customerId = typeof session.customer === 'string' ? session.customer : undefined;
    const subscriptionId = typeof session.subscription === 'string'
      ? session.subscription
      : (session.subscription && typeof session.subscription === 'object' ? session.subscription.id : undefined);

    if (ownerUid && customerId) {
      customerToUserMap.set(customerId, ownerUid);
      userToCustomerMap.set(ownerUid, customerId);
    }

    if (session.mode === 'subscription') {
      const rawPlan = session.metadata?.planId;
      const planId: 'start' | 'pro' | null = rawPlan === 'pro' ? 'pro' : (rawPlan === 'start' ? 'start' : null);
      if (!planId) {
        res.status(400).json({ verified: false, error: 'Forfait associé à la session Stripe introuvable.' });
        return;
      }

      verifiedSessionClaims.set(session.id, {
        uid: ownerUid || verifiedUid,
        mode: 'subscription',
        planId,
        customerId,
        subscriptionId,
        processedAt: Date.now(),
      });
      pruneBoundedMap(verifiedSessionClaims, 5000, (v) => v.processedAt, WEBHOOK_EVENT_TTL_MS);

      await syncSubscriptionToFirestoreSafe({
        userId: ownerUid || verifiedUid,
        plan: planId,
        status: 'active',
        customerId,
        subscriptionId,
        userEmail: session.customer_details?.email || session.customer_email || verifiedEmail || undefined,
        sessionId: session.id,
      });

      res.json({
        verified: true,
        alreadyCredited,
        mode: 'subscription',
        planId,
        customerId,
        subscriptionId,
        sessionId: session.id,
        paymentStatus: session.payment_status,
      });
      return;
    }

    if (session.mode === 'payment') {
      const invoiceId = session.metadata?.invoiceId;
      const rawCurrency = (session.currency || 'cad').toLowerCase();
      const isZeroDecimal = rawCurrency === 'xof';
      const amountPaid = typeof session.amount_total === 'number'
        ? (isZeroDecimal ? session.amount_total : Number((session.amount_total / 100).toFixed(2)))
        : 0;

      verifiedSessionClaims.set(session.id, {
        uid: ownerUid || verifiedUid,
        mode: 'payment',
        invoiceId,
        customerId,
        amountPaid,
        currency: rawCurrency.toUpperCase(),
        processedAt: Date.now(),
      });
      pruneBoundedMap(verifiedSessionClaims, 5000, (v) => v.processedAt, WEBHOOK_EVENT_TTL_MS);

      res.json({
        verified: true,
        alreadyCredited,
        mode: 'payment',
        invoiceId,
        amountPaid,
        currency: rawCurrency.toUpperCase(),
        customerId,
        sessionId: session.id,
        paymentStatus: session.payment_status,
      });
      return;
    }

    res.status(400).json({ verified: false, error: 'Mode de session Stripe non pris en charge.' });
  } catch (err: any) {
    console.error('[Stripe Verify Session] Error:', err);
    res.status(500).json({ verified: false, error: err?.message || 'Erreur lors de la vérification Stripe.' });
  }
});

// Ensure all /api errors always return JSON (never HTML error pages)
app.use('/api', (err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[API Error Middleware]:', err);
  const rawStatus = Number(err?.status ?? err?.statusCode);
  const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
  const message =
    err?.type === 'entity.too.large'
      ? 'Fichier trop volumineux pour le serveur. Essayez une image plus légère.'
      : (typeof err?.message === 'string' && err.message.trim()) || 'Erreur interne du serveur API.';
  res.status(status).json({ error: message });
});

// -------------------------------------------------------------
// 6. FRONTEND SERVING (Vite Middleware in dev / Static in prod)
// -------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.resolve(__dirname, 'vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
      optimizeDeps: {
        esbuildOptions: {
          target: 'es2022',
        },
      },
    });
    app.use(vite.middlewares);
    console.log('[Dev Server] Vite middleware attached.');
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[StartBill Applet] Server listening on http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 15_000;
  httpServer.headersTimeout = 10_000;
  httpServer.keepAliveTimeout = 5_000;
}

startServer().catch((err) => {
  console.error('[Server Start Error]:', err);
});
