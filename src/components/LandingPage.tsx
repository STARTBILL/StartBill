import React, { useState } from 'react';
import {
  TrendingUp,
  ArrowRight,
  PlayCircle,
  ShieldCheck,
  Home,
  FileText,
  Users,
  BarChart2,
  BarChart3,
  Settings,
  CheckCircle2,
  Receipt,
  Globe,
  Clock,
  Landmark,
  Cookie,
} from 'lucide-react';
import { ScreenId } from '../types';
import { StartBillLogo, StartBillIcon } from './common/StartBillLogo';
import LegalModal from './LegalModal';
import CookieConsentBanner from './CookieConsentBanner';
import { LEGAL_COMPANY_INFO } from '../data/legalDocuments';
import { FEATURE_FLAGS, DEFAULT_ACTIVE_REGION } from '../config/featureFlags';

interface LandingPageProps {
  setScreen: (screen: ScreenId) => void;
  onSelectRegion?: (regionId: 'canada' | 'afrique' | 'haiti') => void;
  currentRegionId?: 'canada' | 'afrique' | 'haiti';
  triggerToast?: (msg: string) => void;
  onOpenLegalDoc?: (docId: string) => void;
}

export default function LandingPage({
  setScreen,
  onSelectRegion,
  triggerToast,
  onOpenLegalDoc,
}: LandingPageProps) {
  const [isLegalModalOpen, setIsLegalModalOpen] = useState<boolean>(false);
  const [activeLegalDocId, setActiveLegalDocId] = useState<string>('politique-confidentialite');

  const openLegalDocument = (docId: string) => {
    if (onOpenLegalDoc) {
      onOpenLegalDoc(docId);
      return;
    }
    setActiveLegalDocId(docId);
    setIsLegalModalOpen(true);
  };

  const handleReopenCookies = () => {
    window.dispatchEvent(new CustomEvent('startbill-open-cookies'));
  };

  const handleGetStarted = () => {
    if (!FEATURE_FLAGS.MULTI_REGION_ENABLED) {
      onSelectRegion?.(DEFAULT_ACTIVE_REGION);
      setScreen('login');
      return;
    }
    setScreen('choose_region');
  };

  const handleDemo = () => {
    triggerToast?.('Mode Découverte : explore les fonctionnalités de StartBill');
    if (!FEATURE_FLAGS.MULTI_REGION_ENABLED) {
      onSelectRegion?.(DEFAULT_ACTIVE_REGION);
      setScreen('login');
      return;
    }
    setScreen('choose_region');
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans flex flex-col justify-between selection:bg-blue-100 selection:text-blue-900">
      {/* Top Bar (3-zone contract) */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="inline-flex items-center cursor-pointer whitespace-nowrap shrink-0"
            aria-label="StartBill — Accueil"
          >
            <StartBillLogo variant="horizontal" size="sm" showTagline={false} />
          </button>

          <nav aria-label="Navigation principale" className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#fonctionnalites" className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0">
              Fonctionnalités
            </a>
            <a href="#taxes-canada" className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0">
              Taxes Canada
            </a>
            <button
              type="button"
              onClick={() => setScreen('pricing')}
              className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tarifs
            </button>
            <button
              type="button"
              onClick={() => setScreen('contact')}
              className="inline-flex items-center gap-1.5 text-blue-700 hover:text-blue-800 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Service client
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setScreen('login')}
              className="text-sm font-medium text-slate-700 hover:text-blue-600 px-3 py-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              Connexion
            </button>
            <button
              type="button"
              onClick={handleGetStarted}
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Démarrer</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full">
        {/* Hero Section */}
        <section aria-labelledby="hero-title" className="max-w-7xl mx-auto px-5 sm:px-8 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Column: Value Proposition */}
            <div className="lg:col-span-6 xl:col-span-7 flex flex-col items-center lg:items-start text-center lg:text-left space-y-6">
              <p className="text-xs font-semibold text-blue-700 tracking-wide">
                Ton assistant financier · Canada (CAD) · ARC &amp; Revenu Québec
              </p>

              <h1
                id="hero-title"
                className="text-4xl sm:text-5xl lg:text-6xl font-bold text-slate-900 tracking-tight leading-[1.1] text-balance"
              >
                Facture aujourd’hui,{' '}
                <span className="text-blue-600">respire demain.</span>
              </h1>

              <p className="text-base sm:text-lg text-slate-600 max-w-xl leading-relaxed">
                Crée tes factures en dollars canadiens, applique les taux de TPS, TVQ ou TVH selon la province de ton client, suis tes paiements par Virement Interac ou Stripe et prépare tes rapports trimestriels ARC et Revenu Québec.
              </p>

              {/* 3 Concrete Proofs (unboxed metadata) */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-4 gap-y-2 text-xs sm:text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                  TPS 5 %, TVQ 9,975 % et TVH par province
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                  Interac, virement bancaire et Stripe
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => openLegalDocument('politique-confidentialite')}
                    className="underline decoration-slate-300 underline-offset-4 hover:text-blue-700 hover:decoration-blue-600 transition-colors cursor-pointer"
                  >
                    Conforme Loi 25
                  </button>
                </span>
              </div>

              {/* Action Buttons */}
              <div className="w-full sm:w-auto flex flex-col sm:flex-row items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleGetStarted}
                  className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3.5 px-6 rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer text-sm whitespace-nowrap"
                >
                  <span>Créer un compte gratuit</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={handleDemo}
                  className="w-full sm:w-auto bg-white hover:bg-blue-50 text-blue-700 font-semibold py-3.5 px-6 rounded-lg border border-blue-200 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer text-sm whitespace-nowrap"
                >
                  <PlayCircle className="w-4 h-4 text-blue-600" aria-hidden="true" />
                  <span>Explorer l’interface</span>
                </button>
              </div>

              {/* 3 Benefits */}
              <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-5 pt-6 border-t border-slate-200">
                <div className="flex flex-col items-center lg:items-start text-center lg:text-left space-y-1.5">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                    <Clock className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900">Gagne du temps</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Clients, produits et taux provinciaux déjà enregistrés sur chaque nouvelle facture.
                  </p>
                </div>

                <div className="flex flex-col items-center lg:items-start text-center lg:text-left space-y-1.5">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900">Suis tes paiements</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Vois les factures payées, en attente ou en retard et envoie tes relances par courriel.
                  </p>
                </div>

                <div className="flex flex-col items-center lg:items-start text-center lg:text-left space-y-1.5">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900">Pilote ton activité</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Revenus hors taxes, dépenses admissibles et taxes nettes à remettre regroupés au même endroit.
                  </p>
                </div>
              </div>
            </div>

            {/* Right Column: Clearly Labeled Illustrative Dashboard Preview */}
            <div className="lg:col-span-6 xl:col-span-5 w-full">
              <figure
                aria-label="Aperçu illustratif du tableau de bord StartBill avec données fictives d'exemple"
                className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
              >
                {/* Preview Label Bar */}
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Aperçu illustratif</span>
                  <span>Données d’exemple (CAD)</span>
                </div>

                <div className="p-4 sm:p-5 flex gap-3 sm:gap-4 text-left">
                  {/* Mini Sidebar */}
                  <div className="w-9 flex flex-col items-center justify-between py-1 border-r border-slate-100 pr-2.5 shrink-0" aria-hidden="true">
                    <div className="space-y-3 flex flex-col items-center">
                      <div className="w-7 h-7 flex items-center justify-center shrink-0">
                        <StartBillIcon className="w-full h-full" />
                      </div>
                      <div className="w-7 h-7 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center">
                        <Home className="w-3.5 h-3.5" />
                      </div>
                      <FileText className="w-4 h-4 text-slate-400" />
                      <Users className="w-4 h-4 text-slate-400" />
                      <BarChart2 className="w-4 h-4 text-slate-400" />
                    </div>
                    <Settings className="w-4 h-4 text-slate-400" />
                  </div>

                  {/* Preview Body */}
                  <div className="flex-1 min-w-0 space-y-4">
                    <div>
                      <div className="text-sm font-bold text-slate-900">Tableau de bord</div>
                      <div className="text-xs text-slate-500">Exemple de période trimestrielle · Québec</div>
                    </div>

                    <div className="grid grid-cols-12 gap-3">
                      <div className="col-span-6 space-y-2.5">
                        <div className="bg-slate-50 rounded-lg p-3 border border-slate-200 space-y-1">
                          <div className="text-[11px] text-slate-600 font-medium">Revenus facturés HT</div>
                          <div className="text-base font-bold text-slate-900 tabular-nums">12 450,00 $</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">TPS/TVQ : 1 864,39 $</div>

                          <div className="h-7 w-full pt-1" aria-hidden="true">
                            <svg viewBox="0 0 100 24" className="w-full h-full overflow-visible">
                              <defs>
                                <linearGradient id="startbillBlueGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.2" />
                                  <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
                                </linearGradient>
                              </defs>
                              <path
                                d="M 0,18 C 15,18 20,12 35,14 C 50,16 60,8 75,10 C 85,11 92,4 100,5 L 100,24 L 0,24 Z"
                                fill="url(#startbillBlueGrad)"
                              />
                              <path
                                d="M 0,18 C 15,18 20,12 35,14 C 50,16 60,8 75,10 C 85,11 92,4 100,5"
                                fill="none"
                                stroke="#2563EB"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                              />
                            </svg>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200">
                            <div className="text-[11px] text-slate-500">Factures</div>
                            <div className="text-sm font-bold text-slate-900 tabular-nums">24</div>
                          </div>
                          <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200">
                            <div className="text-[11px] text-slate-500">Clients</div>
                            <div className="text-sm font-bold text-slate-900 tabular-nums">18</div>
                          </div>
                        </div>
                      </div>

                      <div className="col-span-6 space-y-2">
                        <div className="text-[11px] font-semibold text-slate-600">Exemples de factures</div>

                        <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">Boulangerie Nord</div>
                            <div className="text-[11px] text-slate-500 tabular-nums">FACT-045</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-semibold text-slate-900 tabular-nums">2 400 $</div>
                            <div className="text-[11px] text-emerald-700 font-medium">Payée</div>
                          </div>
                        </div>

                        <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">Atelier Saint-Laurent</div>
                            <div className="text-[11px] text-slate-500 tabular-nums">FACT-044</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-semibold text-slate-900 tabular-nums">1 850 $</div>
                            <div className="text-[11px] text-blue-700 font-medium">Envoyée</div>
                          </div>
                        </div>

                        <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">Clinique Rive-Sud</div>
                            <div className="text-[11px] text-slate-500 tabular-nums">FACT-043</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-semibold text-slate-900 tabular-nums">950 $</div>
                            <div className="text-[11px] text-amber-800 font-medium">Échéance 7 j</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <figcaption className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                  Montants et clients fictifs présentés uniquement pour illustrer la mise en page de l’application.
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* Dedicated Audience & Compliance Section */}
        <section
          id="taxes-canada"
          aria-labelledby="audience-heading"
          className="w-full bg-slate-50 border-y border-slate-200 py-12"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-3">
              <p className="text-xs font-semibold text-blue-700">Conçu spécialement pour le Canada</p>
              <h2 id="audience-heading" className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
                Travailleurs autonomes, consultants et PME de toutes les provinces
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                StartBill applique les règles de facturation et de taxes canadiennes sans tableur à maintenir. Tu peux consulter le détail de nos engagements de confidentialité et de sécurité avant même de créer un compte.
              </p>
              <div className="pt-1 flex flex-wrap gap-4 text-sm font-semibold">
                <button
                  type="button"
                  onClick={() => openLegalDocument('politique-confidentialite')}
                  className="text-blue-700 hover:underline inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Conformité Loi 25 &amp; confidentialité</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLegalDocument('mentions-legales')}
                  className="text-slate-700 hover:text-blue-700 hover:underline cursor-pointer"
                >
                  Mentions légales
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Landmark className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                  <span>Mécanisme TPS / TVQ / TVH</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Selon la province fiscale sélectionnée (ex. Québec : TPS 5 % + TVQ 9,975 % ; Ontario : TVH 13 % ; provinces atlantiques : TVH 14 %–15 %), chaque ligne hors taxes est calculée et ventilée séparément sur la facture PDF avec tes numéros TPS/TVQ.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                  <span>Protection des renseignements (Loi 25)</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Données cloisonnées par compte utilisateur, traceurs non essentiels refusés par défaut et responsable de la protection des renseignements personnels désigné ({LEGAL_COMPANY_INFO.dpoName}). Les calculs servent à l’organisation comptable et ne remplacent pas un CPA.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4 Features Grid */}
        <section
          id="fonctionnalites"
          aria-labelledby="features-heading"
          className="max-w-7xl mx-auto px-5 sm:px-8 py-14"
        >
          <div className="max-w-2xl mb-10 space-y-2">
            <p className="text-xs font-semibold text-blue-700">Fonctionnalités principales</p>
            <h2 id="features-heading" className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
              Quatre outils calibrés pour la facturation et la fiscalité canadiennes
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <article className="bg-white rounded-xl p-6 border border-slate-200 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                <FileText className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">Facturation PDF Conforme</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Génère des factures PDF avec sous-total HT, TPS/TVQ ou TVH ventilées par province, échéances, conditions et tes numéros de taxes.
              </p>
            </article>

            <article className="bg-white rounded-xl p-6 border border-slate-200 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                <Receipt className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">Dépenses &amp; Justificatifs</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Classe tes dépenses d’affaires, joins tes reçus et cumule les taxes payées (CTI/RTI) pour préparer ta période de déclaration.
              </p>
            </article>

            <article className="bg-white rounded-xl p-6 border border-slate-200 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                <Globe className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">Paiements Canadiens &amp; CAD</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Suis tes encaissements en dollars canadiens par Virement Interac, virement bancaire, cartes Stripe ou import CSV de terminal de paiement.
              </p>
            </article>

            <article className="bg-white rounded-xl p-6 border border-slate-200 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                <BarChart3 className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">Déclarations &amp; Impôts</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Obtiens des sommaires trimestriels et annuels prêts à transmettre à ton comptable ou à reporter dans Mon dossier ARC et Revenu Québec.
              </p>
            </article>
          </div>
        </section>

        {/* Final CTA */}
        <section aria-labelledby="cta-heading" className="max-w-7xl mx-auto px-5 sm:px-8 pb-16">
          <div className="bg-blue-600 text-white rounded-xl p-8 sm:p-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <h2 id="cta-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-balance">
                Teste StartBill gratuitement sur tes prochaines factures
              </h2>
              <p className="text-sm sm:text-base text-blue-100 leading-relaxed">
                Le forfait Gratuit inclut clients, produits et dépenses illimités ainsi que 5 jours de factures illimitées. Aucun engagement.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto shrink-0">
              <button
                type="button"
                onClick={handleGetStarted}
                className="bg-white hover:bg-blue-50 text-blue-700 font-semibold py-3 px-6 rounded-lg inline-flex items-center justify-center gap-2 transition-colors text-sm cursor-pointer whitespace-nowrap"
              >
                <span>Créer mon compte</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setScreen('pricing')}
                className="bg-blue-700 hover:bg-blue-800 text-white font-semibold py-3 px-6 rounded-lg border border-blue-500 transition-colors text-sm cursor-pointer whitespace-nowrap"
              >
                Voir les tarifs
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="w-full border-t border-slate-200 bg-white py-8 font-sans">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-6">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <StartBillLogo variant="horizontal" size="xs" showTagline={true} />
              <p className="text-xs text-slate-600 tabular-nums">
                © 2026 {LEGAL_COMPANY_INFO.name} — Société fédérale n° {LEGAL_COMPANY_INFO.federalNumber}
              </p>
            </div>

            <nav aria-label="Liens utiles et juridiques" className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-xs font-medium text-slate-700">
              <button type="button" onClick={() => setScreen('pricing')} className="hover:text-blue-600 transition-colors cursor-pointer">
                Tarifs
              </button>
              <button type="button" onClick={() => setScreen('contact')} className="hover:text-blue-600 transition-colors cursor-pointer font-semibold text-blue-700">
                Service client
              </button>
              <button type="button" onClick={() => openLegalDocument('politique-confidentialite')} className="hover:text-blue-600 transition-colors cursor-pointer">
                Confidentialité (Loi 25)
              </button>
              <button type="button" onClick={() => openLegalDocument('cgu')} className="hover:text-blue-600 transition-colors cursor-pointer">
                CGU / CGV
              </button>
              <button type="button" onClick={() => openLegalDocument('mentions-legales')} className="hover:text-blue-600 transition-colors cursor-pointer">
                Mentions légales
              </button>
              <button
                type="button"
                onClick={handleReopenCookies}
                className="hover:text-blue-600 transition-colors inline-flex items-center gap-1 cursor-pointer"
              >
                <Cookie className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                <span>Gérer les cookies</span>
              </button>
            </nav>
          </div>
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Service client :{' '}
              <a href={`mailto:${LEGAL_COMPANY_INFO.supportEmail}`} className="text-blue-700 font-semibold hover:underline">
                {LEGAL_COMPANY_INFO.supportEmail}
              </a>
              {' · '}
              Contact général :{' '}
              <a href={`mailto:${LEGAL_COMPANY_INFO.email}`} className="text-blue-700 font-semibold hover:underline">
                {LEGAL_COMPANY_INFO.email}
              </a>
            </span>
            <span>
              {LEGAL_COMPANY_INFO.headquarters} · DPO : {LEGAL_COMPANY_INFO.dpoName}
            </span>
          </div>
        </div>
      </footer>

      <LegalModal
        isOpen={isLegalModalOpen}
        onClose={() => setIsLegalModalOpen(false)}
        initialDocId={activeLegalDocId}
        triggerToast={triggerToast}
      />

      <CookieConsentBanner onOpenLegalDoc={(docId) => openLegalDocument(docId)} />
    </div>
  );
}
