import React, { useState, useEffect } from 'react';
import { 
  Check, 
  X, 
  Zap, 
  ShieldCheck, 
  HelpCircle, 
  ChevronDown, 
  ChevronUp, 
  ArrowRight,
  Globe,
  CreditCard,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw
} from 'lucide-react';
import { useRegional } from '../context/RegionalContext';
import { useAuth } from '../context/AuthContext';
import { ScreenId } from '../types';
import { REGIONS } from '../data/regions';
import { getFreeTrialInfo, normalizeUserPlan } from '../lib/planAccess';
import { StartBillLogo } from './common/StartBillLogo';
import { 
  startStripeCheckout, 
  getStripeConfig, 
  fetchSubscriptionStatus,
  openBillingPortal,
  cancelStripeSubscription,
  StripeConfigResponse,
  StripeSubscriptionStatus,
} from '../lib/stripeService';
import { evaluateSubscriptionPolicy } from '../lib/subscriptionPolicy';
import { FEATURE_FLAGS } from '../config/featureFlags';
import { STRIPE_PLANS } from '../../config/plans.js';

interface PricingPageProps {
  onSelectPlan?: (planId: 'free' | 'start' | 'pro') => void;
  setScreen?: (screen: ScreenId) => void;
  currentPlan?: 'free' | 'start' | 'pro';
}

export const PricingPage: React.FC<PricingPageProps> = ({
  onSelectPlan,
  setScreen,
  currentPlan
}) => {
  const { 
    pricingStart, 
    pricingPro, 
    currencySymbol, 
    currency, 
    region, 
    regionalSettings,
    formatPrice 
  } = useRegional();

  const { userPlan, updateUserPlan, refreshSubscriptionStatus, user, isSuperAdmin } = useAuth();
  const normalizedAuthPlan = normalizeUserPlan(userPlan);
  const normalizedPropPlan = currentPlan ? normalizeUserPlan(currentPlan) : null;
  const effectiveCurrentPlan: 'free' | 'start' | 'pro' =
    normalizedAuthPlan === 'enterprise' || normalizedAuthPlan === 'pro'
      ? 'pro'
      : normalizedAuthPlan === 'start'
        ? 'start'
        : normalizedPropPlan === 'enterprise' || normalizedPropPlan === 'pro'
          ? 'pro'
          : normalizedPropPlan === 'start'
            ? 'start'
            : 'free';

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [activePlan, setActivePlan] = useState<'free' | 'start' | 'pro'>(() => effectiveCurrentPlan);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [stripeConfig, setStripeConfig] = useState<StripeConfigResponse | null>(null);
  const [subscriptionStatus, setSubscriptionStatus] = useState<StripeSubscriptionStatus | null>(null);
  const [processingPlanId, setProcessingPlanId] = useState<'start' | 'pro' | null>(null);
  const [isOpeningPortal, setIsOpeningPortal] = useState<boolean>(false);
  const [isSyncingPlan, setIsSyncingPlan] = useState<boolean>(false);
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const [cancelRequestRefund, setCancelRequestRefund] = useState<boolean>(false);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [isCanceling, setIsCanceling] = useState<boolean>(false);
  const isProcessingCheckout = processingPlanId !== null;

  useEffect(() => {
    setActivePlan(effectiveCurrentPlan);
  }, [effectiveCurrentPlan]);

  // Load Stripe config status and authoritative subscription status from backend
  useEffect(() => {
    getStripeConfig().then(cfg => setStripeConfig(cfg)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user?.uid) {
      setSubscriptionStatus(null);
      return;
    }
    fetchSubscriptionStatus(false).then(status => {
      if (status) {
        setSubscriptionStatus(status);
        if (!isSuperAdmin && status.isActive && (status.plan === 'start' || status.plan === 'pro')) {
          setActivePlan(status.plan);
          if (onSelectPlan) onSelectPlan(status.plan);
        }
      }
    }).catch(() => {});
  }, [user?.uid, isSuperAdmin]);

  const handleSyncSubscription = async () => {
    if (isSyncingPlan) return;
    setIsSyncingPlan(true);
    try {
      const status = await refreshSubscriptionStatus(true);
      if (status) {
        setSubscriptionStatus(status);
        if (status.isActive && (status.plan === 'start' || status.plan === 'pro')) {
          setActivePlan(status.plan);
          if (onSelectPlan) onSelectPlan(status.plan);
          triggerToast(`Abonnement ${status.plan.toUpperCase()} synchronisé — vos services sont actifs !`);
        } else {
          triggerToast('Statut vérifié auprès de Stripe : aucun abonnement actif détecté pour ce compte.');
        }
      } else {
        triggerToast('Impossible de contacter le serveur Stripe pour le moment.');
      }
    } finally {
      setIsSyncingPlan(false);
    }
  };

  const handleOpenBillingPortal = async () => {
    setIsOpeningPortal(true);
    try {
      const res = await openBillingPortal(subscriptionStatus?.stripeCustomerId || user?.stripeCustomerId);
      if (!res.success) {
        triggerToast(res.error || 'Impossible d’ouvrir le portail de gestion Stripe.');
      }
    } finally {
      setIsOpeningPortal(false);
    }
  };

  const regionConfig = REGIONS[region];
  const isAnnual = billingCycle === 'annual';
  const discountMultiplier = isAnnual ? 0.8 : 1.0;

  // Regional Pricing Logic according to specification
  const startPlanCfg = STRIPE_PLANS.find((p) => p.id === 'start');
  const proPlanCfg = STRIPE_PLANS.find((p) => p.id === 'pro');
  const freePlanCfg = STRIPE_PLANS.find((p) => p.id === 'free');

  const getPricing = () => {
    const pricingMap: Record<string, { start: number; pro: number; currency: string }> = {
      canada: { start: startPlanCfg?.priceCAD ?? 15, pro: proPlanCfg?.priceCAD ?? 30, currency: 'CAD' },
      afrique: { start: 1500, pro: 3000, currency: 'FCFA' },
      haiti: { start: 150, pro: 300, currency: 'HTG' }
    };
    
    return pricingMap[region] || { 
      start: pricingStart || startPlanCfg?.priceCAD || 15, 
      pro: pricingPro || proPlanCfg?.priceCAD || 30, 
      currency: currencySymbol || 'CAD' 
    };
  };

  const currentPricing = getPricing();
  const startMonthlyPrice = isAnnual && region === 'canada' && startPlanCfg
    ? startPlanCfg.priceCADYearlyMonthly
    : Math.round(currentPricing.start * discountMultiplier);
  const proMonthlyPrice = isAnnual && region === 'canada' && proPlanCfg
    ? proPlanCfg.priceCADYearlyMonthly
    : Math.round(currentPricing.pro * discountMultiplier);

  const livePolicy = subscriptionStatus?.isActive
    ? evaluateSubscriptionPolicy({
        plan: subscriptionStatus.plan,
        status: subscriptionStatus.status,
        startedAt: subscriptionStatus.startedAt || subscriptionStatus.policy?.startedAt || null,
        currentInterval: subscriptionStatus.planInterval || 'monthly',
        targetInterval: isAnnual ? 'yearly' : 'monthly',
        region,
      })
    : null;

  const isActiveStartUser = Boolean(
    subscriptionStatus?.isActive && subscriptionStatus.plan === 'start'
  );
  const upgradeDiffDisplay =
    livePolicy && livePolicy.upgradeMode === 'difference_only'
      ? (livePolicy.currency === 'xof'
          ? livePolicy.upgradeChargeAmountMinor
          : Number((livePolicy.upgradeChargeAmountMinor / 100).toFixed(2)))
      : null;

  const handleConfirmCancel = async () => {
    if (isCanceling) return;
    setIsCanceling(true);
    try {
      const res = await cancelStripeSubscription({
        requestRefund: Boolean(livePolicy?.refundEligible && cancelRequestRefund),
        reason: cancelReason.trim() || undefined,
      });
      if (!res.success) {
        triggerToast(res.error || 'Impossible d’annuler votre abonnement.');
        if (res.fallbackToPortal) {
          setShowCancelModal(false);
          await handleOpenBillingPortal();
        }
        return;
      }
      triggerToast(res.message || 'Abonnement annulé sans pénalité.');
      setShowCancelModal(false);
      setCancelRequestRefund(false);
      setCancelReason('');
      const refreshed = await refreshSubscriptionStatus(true);
      if (refreshed) setSubscriptionStatus(refreshed);
    } finally {
      setIsCanceling(false);
    }
  };

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleChoosePlan = async (planId: 'free' | 'start' | 'pro', planName: string) => {
    if (planId === 'free') {
      setActivePlan('free');
      try {
        localStorage.setItem('startbill_user_plan', 'free');
        localStorage.setItem('startbill_is_pro', 'false');
        window.dispatchEvent(new CustomEvent('startbill-plan-changed', { detail: { plan: 'free' } }));
      } catch {}
      if (onSelectPlan) onSelectPlan('free');
      try {
        await updateUserPlan('free');
      } catch (e) {
        console.warn('Notice updating free plan in AuthContext:', e);
      }
      triggerToast('Votre espace est désormais configuré sur le forfait Gratuit.');
      return;
    }

    if (!user?.uid) {
      triggerToast('Veuillez vous connecter pour souscrire à un forfait payant.');
      if (setScreen) setScreen('login');
      return;
    }

    // Paid plans (Start / Pro) MUST go through verified Stripe Checkout unless Super Admin preview
    if (stripeConfig?.isConfigured && stripeConfig?.keyType !== 'none') {
      try {
        setProcessingPlanId(planId);
        const res = await startStripeCheckout({
          planId,
          interval: isAnnual ? 'yearly' : 'monthly',
          region,
        });

        if (res.success && res.url) {
          return;
        }
        triggerToast(res.error || 'Impossible d’ouvrir la page de paiement sécurisée Stripe.');
      } catch (err: any) {
        triggerToast(err?.message || 'Erreur lors de la création de la session Stripe.');
      } finally {
        setProcessingPlanId(null);
      }
      return;
    }

    if (isSuperAdmin) {
      setActivePlan(planId);
      try {
        await updateUserPlan(planId);
      } catch {}
      if (onSelectPlan) onSelectPlan(planId);
      triggerToast(`Mode Administrateur : aperçu du forfait ${planName.toUpperCase()} activé.`);
      return;
    }

    triggerToast('Le paiement en ligne Stripe est requis pour activer ce forfait. Configurez Stripe dans Administration ou utilisez l’essai gratuit de 5 jours.');
  };

  const trialInfo = getFreeTrialInfo(user?.createdAt);

  const plans = [
    {
      id: 'free' as const,
      name: freePlanCfg?.name || 'Gratuit',
      badge: trialInfo.isActive ? `Essai 5 jours actif (${trialInfo.daysRemaining}j)` : (freePlanCfg?.badge || '5 jours d’essai offerts'),
      popular: false,
      price: 0,
      currencyDisplay: currentPricing.currency,
      period: '/ mois',
      description: freePlanCfg?.description || 'Factures illimitées pendant 5 jours pour découvrir la plateforme.',
      features: (freePlanCfg?.featureMatrix || []).map((item) => ({
        ...item,
        included: item.label === 'Téléchargement PDF' ? trialInfo.isActive : item.included,
        value: item.label === 'Téléchargement PDF' && trialInfo.isActive ? 'Disponible pendant l’essai' : item.value,
      })),
      buttonText: activePlan === 'free' 
        ? (trialInfo.isActive ? `Plan Actuel (Essai ${trialInfo.daysRemaining}j)` : 'Plan Actuel') 
        : 'Commencer l’essai gratuit (5 jours)',
      buttonVariant: 'secondary'
    },
    {
      id: 'start' as const,
      name: startPlanCfg?.name || 'Start',
      badge: startPlanCfg?.badge || 'Le plus populaire',
      popular: true,
      price: startMonthlyPrice,
      currencyDisplay: currentPricing.currency,
      period: '/ mois',
      description: startPlanCfg?.description || 'L’essentiel pour facturer efficacement.',
      features: startPlanCfg?.featureMatrix || [],
      buttonText: activePlan === 'start' ? 'Plan Actuel' : 'S’abonner à Start',
      buttonVariant: 'primary'
    },
    {
      id: 'pro' as const,
      name: proPlanCfg?.name || 'Pro',
      badge: proPlanCfg?.badge || 'Complet Pro',
      popular: false,
      price: proMonthlyPrice,
      currencyDisplay: currentPricing.currency,
      period: '/ mois',
      description: proPlanCfg?.description || 'Solution complète avec alertes, analyses et coaching.',
      features: proPlanCfg?.featureMatrix || [],
      buttonText:
        activePlan === 'pro'
          ? 'Plan Actuel'
          : isActiveStartUser && upgradeDiffDisplay !== null
            ? `Passer à Pro (différence : ${upgradeDiffDisplay.toLocaleString('fr-FR')} ${currentPricing.currency})`
            : isActiveStartUser
              ? `Passer à Pro (${(isAnnual ? proMonthlyPrice * 12 : proMonthlyPrice).toLocaleString('fr-FR')} ${currentPricing.currency})`
              : 'S’abonner à Pro',
      buttonVariant: 'dark'
    }
  ];

  const faqs = [
    {
      question: 'Comment fonctionnent le passage Start → Pro et les remboursements ?',
      answer: 'Durant les 14 premiers jours suivant la souscription au forfait Start, vous ne payez que la différence de prix pour passer au forfait Pro. À compter du 15e jour à 00 h 00 (HE), le forfait Pro est facturé intégralement sans crédit. Pour les annulations volontaires, toute demande de remboursement doit être soumise dans les 14 premiers jours : à compter du 15e jour à 00 h 00 (HE), aucun remboursement total ou partiel n’est accordé, mais vous conservez l’accès jusqu’à la fin de la période déjà payée.'
    },
    {
      question: 'Comment la devise est-elle adaptée à ma région ?',
      answer: `StartBill détecte automatiquement votre région (${regionConfig.name}). Les tarifs s’affichent directement en ${currency} (${currencySymbol}) pour vous offrir une transparence totale sans frais de conversion.`
    },
    {
      question: 'Quels sont les modes de paiement acceptés pour l’abonnement ?',
      answer: regionalSettings.platformPriority === 'mobile_first' 
        ? 'Nous acceptons Mobile Money (Orange Money, Wave, MTN, MonCash) ainsi que les cartes bancaires et espèces selon la région.'
        : 'Nous acceptons les cartes de crédit (Visa, MasterCard, Amex) ainsi que les prélèvements et virements bancaires.'
    },
    {
      question: 'Y a-t-il une période d’essai sans carte de crédit ?',
      answer: 'Oui. Le forfait Gratuit inclut clients, produits et dépenses illimités ainsi que 5 jours de factures illimitées sans carte de crédit requise. Tu ne paies que si tu choisis un forfait Start ou Pro.'
    },
    {
      question: 'Les taxes (TPS/TVQ/TVH) sont-elles incluses dans les prix affichés ?',
      answer: 'Non, les tarifs affichés sont hors taxes. Les taxes applicables (TPS, TVQ ou TVH selon votre province de facturation) sont calculées automatiquement sur la page de paiement Stripe et détaillées sur votre reçu.'
    }
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-12 font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-emerald-950 text-emerald-100 border border-emerald-700/60 px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-xs font-bold animate-in fade-in slide-in-from-top duration-300">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="text-center space-y-3 pt-4 flex flex-col items-center">
        <div className="mb-1">
          <StartBillLogo variant="horizontal" size="md" showTagline={true} />
        </div>

        <p className="text-xs font-semibold text-blue-700 tracking-wide">
          Tarification transparente en CAD · Taxes applicables (TPS/TVQ/TVH) calculées au paiement
        </p>

        <h1 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
          Des forfaits simples adaptés à votre croissance
        </h1>

        <p className="text-sm text-slate-600 max-w-xl mx-auto leading-relaxed font-medium">
          Que vous soyez travailleur autonome ou une PME en pleine expansion, choisissez le plan parfaitement calibré pour votre région.
        </p>

        {/* Region Indicator Chip */}
        <div className="pt-2 flex items-center justify-center gap-2 text-xs text-slate-500 font-bold">
          <span className="flex items-center gap-1 bg-slate-100 border border-slate-200 px-3 py-1 rounded-xl text-slate-700">
            <Globe className="w-3.5 h-3.5 text-blue-600" />
            Région : <strong>{regionConfig.name}</strong> ({currency})
          </span>
          {setScreen && FEATURE_FLAGS.MULTI_REGION_ENABLED && (
            <button 
              onClick={() => setScreen('choose_region')}
              className="text-blue-600 hover:underline text-xs font-bold"
            >
              Changer
            </button>
          )}
        </div>

        {/* 5-Day Free Trial Notice Banner */}
        <div className="pt-2 max-w-xl mx-auto">
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5 text-center">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-900">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
              <span>Version Gratuite : Produits, Dépenses et Clients illimités + 5 jours de factures illimitées</span>
            </span>
            <p className="text-[11px] text-slate-600 mt-0.5 font-medium">
              Crée tes produits, dépenses, clients et factures pour évaluer StartBill sur tes vrais dossiers.
            </p>
          </div>
        </div>

        {/* Billing Cycle Toggle */}
        <div className="pt-4 flex items-center justify-center gap-3">
          <span className={`text-xs font-bold transition ${!isAnnual ? 'text-slate-900 font-black' : 'text-slate-500'}`}>
            Facturation Mensuelle
          </span>

          <button
            onClick={() => setBillingCycle(isAnnual ? 'monthly' : 'annual')}
            className={`w-12 h-6 rounded-full p-0.5 transition-colors duration-200 ease-in-out cursor-pointer ${
              isAnnual ? 'bg-blue-600' : 'bg-slate-300'
            }`}
          >
            <div
              className={`w-5 h-5 rounded-full bg-white shadow-md transform transition-transform duration-200 ease-in-out ${
                isAnnual ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>

          <span className={`text-xs font-bold flex items-center gap-1.5 transition ${isAnnual ? 'text-slate-900 font-black' : 'text-slate-500'}`}>
            <span>Facturation Annuelle</span>
            <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black px-2 py-0.5 rounded-full">
              -20% Réduction
            </span>
          </span>
        </div>
      </div>

      {/* Authoritative Current Subscription Status Banner */}
      {user?.uid && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Votre abonnement actuel
            </div>
            <div className="flex items-center flex-wrap gap-2">
              <span className="text-lg font-black text-slate-900">
                {subscriptionStatus?.isActive
                  ? `StartBill ${subscriptionStatus.plan === 'pro' ? 'Pro' : 'Start'}`
                  : activePlan === 'pro'
                    ? 'StartBill Pro'
                    : activePlan === 'start'
                      ? 'StartBill Start'
                      : 'Aucun abonnement actif'}
              </span>
              {subscriptionStatus?.status === 'active' ? (
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                  Actif
                </span>
              ) : subscriptionStatus?.status === 'trialing' ? (
                <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-black uppercase">
                  Période d’essai
                </span>
              ) : subscriptionStatus?.status === 'past_due' ? (
                <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-black uppercase">
                  Paiement en retard
                </span>
              ) : subscriptionStatus?.status === 'canceled' ? (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                  Annulé
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-black uppercase">
                  Gratuit
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 font-medium">
              {subscriptionStatus?.currentPeriodEnd
                ? `${subscriptionStatus.cancelAtPeriodEnd ? 'Accès jusqu’au' : 'Prochain renouvellement le'} ${new Date(subscriptionStatus.currentPeriodEnd).toLocaleDateString('fr-CA', { year: 'numeric', month: 'long', day: 'numeric' })}`
                : subscriptionStatus?.status === 'past_due'
                  ? 'Veuillez mettre à jour votre carte de paiement dans le portail Stripe pour maintenir votre accès.'
                  : activePlan === 'free'
                    ? 'Choisissez un forfait Start ou Pro ci-dessous pour débloquer la facturation illimitée et les rapports ARC/RQ.'
                    : 'Paiements gérés et sécurisés via Stripe (CAD).'}
            </p>
            {subscriptionStatus?.isActive && livePolicy?.startedAt && (
              <p
                className={`text-[11px] font-semibold ${
                  livePolicy.isWithinFirst14Days ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {livePolicy.summaryMessageFr}
              </p>
            )}
          </div>

          <div className="flex items-center flex-wrap gap-2 shrink-0">
            <button
              type="button"
              disabled={isSyncingPlan}
              onClick={handleSyncSubscription}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 text-xs font-bold transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPlan ? 'animate-spin' : ''}`} />
              <span>{isSyncingPlan ? 'Vérification…' : 'Synchroniser'}</span>
            </button>
            {subscriptionStatus?.isActive && !subscriptionStatus?.cancelAtPeriodEnd && (
              <button
                type="button"
                onClick={() => {
                  setCancelRequestRefund(Boolean(livePolicy?.refundEligible));
                  setShowCancelModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition cursor-pointer"
              >
                <span>Annuler l’abonnement</span>
              </button>
            )}
            {(subscriptionStatus?.stripeCustomerId || user?.stripeCustomerId || subscriptionStatus?.isActive || subscriptionStatus?.status === 'past_due') && (
              <button
                type="button"
                disabled={isOpeningPortal}
                onClick={handleOpenBillingPortal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-black transition cursor-pointer"
              >
                {isOpeningPortal ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                <span>{isOpeningPortal ? 'Ouverture...' : 'Gérer mon abonnement'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Cancel & 14-Day Refund Policy Modal */}
      {showCancelModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isCanceling && setShowCancelModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Annuler mon abonnement
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Politique d’annulation et de remboursement StartBill (article 4)
                </p>
              </div>
              <button
                type="button"
                disabled={isCanceling}
                onClick={() => setShowCancelModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {livePolicy?.refundEligible ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900 space-y-2">
                <p className="font-bold">
                  Vous êtes dans les 14 premiers jours (jour {livePolicy.daysElapsed}/14).
                </p>
                <p className="text-[11px] leading-relaxed">
                  Votre annulation est admissible à une demande de remboursement jusqu’au{' '}
                  <strong>{livePolicy.lastEligibleDayLabelFr}</strong>.
                </p>
                <label className="flex items-center gap-2 pt-1 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={cancelRequestRefund}
                    onChange={(e) => setCancelRequestRefund(e.target.checked)}
                    className="rounded border-emerald-400 text-emerald-600"
                  />
                  <span>Demander aussi le remboursement (14 premiers jours)</span>
                </label>
              </div>
            ) : (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 space-y-1.5">
                <p className="font-bold">
                  Aucun remboursement applicable (délai de 14 jours expiré)
                </p>
                <p className="text-[11px] leading-relaxed">
                  {livePolicy?.cutoffLabelFr
                    ? `À compter du ${livePolicy.cutoffLabelFr}, aucun remboursement total ou partiel n’est accordé au titre d’une annulation volontaire.`
                    : 'À compter du 15e jour de souscription à 00 h 00 (HE), aucun remboursement total ou partiel n’est accordé.'}{' '}
                  Vous pouvez toutefois annuler sans pénalité et conserver l’accès jusqu’à la fin de la période déjà payée.
                </p>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Motif (optionnel)
              </label>
              <textarea
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ex. : pause temporaire de mon activité..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isCanceling}
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Conserver mon forfait
              </button>
              <button
                type="button"
                disabled={isCanceling}
                onClick={handleConfirmCancel}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-black cursor-pointer"
              >
                {isCanceling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isCanceling
                    ? 'Annulation...'
                    : livePolicy?.refundEligible && cancelRequestRefund
                      ? 'Annuler et demander remboursement'
                      : 'Confirmer l’annulation'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pricing Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
        {plans.map((plan) => {
          const isSelected = activePlan === plan.id;

          return (
            <div
              key={plan.id}
              className={`relative rounded-2xl p-6 flex flex-col justify-between transition-all duration-200 bg-white ${
                isSelected
                  ? 'border-2 border-blue-600 shadow-xl ring-4 ring-blue-500/10'
                  : 'border border-slate-200 shadow-sm hover:border-slate-300'
              }`}
            >
              {/* Active Plan Top Badge */}
              {isSelected && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-blue-600 text-white font-black text-[11px] px-3 py-1 rounded-full uppercase tracking-wider shadow-md whitespace-nowrap">
                  Forfait Actif
                </div>
              )}

              <div className="space-y-4">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-xl font-black text-slate-900">{plan.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5 font-medium">{plan.description}</p>
                  </div>
                  <span className={`text-[10px] font-bold px-2.5 py-1 rounded-lg ${
                    isSelected
                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                      : 'bg-slate-100 text-slate-600'
                  }`}>
                    {plan.badge}
                  </span>
                </div>

                {/* Price Display */}
                <div className="py-2">
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl sm:text-4xl font-black text-slate-900">
                      {plan.price === 0 ? '0' : plan.price.toLocaleString('fr-FR')}
                    </span>
                    <span className="text-lg font-black text-blue-600">
                      {plan.currencyDisplay}
                    </span>
                    <span className="text-xs font-bold text-slate-500">
                      {plan.period}
                    </span>
                  </div>
                  {plan.price > 0 && (
                    <div className="text-[11px] font-semibold text-slate-500 mt-1">
                      + taxes applicables{region === 'canada' ? ' (TPS/TVQ/TVH selon votre province)' : ''}
                    </div>
                  )}
                  {isAnnual && plan.price > 0 && (
                    <div className="text-[11px] text-emerald-600 font-bold mt-0.5">
                      Facturé annuellement ({(plan.price * 12).toLocaleString('fr-FR')} {plan.currencyDisplay}/an + taxes)
                    </div>
                  )}
                  {plan.id === 'pro' && isActiveStartUser && livePolicy && (
                    <div
                      className={`mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                        livePolicy.upgradeMode === 'difference_only'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      {livePolicy.upgradeMode === 'difference_only' && upgradeDiffDisplay !== null ? (
                        <>
                          Mise à niveau (jour {livePolicy.daysElapsed}/14) : payez seulement{' '}
                          <strong>{upgradeDiffDisplay.toLocaleString('fr-FR')} {currentPricing.currency}</strong>{' '}
                          (+ taxes) aujourd’hui, jusqu’au {livePolicy.lastEligibleDayLabelFr}.
                        </>
                      ) : (
                        <>
                          15e jour atteint{livePolicy.cutoffLabelFr ? ` (${livePolicy.cutoffLabelFr})` : ''} : tarif intégral Pro appliqué sans déduction Start.
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Features Checklist */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-extrabold uppercase text-slate-400 tracking-wider">
                    Matrice des fonctionnalités :
                  </div>
                  {plan.features.map((feat, idx) => (
                    <div
                      key={idx}
                      className={`flex items-center justify-between text-xs py-1.5 px-2 rounded-lg border-b border-slate-50 last:border-0 ${
                        feat.included ? '' : 'bg-slate-50/70 opacity-65'
                      }`}
                    >
                      <span className={feat.included ? 'text-slate-700 font-semibold' : 'text-slate-400 font-medium'}>
                        {feat.label}
                      </span>
                      <div className="flex items-center gap-1.5 font-bold shrink-0">
                        {feat.included ? (
                          <>
                            <span className="text-slate-900">{feat.value}</span>
                            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                          </>
                        ) : (
                          <>
                            <span className="text-slate-400">{feat.value}</span>
                            <X className="w-4 h-4 text-slate-300 shrink-0" />
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* CTA Button */}
              <div className="pt-6 mt-6 border-t border-slate-100">
                <button
                  disabled={isProcessingCheckout}
                  onClick={() => handleChoosePlan(plan.id, plan.name)}
                  className={`w-full py-3 px-4 rounded-xl text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-600 text-white shadow-md'
                      : plan.buttonVariant === 'primary'
                      ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-md'
                      : plan.buttonVariant === 'dark'
                      ? 'bg-slate-900 hover:bg-slate-800 text-white shadow-md'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200'
                  }`}
                >
                  {processingPlanId === plan.id ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                      <span>Connexion Stripe...</span>
                    </>
                  ) : isSelected ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-white" />
                      <span>{plan.buttonText}</span>
                    </>
                  ) : (
                    <>
                      <span>{plan.buttonText}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Feature Comparison Highlights */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <div className="text-xs font-bold text-blue-400 uppercase tracking-wider">Pourquoi StartBill Pro ?</div>
            <h3 className="text-xl font-black text-white mt-1">Conformité fiscale & Automatisation Totale</h3>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold bg-slate-800 text-slate-200 px-3 py-1.5 rounded-lg border border-slate-700">
            <ShieldCheck className="w-4 h-4 text-blue-400" aria-hidden="true" />
            <span>Résiliation en 1 clic, sans engagement</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div className="space-y-1.5">
            <div className="text-blue-300 font-bold text-sm flex items-center gap-1.5">
              <Zap className="w-4 h-4" aria-hidden="true" /> {FEATURE_FLAGS.MULTI_REGION_ENABLED ? 'Relances WhatsApp & SMS' : 'Relances par courriel'}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {FEATURE_FLAGS.MULTI_REGION_ENABLED
                ? 'Suis tes échéances et envoie tes rappels clients par WhatsApp, SMS ou courriel.'
                : 'Envoie des rappels courriel avant et après échéance et garde une vue claire sur tes soldes ouverts.'}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="text-blue-300 font-bold text-sm flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" /> Rapport TPS/TVQ/TVH (Canada)
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Calcul ventilé et sommaire trimestriel prêt pour ta déclaration auprès de Revenu Québec ou de l’ARC.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="text-blue-300 font-bold text-sm flex items-center gap-1.5">
              <CreditCard className="w-4 h-4" aria-hidden="true" /> {FEATURE_FLAGS.MULTI_REGION_ENABLED ? 'Paiements Mobile Money' : 'Encaissements CAD & Stripe'}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {FEATURE_FLAGS.MULTI_REGION_ENABLED
                ? 'Propose Orange Money, Wave, MTN et MonCash directement sur tes factures.'
                : 'Propose le Virement Interac et les cartes de crédit Stripe directement sur tes factures.'}
            </p>
          </div>
        </div>
      </div>

      {/* FAQ Section */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1">
          <h3 className="text-xl font-black text-slate-900">Questions fréquentes (FAQ)</h3>
          <p className="text-xs text-slate-500 font-medium">Tout ce que vous devez savoir avant de choisir votre plan</p>
        </div>

        <div className="space-y-3 max-w-3xl mx-auto">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="border border-slate-200 rounded-xl overflow-hidden transition"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full px-4 py-3.5 text-left text-xs font-semibold text-slate-900 bg-slate-50 hover:bg-slate-100 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>{faq.question}</span>
                  </span>
                  {isOpen ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
                </button>
                {isOpen && (
                  <div className="px-4 py-3 text-xs text-slate-600 bg-white border-t border-slate-100 font-medium leading-relaxed">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default PricingPage;
