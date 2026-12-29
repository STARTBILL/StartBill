import React, { useState, useEffect } from 'react';
import { Cookie, Check, X, Settings2, ExternalLink } from 'lucide-react';

interface CookieConsentBannerProps {
  onOpenLegalDoc?: (docId: string) => void;
}

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    __loadStartBillGTM?: () => void;
    __startbillGtmLoaded?: boolean;
  }
}

function updateGtagConsent(analytics: boolean, functional: boolean) {
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag('consent', 'update', {
      analytics_storage: analytics ? 'granted' : 'denied',
      functionality_storage: functional ? 'granted' : 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
  }
  if (analytics && typeof window !== 'undefined' && typeof window.__loadStartBillGTM === 'function') {
    window.__loadStartBillGTM();
  }
}

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({ onOpenLegalDoc }) => {
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [showPreferences, setShowPreferences] = useState<boolean>(false);
  const [analyticsConsent, setAnalyticsConsent] = useState<boolean>(false);
  const [functionalConsent, setFunctionalConsent] = useState<boolean>(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('startbill_cookie_consent');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          setAnalyticsConsent(Boolean(parsed.analytics));
          setFunctionalConsent(Boolean(parsed.functional));
          updateGtagConsent(Boolean(parsed.analytics), Boolean(parsed.functional));
        }
      } else {
        const timer = window.setTimeout(() => setIsVisible(true), 800);
        return () => window.clearTimeout(timer);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const handleReopen = () => {
      setShowPreferences(true);
      setIsVisible(true);
    };
    window.addEventListener('startbill-open-cookies', handleReopen);
    return () => window.removeEventListener('startbill-open-cookies', handleReopen);
  }, []);

  const persistConsent = (analytics: boolean, functional: boolean) => {
    try {
      localStorage.setItem(
        'startbill_cookie_consent',
        JSON.stringify({
          necessary: true,
          analytics,
          functional,
          date: new Date().toISOString(),
        })
      );
    } catch {}
    setAnalyticsConsent(analytics);
    setFunctionalConsent(functional);
    updateGtagConsent(analytics, functional);
    setIsVisible(false);
    setShowPreferences(false);
  };

  if (!isVisible) return null;

  return (
    <div
      role="region"
      aria-label="Gestion des témoins et de la confidentialité"
      className="fixed bottom-0 inset-x-0 z-50 p-3 sm:p-4"
    >
      <div className="max-w-4xl mx-auto bg-white border border-slate-200 text-slate-900 rounded-xl shadow-lg p-4 sm:p-5">
        {!showPreferences ? (
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start gap-3 max-w-2xl">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
                <Cookie className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <h2 className="font-semibold text-slate-900">Vie privée et témoins</h2>
                  <span className="text-xs text-slate-500">· Loi 25 &amp; LPRPDE</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  StartBill utilise des témoins essentiels pour la sécurité de ta session et la région fiscale active. Les témoins de mesure d’audience restent désactivés tant que tu ne donnes pas ton accord.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-blue-700">
                  <button
                    type="button"
                    onClick={() => onOpenLegalDoc?.('politique-cookies')}
                    className="hover:underline inline-flex items-center gap-1 font-medium cursor-pointer"
                  >
                    <span>Politique relative aux témoins</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenLegalDoc?.('politique-confidentialite')}
                    className="hover:underline font-medium cursor-pointer"
                  >
                    Politique de confidentialité
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto shrink-0 justify-end">
              <button
                type="button"
                onClick={() => setShowPreferences(true)}
                className="px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 rounded-lg border border-slate-300 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Personnaliser</span>
              </button>
              <button
                type="button"
                onClick={() => persistConsent(false, false)}
                className="px-3 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                Tout refuser
              </button>
              <button
                type="button"
                onClick={() => persistConsent(true, true)}
                className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                Tout accepter
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-blue-600" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">Préférences de témoins</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowPreferences(false)}
                className="text-slate-500 hover:text-slate-900 p-1 rounded-md cursor-pointer"
                aria-label="Fermer les préférences"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-900">
                    Témoins strictement nécessaires <span className="font-normal text-slate-500">· Toujours actifs</span>
                  </div>
                  <p className="text-slate-600">
                    Requis pour maintenir ta session, la sécurité Firebase et la province fiscale sélectionnée.
                  </p>
                </div>
                <span className="w-6 h-6 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center shrink-0" aria-hidden="true">
                  <Check className="w-3.5 h-3.5" />
                </span>
              </div>

              <label className="p-3 bg-white rounded-lg border border-slate-200 flex items-center justify-between gap-4 cursor-pointer">
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-900">Préférences et fonctionnalités</div>
                  <p className="text-slate-600">
                    Mémorisent tes choix d’affichage et d’entreprise active entre deux visites.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={functionalConsent}
                  onChange={(e) => setFunctionalConsent(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 shrink-0"
                />
              </label>

              <label className="p-3 bg-white rounded-lg border border-slate-200 flex items-center justify-between gap-4 cursor-pointer">
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-900">Mesure d’audience</div>
                  <p className="text-slate-600">
                    Statistiques agrégées pour détecter les erreurs et améliorer le produit (désactivées par défaut).
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={analyticsConsent}
                  onChange={(e) => setAnalyticsConsent(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 shrink-0"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowPreferences(false)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Retour
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => persistConsent(false, false)}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer"
                >
                  Refuser les optionnels
                </button>
                <button
                  type="button"
                  onClick={() => persistConsent(analyticsConsent, functionalConsent)}
                  className="px-4 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer"
                >
                  Enregistrer mes choix
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CookieConsentBanner;
