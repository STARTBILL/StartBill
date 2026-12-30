/**
 * STARTBILL — Règle officielle de mise à niveau (Start → Pro) et de remboursement
 *
 * - Jours 1 à 14 (avant le 15e jour à 00h00 heure de l'Est / America/Toronto) :
 *     • Passage START → PRO : seule la différence de prix (Pro − Start) est facturée.
 *     • Annulation : admissible à une demande de remboursement (sous réserve des conditions applicables).
 * - À compter du 15e jour à 00h00 (America/Toronto) :
 *     • Passage START → PRO : facturation intégrale du forfait PRO (aucun crédit / aucune déduction).
 *     • Annulation : aucun remboursement total ou partiel (accès maintenu jusqu'à la fin de la période payée).
 */

import { STRIPE_PLANS } from '../../config/plans.js';

export const SUBSCRIPTION_POLICY_TIMEZONE = 'America/Toronto';
export const UPGRADE_AND_REFUND_WINDOW_DAYS = 14;

export type PolicyPlanId = 'free' | 'start' | 'pro';
export type PolicyInterval = 'monthly' | 'yearly';
export type UpgradePricingMode = 'difference_only' | 'full_price' | 'not_applicable';

export interface SubscriptionPolicyEvaluation {
  startedAt: string | null;
  /** Instant UTC exact du 15e jour à 00h00:00 (America/Toronto). */
  cutoffAt: string | null;
  /** Date/heure lisible en français (ex: "15 décembre 2026 à 00 h 00 (HE)"). */
  cutoffLabelFr: string | null;
  /** Dernier jour admissible (14e jour à 23 h 59 HE). */
  lastEligibleDayLabelFr: string | null;
  /** Numéro de jour calendaire depuis la souscription (1 = jour de souscription). */
  daysElapsed: number | null;
  /** Nombre de jours calendaires restants avant le 15e jour à 00h00 (0 si expiré). */
  daysRemainingInWindow: number;
  /** Vrai uniquement si une date de début valide existe et que now < cutoffAt (15e jour 00h00 HE). */
  isWithinFirst14Days: boolean;
  /** Mode tarifaire appliqué lors d'un passage START → PRO. */
  upgradeMode: UpgradePricingMode;
  /** Vrai si une demande de remboursement liée à une annulation volontaire est admissible. */
  refundEligible: boolean;
  /** Devise utilisée pour le calcul de mise à niveau. */
  currency: 'cad' | 'htg' | 'xof';
  /** Prix complet du forfait cible (en plus petite unité Stripe : cents pour CAD/HTG, unité pour XOF). */
  fullProAmountMinor: number;
  /** Crédit déduit au titre du forfait Start (0 après le 15e jour à 00h00). */
  startCreditMinor: number;
  /** Montant net facturé à la mise à niveau vers Pro (avant taxes applicables). */
  upgradeChargeAmountMinor: number;
  /** Message résumé prêt à afficher dans l'interface. */
  summaryMessageFr: string;
}

interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getZonedParts(date: Date, timeZone: string): ZonedDateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => {
    const raw = parts.find((p) => p.type === type)?.value || '0';
    return Number.parseInt(raw, 10);
  };
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

/**
 * Convertit une date/heure locale murale (Y-M-D H:m:s) dans `timeZone` en timestamp UTC exact (ms),
 * en tenant compte automatiquement de l'heure normale (HNE/EST) et de l'heure avancée (HAE/EDT).
 */
function zonedWallClockToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  // Première estimation : suppose UTC
  let guess = targetAsUtc;
  for (let i = 0; i < 3; i++) {
    const zoned = getZonedParts(new Date(guess), timeZone);
    const zonedAsUtc = Date.UTC(
      zoned.year,
      zoned.month - 1,
      zoned.day,
      zoned.hour,
      zoned.minute,
      zoned.second,
      0
    );
    const diff = targetAsUtc - zonedAsUtc;
    guess += diff;
    if (diff === 0) break;
  }
  return guess;
}

/**
 * Calcule l'instant UTC exact correspondant au 15e jour de souscription à 00h00:00 (America/Toronto).
 * Exemple : souscription le 1er décembre (jour 1) -> échéance le 15 décembre à 00h00:00 HE (jour 15).
 */
export function computeDay15CutoffMs(
  startedAtIso: string,
  timeZone: string = SUBSCRIPTION_POLICY_TIMEZONE
): number | null {
  const startMs = Date.parse(startedAtIso);
  if (!Number.isFinite(startMs)) return null;
  const startLocal = getZonedParts(new Date(startMs), timeZone);
  // Jour 1 = startLocal.day ; Jour 15 = startLocal.day + 14
  const day15UtcDate = new Date(
    Date.UTC(startLocal.year, startLocal.month - 1, startLocal.day + UPGRADE_AND_REFUND_WINDOW_DAYS)
  );
  return zonedWallClockToUtcMs(
    day15UtcDate.getUTCFullYear(),
    day15UtcDate.getUTCMonth() + 1,
    day15UtcDate.getUTCDate(),
    0,
    0,
    0,
    timeZone
  );
}

export function getPlanMinorUnitAmount(
  planId: 'start' | 'pro',
  interval: PolicyInterval,
  region: string = 'canada'
): { amountMinor: number; currency: 'cad' | 'htg' | 'xof' } {
  if (region === 'haiti') {
    return {
      amountMinor: planId === 'pro' ? 30000 : 15000,
      currency: 'htg',
    };
  }
  if (region === 'afrique') {
    return {
      amountMinor: planId === 'pro' ? 1500000 : 750000,
      currency: 'xof',
    };
  }
  const planCfg = STRIPE_PLANS.find((p) => p.id === planId);
  const cadAmount =
    interval === 'yearly'
      ? (planCfg?.priceCADYearlyTotal ?? (planId === 'pro' ? 288 : 144))
      : (planCfg?.priceCAD ?? (planId === 'pro' ? 30 : 15));
  return {
    amountMinor: Math.round(cadAmount * 100),
    currency: 'cad',
  };
}

function formatFrenchDate(ms: number, timeZone: string = SUBSCRIPTION_POLICY_TIMEZONE): string {
  return new Intl.DateTimeFormat('fr-CA', {
    timeZone,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(ms));
}

export function evaluateSubscriptionPolicy(params: {
  plan?: PolicyPlanId | string | null;
  status?: string | null;
  startedAt?: string | null;
  currentInterval?: PolicyInterval | null;
  targetInterval?: PolicyInterval | null;
  region?: string | null;
  nowMs?: number;
}): SubscriptionPolicyEvaluation {
  const normalizedPlan: PolicyPlanId =
    params.plan === 'pro' ? 'pro' : params.plan === 'start' ? 'start' : 'free';
  const normalizedStatus = (params.status || '').toLowerCase();
  const isPaidActive =
    (normalizedPlan === 'start' || normalizedPlan === 'pro') &&
    (normalizedStatus === 'active' || normalizedStatus === 'trialing');

  const currentInterval: PolicyInterval =
    params.currentInterval === 'yearly' ? 'yearly' : 'monthly';
  const targetInterval: PolicyInterval =
    params.targetInterval === 'yearly' ? 'yearly' : currentInterval;
  const region = params.region || 'canada';

  const proTarget = getPlanMinorUnitAmount('pro', targetInterval, region);
  const startPaid = getPlanMinorUnitAmount('start', currentInterval, region);

  const nowMs = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs)
    ? params.nowMs
    : Date.now();

  if (!isPaidActive || !params.startedAt) {
    return {
      startedAt: params.startedAt || null,
      cutoffAt: null,
      cutoffLabelFr: null,
      lastEligibleDayLabelFr: null,
      daysElapsed: null,
      daysRemainingInWindow: 0,
      isWithinFirst14Days: false,
      upgradeMode: normalizedPlan === 'start' && isPaidActive ? 'full_price' : 'not_applicable',
      refundEligible: false,
      currency: proTarget.currency,
      fullProAmountMinor: proTarget.amountMinor,
      startCreditMinor: 0,
      upgradeChargeAmountMinor: proTarget.amountMinor,
      summaryMessageFr:
        normalizedPlan === 'start' && isPaidActive
          ? 'Date de souscription indisponible : la facturation intégrale du forfait Pro s’applique par sécurité.'
          : 'Aucun abonnement payant actif.',
    };
  }

  const cutoffMs = computeDay15CutoffMs(params.startedAt, SUBSCRIPTION_POLICY_TIMEZONE);
  if (cutoffMs === null) {
    return {
      startedAt: params.startedAt,
      cutoffAt: null,
      cutoffLabelFr: null,
      lastEligibleDayLabelFr: null,
      daysElapsed: null,
      daysRemainingInWindow: 0,
      isWithinFirst14Days: false,
      upgradeMode: normalizedPlan === 'start' ? 'full_price' : 'not_applicable',
      refundEligible: false,
      currency: proTarget.currency,
      fullProAmountMinor: proTarget.amountMinor,
      startCreditMinor: 0,
      upgradeChargeAmountMinor: proTarget.amountMinor,
      summaryMessageFr: 'Date de souscription invalide.',
    };
  }

  const isWithinFirst14Days = nowMs < cutoffMs;
  const startLocal = getZonedParts(new Date(Date.parse(params.startedAt)), SUBSCRIPTION_POLICY_TIMEZONE);
  const nowLocal = getZonedParts(new Date(nowMs), SUBSCRIPTION_POLICY_TIMEZONE);
  const startDayOrdinal = Math.floor(
    Date.UTC(startLocal.year, startLocal.month - 1, startLocal.day) / 86_400_000
  );
  const nowDayOrdinal = Math.floor(
    Date.UTC(nowLocal.year, nowLocal.month - 1, nowLocal.day) / 86_400_000
  );
  const daysElapsed = Math.max(1, nowDayOrdinal - startDayOrdinal + 1);
  const daysRemainingInWindow = isWithinFirst14Days
    ? Math.max(1, UPGRADE_AND_REFUND_WINDOW_DAYS - daysElapsed + 1)
    : 0;

  const cutoffAt = new Date(cutoffMs).toISOString();
  const cutoffLabelFr = `${formatFrenchDate(cutoffMs)} à 00 h 00 (HE)`;
  const lastEligibleDayMs = cutoffMs - 60_000; // 14e jour à 23 h 59 HE
  const lastEligibleDayLabelFr = `${formatFrenchDate(lastEligibleDayMs)} à 23 h 59 (HE)`;

  const isStartUpgrade = normalizedPlan === 'start';
  const upgradeMode: UpgradePricingMode = isStartUpgrade
    ? (isWithinFirst14Days ? 'difference_only' : 'full_price')
    : 'not_applicable';

  const startCreditMinor =
    isStartUpgrade && isWithinFirst14Days
      ? Math.min(startPaid.amountMinor, proTarget.amountMinor)
      : 0;
  const upgradeChargeAmountMinor = Math.max(0, proTarget.amountMinor - startCreditMinor);

  const summaryMessageFr = isWithinFirst14Days
    ? isStartUpgrade
      ? `Jour ${daysElapsed}/14 — Mise à niveau vers Pro à la différence uniquement et remboursement admissible jusqu’au ${lastEligibleDayLabelFr}.`
      : `Jour ${daysElapsed}/14 — Demande de remboursement admissible jusqu’au ${lastEligibleDayLabelFr}.`
    : isStartUpgrade
      ? `Délai de 14 jours expiré le ${cutoffLabelFr} : le passage à Pro est facturé au tarif intégral et aucun remboursement n’est accordé.`
      : `Délai de 14 jours expiré le ${cutoffLabelFr} : aucun remboursement total ou partiel n’est accordé en cas d’annulation volontaire.`;

  return {
    startedAt: params.startedAt,
    cutoffAt,
    cutoffLabelFr,
    lastEligibleDayLabelFr,
    daysElapsed,
    daysRemainingInWindow,
    isWithinFirst14Days,
    upgradeMode,
    refundEligible: isWithinFirst14Days,
    currency: proTarget.currency,
    fullProAmountMinor: proTarget.amountMinor,
    startCreditMinor,
    upgradeChargeAmountMinor,
    summaryMessageFr,
  };
}
