export interface PlanFeatureMatrixItem {
  label: string;
  value: string;
  included: boolean;
}

export interface StripePlanConfig {
  id: 'free' | 'start' | 'pro';
  aliases: string[];
  name: string;
  badge: string;
  popular: boolean;
  description: string;
  priceId: string;
  priceIdYearly: string;
  priceCAD: number;
  priceCADYearlyMonthly: number;
  priceCADYearlyTotal: number;
  currency: 'CAD';
  intervalLabel: string;
  trialDays: number;
  features: string[];
  featureMatrix: PlanFeatureMatrixItem[];
}

export declare const STRIPE_PLANS: StripePlanConfig[];
export declare const ACTIVE_SUBSCRIPTION_STATUSES: string[];
export declare function isConfiguredStripePriceId(priceId?: string | null): boolean;
export declare function getPlanConfigById(planId?: string | null): StripePlanConfig | null;
export declare function getConfiguredPriceIdForPlan(planId?: string | null, interval?: 'monthly' | 'yearly'): string | null;
export declare function resolvePlanIdFromPriceId(priceId?: string | null): 'start' | 'pro' | null;
export default STRIPE_PLANS;
