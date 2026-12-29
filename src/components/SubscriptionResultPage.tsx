import React, { useEffect, useState, useRef } from 'react';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  ArrowRight,
  CreditCard,
  AlertTriangle,
  Calendar,
  ShieldCheck,
} from 'lucide-react';
import { ScreenId } from '../types';
import { useAuth } from '../context/AuthContext';
import {
  verifyStripeCheckoutSession,
  openBillingPortal,
  VerifiedCheckoutResult,
} from '../lib/stripeService';
import { getPlanConfigById } from '../../config/plans.js';

interface SubscriptionResultPageProps {
  mode: 'success' | 'cancel';
  setScreen: (screen: ScreenId) => void;
  onPlanActivated?: (planId: 'start' | 'pro') => void;
}

export const SubscriptionResultPage: React.FC<SubscriptionResultPageProps> = ({
  mode,
  setScreen,
  onPlanActivated,
}) => {
  const { firebaseUser, loading: authLoading, updateUserPlan, refreshSubscriptionStatus } = useAuth();
  const [verifying, setVerifying] = useState<boolean>(mode === 'success');
  const [result, setResult] = useState<VerifiedCheckoutResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isOpeningPortal, setIsOpeningPortal] = useState<boolean>(false);
  const verifiedRef = useRef<string | null>(null);

  useEffect(() => {
    if (mode !== 'success') {
      setVerifying(false);
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('session_id') || '';

    if (!sessionId) {
      setVerifying(false);
      setErrorMessage('Identifiant de session Stripe manquant dans l’URL de retour.');
      return;
    }

    if (!firebaseUser || firebaseUser.isAnonymous) {
      return;
    }

    if (verifiedRef.current === sessionId) {
      return;
    }
    verifiedRef.current = sessionId;

    setVerifying(true);
    setErrorMessage(null);

    verifyStripeCheckoutSession(sessionId)
      .then(async (res) => {
        if (!res.verified || !res.planId) {
          setErrorMessage(res.error || 'Le paiement Stripe n’a pas encore été confirmé.');
          setVerifying(false);
          return;
        }
        setResult(res);
        try {
          await updateUserPlan(res.planId, {
            stripeSessionId: sessionId,
            stripeCustomerId: res.customerId,
            stripeSubscriptionId: res.subscriptionId,
          });
          window.dispatchEvent(new CustomEvent('startbill-plan-changed', { detail: { plan: res.planId } }));
          if (onPlanActivated) onPlanActivated(res.planId);
        } catch (activationErr) {
          console.warn('[SubscriptionResultPage] Direct plan activation fallback:', activationErr);
          await refreshSubscriptionStatus(true).catch(() => {});
          window.dispatchEvent(new CustomEvent('startbill-plan-changed', { detail: { plan: res.planId } }));
          if (onPlanActivated) onPlanActivated(res.planId);
        }
        setVerifying(false);
      })
      .catch((err: any) => {
        setErrorMessage(err?.message || 'Impossible de vérifier votre session Stripe pour le moment.');
        setVerifying(false);
      });
  }, [mode, firebaseUser]);

  const navigateClean = (target: ScreenId, path: string) => {
    try {
      window.history.replaceState({}, '', `${path}#${target}`);
    } catch {}
    setScreen(target);
  };

  const handleOpenPortal = async () => {
    setIsOpeningPortal(true);
    try {
      const res = await openBillingPortal(result?.customerId);
      if (!res.success) {
        setErrorMessage(res.error || 'Impossible d’ouvrir le portail client Stripe.');
      }
    } finally {
      setIsOpeningPortal(false);
    }
  };

  const planConfig = result?.planId ? getPlanConfigById(result.planId) : null;
  const formattedPeriodEnd = result?.currentPeriodEnd
    ? new Date(result.currentPeriodEnd).toLocaleDateString('fr-CA', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;

  if (mode === 'cancel') {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center shadow-sm space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
            <XCircle className="w-9 h-9 text-amber-600" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black text-slate-900">Abonnement annulé</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Le processus de paiement Stripe a été interrompu. Aucun montant n’a été débité et votre forfait actuel reste inchangé.
            </p>
          </div>
          <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
            <button
              type="button"
              onClick={() => navigateClean('pricing', '/abonnement')}
              className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <CreditCard className="w-4 h-4" />
              <span>Revenir aux forfaits</span>
            </button>
            <button
              type="button"
              onClick={() => navigateClean('dashboard', '/')}
              className="px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition cursor-pointer"
            >
              Retour au tableau de bord
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-12">
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center shadow-sm space-y-6">
        {verifying ? (
          <>
            <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto">
              <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-black text-slate-900">Vérification du paiement…</h1>
              <p className="text-sm text-slate-600">
                StartBill confirme votre abonnement directement auprès de Stripe. Merci de patienter un instant.
              </p>
            </div>
            {!authLoading && (!firebaseUser || firebaseUser.isAnonymous) && (
              <button
                type="button"
                onClick={() => setScreen('login')}
                className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-black cursor-pointer"
              >
                Se connecter pour finaliser
              </button>
            )}
          </>
        ) : errorMessage ? (
          <>
            <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-9 h-9 text-rose-600" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-black text-slate-900">Confirmation en attente</h1>
              <p className="text-sm text-slate-600 leading-relaxed">{errorMessage}</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
              <button
                type="button"
                onClick={() => navigateClean('pricing', '/abonnement')}
                className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition cursor-pointer"
              >
                Voir mon abonnement
              </button>
              <button
                type="button"
                onClick={() => navigateClean('dashboard', '/')}
                className="px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition cursor-pointer"
              >
                Tableau de bord
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9 text-emerald-600" />
            </div>
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Paiement vérifié par Stripe</span>
              </div>
              <h1 className="text-2xl font-black text-slate-900">
                Bienvenue sur StartBill {planConfig?.name || result?.planId?.toUpperCase()} !
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Votre abonnement est maintenant actif. Toutes les fonctionnalités incluses dans votre forfait sont débloquées sur votre compte.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Forfait activé</span>
                <span className="font-black text-slate-900">
                  StartBill {planConfig?.name || result?.planId?.toUpperCase()}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Statut</span>
                <span className="font-black text-emerald-700">
                  {result?.status === 'trialing' ? 'Période d’essai active' : 'Actif'}
                </span>
              </div>
              {result?.planInterval && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-semibold">Cycle de facturation</span>
                  <span className="font-bold text-slate-800">
                    {result.planInterval === 'yearly' ? 'Annuel' : 'Mensuel'}
                  </span>
                </div>
              )}
              {formattedPeriodEnd && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-semibold flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" /> Prochaine échéance
                  </span>
                  <span className="font-bold text-slate-800">{formattedPeriodEnd}</span>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
              <button
                type="button"
                onClick={() => navigateClean('dashboard', '/')}
                className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Accéder au tableau de bord</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={isOpeningPortal}
                onClick={handleOpenPortal}
                className="px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <CreditCard className="w-4 h-4" />
                <span>{isOpeningPortal ? 'Ouverture...' : 'Gérer mon abonnement'}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default SubscriptionResultPage;
