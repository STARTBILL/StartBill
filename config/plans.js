/**
 * ============================================================================
 * STARTBILL — CONFIGURATION CENTRALISÉE DES PLANS D'ABONNEMENT STRIPE (CAD)
 * ============================================================================
 *
 * IMPORTANT (Mise en production) :
 * 1. Dans votre Tableau de bord Stripe (Produits > Créer un produit), créez
 *    les tarifs récurrents en dollars canadiens (CAD) pour chaque forfait.
 * 2. Remplacez ci-dessous chaque valeur `price_REMPLACER_...` par le véritable
 *    identifiant Stripe Price ID (`price_1...`) généré par Stripe.
 * 3. Configurez vos clés secrètes dans Google AI Studio :
 *    Settings → Secrets :
 *      - STRIPE_SECRET_KEY      (ou STRIPE_RESTRICTED_KEY `rk_live_...` / `rk_test_...`)
 *      - STRIPE_WEBHOOK_SECRET  (`whsec_...`)
 * 4. Enregistrez le webhook Stripe sur le domaine officiel :
 *      - https://startbill.ca/api/stripe/webhook
 *
 * Tarifs officiels StartBill (synchronisés avec src/lib/regionalSettings.ts) :
 * - Gratuit : 0 $ CAD / mois (5 jours d'essai illimité)
 * - Start   : 15 $ CAD / mois (annuel : 12 $ CAD / mois, soit 144 $ CAD / an, -20%)
 * - Pro     : 30 $ CAD / mois (annuel : 24 $ CAD / mois, soit 288 $ CAD / an, -20%)
 *
 * Note sécurité :
 * - Ce fichier ne contient AUCUNE clé secrète ni donnée sensible.
 * - Le serveur (`server.ts`) utilise exclusivement ces `priceId` et montants
 *   officiels côté backend (jamais les montants envoyés par le navigateur).
 * - Tant qu'un `priceId` est laissé à l'état de placeholder (`REMPLACER`), le
 *   serveur utilise automatiquement `price_data` en CAD comme repli sécurisé.
 */

export const STRIPE_PLANS = [
  {
    id: 'free',
    aliases: ['gratuit'],
    name: 'Gratuit',
    badge: '5 jours d’essai offerts',
    popular: false,
    description: 'Factures illimitées pendant 5 jours pour découvrir StartBill au Canada.',
    // Aucun Price ID Stripe requis pour le plan gratuit
    priceId: '',
    priceIdYearly: '',
    priceCAD: 0,
    priceCADYearlyMonthly: 0,
    priceCADYearlyTotal: 0,
    currency: 'CAD',
    intervalLabel: '/ mois',
    trialDays: 5,
    features: [
      'Factures illimitées pendant 5 jours (puis 5/mois)',
      'Clients, produits et dépenses illimités',
      'Encaissement manuel (Virement Interac, chèque, espèces)',
      'Calcul automatique TPS / TVQ / TVH',
      'Téléchargement PDF pendant l’essai de 5 jours',
    ],
    featureMatrix: [
      { label: 'Factures', value: 'Illimitées 5 jours (puis 5)', included: true },
      { label: 'Période d’essai', value: '5 jours complets offerts', included: true },
      { label: 'Clients', value: 'Illimité', included: true },
      { label: 'Produits', value: 'Illimité', included: true },
      { label: 'Dépenses', value: 'Illimité', included: true },
      { label: 'Calcul TPS / TVQ / TVH', value: 'Automatique', included: true },
      { label: 'Paiements', value: 'Manuel (Interac, virement)', included: true },
      { label: 'Téléchargement PDF', value: 'Essai 5j (puis Start/Pro)', included: false },
      { label: 'WhatsApp, SMS & relances', value: 'Forfait Start / Pro', included: false },
      { label: 'Alertes fiscales & seuils ARC/RQ', value: 'Forfait Pro', included: false },
      { label: 'Déclarations TPS/TVQ/TVH', value: 'Forfait Pro', included: false },
      { label: 'Analyses financières & rapports', value: 'Forfait Pro', included: false },
      { label: 'Conseiller financier IA', value: 'Forfait Pro', included: false },
      { label: 'Exports comptables CSV/Excel', value: 'Forfait Pro', included: false },
    ],
  },
  {
    id: 'start',
    aliases: ['starter'],
    name: 'Start',
    badge: 'Le plus populaire',
    popular: true,
    description: 'L’essentiel pour travailleurs autonomes et consultants canadiens.',
    // TODO: Remplacer par vos véritables Price ID Stripe (CAD) :
    priceId: 'price_REMPLACER_START_MENSUEL_CAD',
    priceIdYearly: 'price_REMPLACER_START_ANNUEL_CAD',
    priceCAD: 15,
    priceCADYearlyMonthly: 12,
    priceCADYearlyTotal: 144,
    currency: 'CAD',
    intervalLabel: '/ mois',
    trialDays: 14,
    features: [
      'Facturation PDF illimitée conforme (TPS/TVQ/TVH)',
      'Clients, produits et dépenses illimités',
      'Encaissement CAD (Interac, virement, cartes Stripe)',
      'Envoi WhatsApp, SMS et relances courriel automatiques',
      'Essai gratuit de 14 jours sans engagement',
    ],
    featureMatrix: [
      { label: 'Factures', value: 'Illimité', included: true },
      { label: 'Période d’essai', value: '14 jours sans engagement', included: true },
      { label: 'Clients', value: 'Illimité', included: true },
      { label: 'Produits', value: 'Illimité', included: true },
      { label: 'Dépenses', value: 'Illimité', included: true },
      { label: 'Calcul TPS / TVQ / TVH', value: 'Automatique', included: true },
      { label: 'Paiements', value: 'Interac, Virement & Stripe', included: true },
      { label: 'Téléchargement PDF', value: 'Disponible', included: true },
      { label: 'WhatsApp, SMS & relances', value: 'Disponible', included: true },
      { label: 'Alertes fiscales & seuils ARC/RQ', value: 'Forfait Pro', included: false },
      { label: 'Déclarations TPS/TVQ/TVH', value: 'Forfait Pro', included: false },
      { label: 'Analyses financières & rapports', value: 'Forfait Pro', included: false },
      { label: 'Conseiller financier IA', value: 'Forfait Pro', included: false },
      { label: 'Exports comptables CSV/Excel', value: 'Forfait Pro', included: false },
    ],
  },
  {
    id: 'pro',
    aliases: ['founding_100', 'growth'],
    name: 'Pro',
    badge: 'Tout-en-un Pro',
    popular: false,
    description: 'Solution complète pour PME canadiennes : taxes ARC/RQ, rapports et IA.',
    // TODO: Remplacer par vos véritables Price ID Stripe (CAD) :
    priceId: 'price_REMPLACER_PRO_MENSUEL_CAD',
    priceIdYearly: 'price_REMPLACER_PRO_ANNUEL_CAD',
    priceCAD: 30,
    priceCADYearlyMonthly: 24,
    priceCADYearlyTotal: 288,
    currency: 'CAD',
    intervalLabel: '/ mois',
    trialDays: 14,
    features: [
      'Tout le forfait Start inclus',
      'Rapports trimestriels/annuels ARC & Revenu Québec',
      'Préparation automatisée des déclarations TPS/TVQ/TVH',
      'Alertes fiscales, santé financière & prévisions',
      'Conseiller financier IA & exports comptables CSV/Excel',
    ],
    featureMatrix: [
      { label: 'Factures', value: 'Illimité', included: true },
      { label: 'Période d’essai', value: '14 jours sans engagement', included: true },
      { label: 'Clients', value: 'Illimité', included: true },
      { label: 'Produits', value: 'Illimité', included: true },
      { label: 'Dépenses', value: 'Illimité', included: true },
      { label: 'Calcul TPS / TVQ / TVH', value: 'Automatique', included: true },
      { label: 'Paiements', value: 'Interac, Virement & Stripe', included: true },
      { label: 'Téléchargement PDF', value: 'Disponible', included: true },
      { label: 'WhatsApp, SMS & relances', value: 'Disponible', included: true },
      { label: 'Alertes fiscales & seuils ARC/RQ', value: 'Disponible', included: true },
      { label: 'Déclarations TPS/TVQ/TVH', value: 'Disponible', included: true },
      { label: 'Analyses financières & rapports', value: 'Disponible', included: true },
      { label: 'Conseiller financier IA', value: 'Disponible', included: true },
      { label: 'Exports comptables CSV/Excel', value: 'Disponible', included: true },
    ],
  },
];

/**
 * Vérifie si un Price ID Stripe est une vraie valeur configurée (et non un placeholder).
 */
export function isConfiguredStripePriceId(priceId) {
  if (typeof priceId !== 'string') return false;
  const trimmed = priceId.trim();
  if (!trimmed.startsWith('price_')) return false;
  const upper = trimmed.toUpperCase();
  if (upper.includes('REMPLACER') || upper.includes('REPLACE') || trimmed === 'price_xxx') {
    return false;
  }
  return /^price_[A-Za-z0-9_]{6,120}$/.test(trimmed);
}

/**
 * Retourne un plan officiel StartBill à partir de son identifiant ou alias (ex: 'starter' -> 'start').
 */
export function getPlanConfigById(planId) {
  if (typeof planId !== 'string') return null;
  const normalized = planId.trim().toLowerCase();
  return (
    STRIPE_PLANS.find(
      (plan) => plan.id === normalized || (Array.isArray(plan.aliases) && plan.aliases.includes(normalized))
    ) || null
  );
}

/**
 * Retourne le Price ID Stripe correspondant au plan et au cycle ('monthly' | 'yearly').
 * Retourne `null` si le placeholder n'a pas encore été remplacé.
 */
export function getConfiguredPriceIdForPlan(planId, interval = 'monthly') {
  const plan = getPlanConfigById(planId);
  if (!plan) return null;
  const candidate = interval === 'yearly' ? plan.priceIdYearly : plan.priceId;
  return isConfiguredStripePriceId(candidate) ? candidate.trim() : null;
}

/**
 * Déduit l'ID du plan StartBill ('start' | 'pro' | null) depuis un Stripe Price ID configuré.
 */
export function resolvePlanIdFromPriceId(priceId) {
  if (typeof priceId !== 'string' || !priceId.trim()) return null;
  const trimmed = priceId.trim();
  for (const plan of STRIPE_PLANS) {
    if (plan.id === 'free') continue;
    if (plan.priceId === trimmed || plan.priceIdYearly === trimmed) {
      return plan.id;
    }
  }
  return null;
}

/**
 * Indique les statuts d'abonnement Stripe qui donnent accès aux fonctionnalités payantes.
 */
export const ACTIVE_SUBSCRIPTION_STATUSES = ['active', 'trialing'];

export default STRIPE_PLANS;
