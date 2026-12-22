import React, { useState } from 'react';
import { 
  Eye, 
  EyeOff, 
  AlertCircle, 
  Check, 
  ShieldCheck, 
  Sparkles,
  ArrowRight,
  ChevronLeft,
  CheckCircle2,
  Mail,
  User,
  Building2,
  Zap,
  Globe,
  Star
} from 'lucide-react';
import { ScreenId } from '../types';
import { useRegional } from '../context/RegionalContext';
import { REGIONS } from '../data/regions';
import { useAuth } from '../context/AuthContext';
import { isSuperAdminEmail } from '../lib/authSecurity';
import { StartBillLogo } from './common/StartBillLogo';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { FEATURE_FLAGS, isRegionEnabled, resolveActiveRegion } from '../config/featureFlags';

interface LoginPageProps {
  setScreen: (screen: ScreenId) => void;
  triggerToast: (msg: string) => void;
  currentUser?: any;
}

export default function LoginPage({
  setScreen,
  triggerToast,
  currentUser
}: LoginPageProps) {
  const { region: activeRegion, setRegion: setActiveRegion } = useRegional();
  const { loginWithEmail, registerWithEmail, user: authUser, firebaseUser, signOutUser } = useAuth();

  // If user is already authenticated (e.g. page refreshed while logged in),
  // redirect them immediately instead of staying stuck on the login page!
  const effectiveUser = authUser || currentUser;
  const isAlreadyLoggedIn = Boolean(
    (authUser && !authUser.isAnonymous) || 
    (currentUser && currentUser.email && !currentUser.isAnonymous) ||
    (firebaseUser && !firebaseUser.isAnonymous)
  );

  React.useEffect(() => {
    if (isAlreadyLoggedIn) {
      const email = authUser?.email || currentUser?.email || firebaseUser?.email || '';
      const isSuper = Boolean(authUser?.isSuperAdmin || isSuperAdminEmail(email));
      const targetScreen = isSuper ? 'admin' : 'dashboard';
      const timer = setTimeout(() => {
        setScreen(targetScreen);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isAlreadyLoggedIn, authUser, currentUser, firebaseUser, setScreen]);

  const [authMode, setAuthMode] = useState<'login' | 'signup'>('signup');

  // Form states
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [signupRegion, setSignupRegion] = useState<'canada' | 'afrique' | 'haiti'>(() => resolveActiveRegion(activeRegion));
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(true);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isResetMode, setIsResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSuccessMessage, setResetSuccessMessage] = useState('');
  const [isResetLoading, setIsResetLoading] = useState(false);
  const [resetCooldownSec, setResetCooldownSec] = useState(0);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState<number>(0);
  const [lockoutRemainingSec, setLockoutRemainingSec] = useState<number>(0);

  React.useEffect(() => {
    if (resetCooldownSec <= 0) return;
    const timer = setInterval(() => {
      setResetCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resetCooldownSec]);

  React.useEffect(() => {
    if (!lockoutUntil || lockoutUntil <= Date.now()) {
      setLockoutRemainingSec(0);
      return;
    }
    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setLockoutRemainingSec(remaining);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [lockoutUntil]);

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setResetSuccessMessage('');

    const targetEmail = (resetEmail || email).trim().toLowerCase();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      setErrorMessage('Veuillez entrer une adresse courriel valide.');
      return;
    }

    if (resetCooldownSec > 0) return;

    setIsResetLoading(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setResetSuccessMessage(
        'Si un compte est associé à cette adresse, un lien de réinitialisation vient d’être envoyé. Vérifiez votre boîte de réception ainsi que vos courriels indésirables.'
      );
      setResetCooldownSec(30);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/user-not-found') {
        // Generic message to prevent account enumeration
        setResetSuccessMessage(
          'Si un compte est associé à cette adresse, un lien de réinitialisation vient d’être envoyé. Vérifiez votre boîte de réception ainsi que vos courriels indésirables.'
        );
        setResetCooldownSec(30);
      } else if (code === 'auth/invalid-email') {
        setErrorMessage('Adresse courriel invalide. Veuillez vérifier votre saisie.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMessage('Trop de tentatives. Veuillez patienter quelques minutes avant de réessayer.');
      } else if (code === 'auth/network-request-failed') {
        setErrorMessage('Problème de connexion réseau. Vérifiez votre accès Internet et réessayez.');
      } else {
        setErrorMessage('Impossible d’envoyer le lien de réinitialisation pour le moment. Veuillez réessayer.');
      }
    } finally {
      setIsResetLoading(false);
    }
  };

  const regionDemonym = 
    activeRegion === 'canada' ? 'canadiens' :
    activeRegion === 'afrique' ? 'africains' : 'haïtiens';

  // Real-time password requirement analysis (Firebase Auth policy)
  const hasMinLength = password.length >= 8;
  const hasUpperCase = /[A-Z]/.test(password);
  const hasLowerCase = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecialChar = /[^A-Za-z0-9]/.test(password);
  const passwordCriteriaCount = [hasMinLength, hasUpperCase, hasLowerCase, hasNumber, hasSpecialChar].filter(Boolean).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (authMode === 'signup') {
      if (!firstName.trim() || !lastName.trim()) {
        setErrorMessage('Veuillez renseigner votre prénom et votre nom.');
        return;
      }
      if (!termsAccepted) {
        setErrorMessage('Veuillez accepter les conditions d’utilisation.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Les mots de passe ne correspondent pas.');
        return;
      }
      if (password.length < 8) {
        setErrorMessage('Le mot de passe doit comporter au moins 8 caractères.');
        return;
      }
      if (!/[A-Z]/.test(password)) {
        setErrorMessage('Le mot de passe doit comporter au moins une lettre majuscule (A-Z).');
        return;
      }
      if (!/[a-z]/.test(password)) {
        setErrorMessage('Le mot de passe doit comporter au moins une lettre minuscule (a-z).');
        return;
      }
      if (!/[^A-Za-z0-9]/.test(password)) {
        setErrorMessage('Le mot de passe doit comporter au moins un caractère spécial (ex: ! @ # $ % & * ?).');
        return;
      }
    } else {
      if (!email.trim() || !password) {
        setErrorMessage('Veuillez saisir votre courriel et votre mot de passe.');
        return;
      }
    }

    if (authMode === 'login' && lockoutUntil > Date.now()) {
      const waitSec = Math.max(1, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setErrorMessage(`Trop de tentatives infructueuses. Patientez ${waitSec} secondes avant de réessayer.`);
      return;
    }

    setIsLoading(true);
    try {
      if (authMode === 'signup') {
        if (!signupRegion) {
          setErrorMessage('Veuillez obligatoirement sélectionner votre région d’exploitation.');
          return;
        }
        const fullName = `${firstName.trim()} ${lastName.trim()}`;
        await registerWithEmail(email, password, {
          fullName,
          companyName: companyName.trim() || undefined,
          phone: phone.trim() || undefined,
          region: signupRegion
        });
        setActiveRegion(signupRegion);

        triggerToast(`Compte créé avec succès (${REGIONS[signupRegion].name}) ! Bienvenue sur StartBill.`);
        setScreen('company_setup');
      } else {
        // Mode Login
        const profile = await loginWithEmail(email, password);
        setFailedAttempts(0);
        setLockoutUntil(0);
        if (profile.isSuperAdmin) {
          triggerToast('Connexion Super Administrateur confirmée !');
          setScreen('admin');
        } else {
          triggerToast(`Heureux de vous revoir, ${profile.fullName || profile.email} !`);
          setScreen('dashboard');
        }
      }
    } catch (err: any) {
      console.error('Auth error:', err);
      if (authMode === 'login') {
        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);
        if (nextAttempts >= 5) {
          const cooldownSeconds = Math.min(300, 30 * Math.pow(2, Math.floor((nextAttempts - 5) / 2)));
          setLockoutUntil(Date.now() + cooldownSeconds * 1000);
        }
      }
      if (err.code === 'auth/email-already-in-use') {
        setErrorMessage('Cette adresse courriel est déjà utilisée. Connectez-vous.');
      } else if (err.code === 'auth/too-many-requests') {
        setLockoutUntil(Date.now() + 60000);
        setErrorMessage('Trop de tentatives de connexion détectées. Par sécurité, veuillez patienter 60 secondes avant de réessayer.');
      } else if (err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
        setErrorMessage('Courriel ou mot de passe incorrect.');
      } else if (err.code === 'auth/password-does-not-meet-requirements' || err.code === 'auth/weak-password') {
        setErrorMessage('Sécurité requise : Le mot de passe doit comporter au moins 8 caractères, une majuscule et un caractère spécial (ex: !?#@).');
      } else if (err.code === 'auth/network-request-failed') {
        setErrorMessage('Erreur réseau. Veuillez vérifier votre connexion Internet.');
      } else {
        setErrorMessage(err.message || 'Une erreur est survenue lors de l’authentification.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col justify-between py-6 px-4 sm:px-6 selection:bg-blue-100 selection:text-blue-900">
      
      {/* Top Header */}
      <div className="w-full max-w-5xl mx-auto flex items-center justify-between mb-4">
        <button
          type="button"
          onClick={() => setScreen(FEATURE_FLAGS.MULTI_REGION_ENABLED ? 'choose_region' : 'landing')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
          <span>
            {FEATURE_FLAGS.MULTI_REGION_ENABLED
              ? `Région : ${REGIONS[activeRegion].name}`
              : 'Retour à l’accueil'}
          </span>
        </button>

        <div 
          className="cursor-pointer transition hover:opacity-90" 
          onClick={() => setScreen('landing')}
          title="StartBill - Ton assistant financier"
        >
          <StartBillLogo variant="horizontal" size="xs" showTagline={false} />
        </div>
      </div>

      {/* Main Container */}
      <div className="w-full max-w-5xl mx-auto flex-1 flex flex-col justify-center my-auto">
        <div className="bg-white rounded-3xl shadow-xl border border-slate-200/80 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          
          {/* Left Column: Branding (Desktop) */}
          <div className="hidden lg:flex lg:col-span-5 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-8 lg:p-10 flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none"></div>

            <div className="relative z-10 space-y-6">
              <div className="flex items-center justify-between">
                <StartBillLogo 
                  variant="horizontal" 
                  size="sm" 
                  theme="dark" 
                  showTagline={true} 
                />
                <span className="text-[10px] text-blue-300 font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/20 border border-blue-400/30">
                  {REGIONS[activeRegion].flag}
                </span>
              </div>

              <div>
                <h2 className="text-2xl font-black tracking-tight text-white leading-tight">
                  Facturez sans stress, encaissez plus vite.
                </h2>
                <p className="text-xs text-slate-300 font-medium leading-relaxed mt-2">
                  La solution cloud de facturation, comptabilité et déclarations fiscales conçue pour les entrepreneurs, consultants et travailleurs autonomes.
                </p>
              </div>

              {/* Value Bullet Points */}
              <div className="space-y-3.5 pt-2">
                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">Facturation professionnelle en 30s</div>
                    <div className="text-[11px] text-slate-400">Export PDF conforme et envoi en 1 clic</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">Calcul automatique des taxes</div>
                    <div className="text-[11px] text-slate-400">Conforme TPS/TVQ/TVA selon votre région</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-lg bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {FEATURE_FLAGS.MULTI_REGION_ENABLED ? 'Multi-devises & paiements locaux' : 'Devise CAD & paiements canadiens'}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {FEATURE_FLAGS.MULTI_REGION_ENABLED
                        ? 'Interac (Canada), Mobile Money (Afrique), MonCash (Haïti)'
                        : 'Virement Interac, virements bancaires et Stripe (CAD $)'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Testimonial */}
            <div className="relative z-10 pt-6 border-t border-slate-800 space-y-2">
              <div className="flex items-center gap-1 text-amber-400">
                <Star className="w-3.5 h-3.5 fill-amber-400" />
                <Star className="w-3.5 h-3.5 fill-amber-400" />
                <Star className="w-3.5 h-3.5 fill-amber-400" />
                <Star className="w-3.5 h-3.5 fill-amber-400" />
                <Star className="w-3.5 h-3.5 fill-amber-400" />
              </div>
              <p className="text-[11px] text-slate-300 italic">
                « StartBill m'évite les erreurs de taxes et me fait gagner 3 heures chaque semaine. Indispensable ! »
              </p>
              <div className="text-[10px] text-slate-400 font-semibold">
                — Julie D., Consultante indépendante
              </div>
            </div>
          </div>

          {/* Right Column: Form Panel */}
          <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
            
            {/* Header Title */}
            <div className="text-center sm:text-left space-y-1.5 mb-6">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold mb-1">
                <span>Région active :</span>
                <strong>{REGIONS[activeRegion].name}</strong>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                {authMode === 'signup' ? 'Créer votre compte' : 'Connexion à votre compte'}
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Rejoignez les entrepreneurs {regionDemonym} qui ont choisi la simplicité avec StartBill.
              </p>
            </div>

            {/* Error Message */}
            {errorMessage && (
              <div className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" strokeWidth={1.75} />
                <div className="flex-1 leading-relaxed font-medium">{errorMessage}</div>
              </div>
            )}

            {resetSuccessMessage && (
              <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-2 text-xs text-emerald-800 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" strokeWidth={1.75} />
                <div className="flex-1 leading-relaxed font-medium">{resetSuccessMessage}</div>
              </div>
            )}

            {/* Mode Switcher Tabs */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-4">
              <div className="flex gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setIsResetMode(false);
                    setErrorMessage('');
                    setResetSuccessMessage('');
                  }}
                  className={`text-xs font-black transition cursor-pointer pb-1 border-b-2 ${
                    authMode === 'signup' && !isResetMode ? 'text-blue-600 border-blue-600' : 'text-slate-400 border-transparent hover:text-slate-600'
                  }`}
                >
                  Créer un compte
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setIsResetMode(false);
                    setErrorMessage('');
                    setResetSuccessMessage('');
                  }}
                  className={`text-xs font-black transition cursor-pointer pb-1 border-b-2 ${
                    authMode === 'login' && !isResetMode ? 'text-blue-600 border-blue-600' : 'text-slate-400 border-transparent hover:text-slate-600'
                  }`}
                >
                  Se connecter
                </button>
              </div>
            </div>

            {/* Active Session Notification if already logged in */}
            {isAlreadyLoggedIn && (
              <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs animate-in fade-in">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <div>
                    <span className="font-bold text-emerald-950 block">Session active détectée</span>
                    <span className="text-[11px] text-emerald-700 font-mono">{effectiveUser?.email}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const isSuper = Boolean(authUser?.isSuperAdmin || isSuperAdminEmail(effectiveUser?.email));
                      setScreen(isSuper ? 'admin' : 'dashboard');
                    }}
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] transition cursor-pointer shadow-xs"
                  >
                    Ouvrir l'application
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await signOutUser();
                      triggerToast('Session fermée');
                    }}
                    className="px-2 py-1 bg-white border border-slate-200 text-slate-600 hover:text-rose-600 font-semibold rounded-lg text-[10px] transition cursor-pointer"
                  >
                    Déconnecter
                  </button>
                </div>
              </div>
            )}

            {/* Form or Password Reset View */}
            {isResetMode ? (
              <form onSubmit={handlePasswordReset} className="space-y-4">
                <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-xl text-xs text-slate-700 leading-relaxed">
                  Entrez l’adresse courriel associée à votre compte StartBill. Nous vous enverrons un lien sécurisé pour choisir un nouveau mot de passe.
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block">
                    ADRESSE COURRIEL
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="nom@entreprise.com"
                      className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl pl-9 pr-3 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isResetLoading || resetCooldownSec > 0}
                  className="w-full h-11 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white font-bold rounded-xl shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-2 cursor-pointer text-xs"
                >
                  {isResetLoading ? (
                    <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : resetCooldownSec > 0 ? (
                    <span>Renvoyer dans ({resetCooldownSec}s)</span>
                  ) : (
                    <>
                      <span>Envoyer le lien de réinitialisation</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsResetMode(false);
                    setErrorMessage('');
                    setResetSuccessMessage('');
                  }}
                  className="w-full py-2 text-xs font-bold text-slate-600 hover:text-blue-600 flex items-center justify-center gap-1 transition cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Retour à la connexion</span>
                </button>
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              
              {authMode === 'signup' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block">
                        PRÉNOM
                      </label>
                      <input
                        type="text"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="Ex: Marie"
                        className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl px-3 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block">
                        NOM
                      </label>
                      <input
                        type="text"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="Ex: Tremblay"
                        className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl px-3 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block">
                      NOM DE L'ENTREPRISE (OPTIONNEL)
                    </label>
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Ex: Tremblay Conseil Inc."
                      className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl px-3 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  {/* Sélection Obligatoire de la Région d'Exploitation (Cloisonnement Strict) */}
                  <div className="space-y-2 pt-1 pb-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-blue-600" />
                        <span>RÉGION D'EXPLOITATION (OBLIGATOIRE)</span>
                        <span className="text-rose-500 font-black">*</span>
                      </label>
                    </div>

                    <div className={`grid gap-2 ${FEATURE_FLAGS.MULTI_REGION_ENABLED ? 'grid-cols-3' : 'grid-cols-1'}`}>
                      {isRegionEnabled('canada') && (
                        <button
                          type="button"
                          onClick={() => setSignupRegion('canada')}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                            signupRegion === 'canada'
                              ? 'bg-blue-50/80 border-blue-600 ring-2 ring-blue-500/20 text-slate-900 shadow-xs'
                              : 'bg-white border-slate-200 hover:border-slate-300 text-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="text-xs font-black px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">CA</span>
                            {signupRegion === 'canada' && <Check className="w-4 h-4 text-blue-600 stroke-[3]" />}
                          </div>
                          <div className="mt-2">
                            <div className="text-xs font-black text-slate-900">Canada</div>
                            <div className="text-[10px] text-slate-500 font-medium">CAD $ • TPS/TVQ/TVH (ARC & Revenu Québec)</div>
                          </div>
                        </button>
                      )}

                      {isRegionEnabled('afrique') && (
                        <button
                          type="button"
                          onClick={() => setSignupRegion('afrique')}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                            signupRegion === 'afrique'
                              ? 'bg-blue-50/80 border-blue-600 ring-2 ring-blue-500/20 text-slate-900 shadow-xs'
                              : 'bg-white border-slate-200 hover:border-slate-300 text-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="text-xs font-black px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">AF</span>
                            {signupRegion === 'afrique' && <Check className="w-4 h-4 text-blue-600 stroke-[3]" />}
                          </div>
                          <div className="mt-2">
                            <div className="text-xs font-black text-slate-900">Afrique</div>
                            <div className="text-[10px] text-slate-500 font-medium">FCFA • OHADA</div>
                          </div>
                        </button>
                      )}

                      {isRegionEnabled('haiti') && (
                        <button
                          type="button"
                          onClick={() => setSignupRegion('haiti')}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                            signupRegion === 'haiti'
                              ? 'bg-blue-50/80 border-blue-600 ring-2 ring-blue-500/20 text-slate-900 shadow-xs'
                              : 'bg-white border-slate-200 hover:border-slate-300 text-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="text-xs font-black px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">HT</span>
                            {signupRegion === 'haiti' && <Check className="w-4 h-4 text-blue-600 stroke-[3]" />}
                          </div>
                          <div className="mt-2">
                            <div className="text-xs font-black text-slate-900">Haïti</div>
                            <div className="text-[10px] text-slate-500 font-medium">HTG / USD • DGI</div>
                          </div>
                        </button>
                      )}
                    </div>

                    <div className="p-2 bg-slate-100/80 border border-slate-200/60 rounded-xl text-[10px] text-slate-600 flex items-start gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        {FEATURE_FLAGS.MULTI_REGION_ENABLED ? (
                          <>
                            <strong>Règle de sécurité non négociable :</strong> Votre compte sera irréversiblement rattaché à cette zone. Vous ne verrez que les factures, clients et devises de votre région d’inscription.
                          </>
                        ) : (
                          <>
                            <strong>Lancement V1 Canada :</strong> L'ouverture de compte est actuellement réservée aux entreprises canadiennes (CAD, TPS/TVQ/TVH).
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block">
                  ADRESSE COURRIEL
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nom@entreprise.com"
                  className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl px-3 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              {authMode === 'signup' && (
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block">
                    NUMÉRO DE TÉLÉPHONE (OPTIONNEL)
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={activeRegion === 'canada' ? '+1 (514) 000-0000' : '+225 00 00 00 00'}
                    className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl px-3 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block">
                    MOT DE PASSE
                  </label>
                  {authMode === 'signup' ? (
                    <span className="text-[10px] text-slate-400 font-medium">
                      Min. 8 car. • Majuscule • Spécial
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(email.trim());
                        setErrorMessage('');
                        setResetSuccessMessage('');
                        setIsResetMode(true);
                      }}
                      className="text-[11px] font-bold text-blue-600 hover:text-blue-700 hover:underline transition cursor-pointer"
                    >
                      Mot de passe oublié ?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={authMode === 'signup' ? "Ex: StartBill2026!" : "Votre mot de passe"}
                    className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl pl-3 pr-10 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} /> : <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />}
                  </button>
                </div>

                {/* Password Criteria Feedback (Signup Mode) */}
                {authMode === 'signup' && password.length > 0 && (
                  <div className="mt-2 p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-slate-600">Force du mot de passe</span>
                      <span className={
                        passwordCriteriaCount >= 4 ? 'text-emerald-600 font-bold' :
                        passwordCriteriaCount >= 2 ? 'text-amber-600 font-bold' :
                        'text-rose-500 font-bold'
                      }>
                        {passwordCriteriaCount >= 4 ? 'Robuste' : passwordCriteriaCount >= 2 ? 'Moyen' : 'Faible'}
                      </span>
                    </div>
                    
                    <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden flex">
                      <div 
                        className={`h-full transition-all duration-300 ${
                          passwordCriteriaCount >= 4 ? 'bg-emerald-500' :
                          passwordCriteriaCount >= 2 ? 'bg-amber-500' : 'bg-rose-500'
                        }`}
                        style={{ width: `${(passwordCriteriaCount / 5) * 100}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 text-[10px]">
                      <div className={`flex items-center gap-1.5 ${hasMinLength ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] ${hasMinLength ? 'bg-emerald-100 text-emerald-700 font-bold' : 'bg-slate-200 text-slate-400'}`}>
                          {hasMinLength ? <Check className="w-2.5 h-2.5" strokeWidth={3} /> : '•'}
                        </span>
                        <span>8+ caractères</span>
                      </div>
                      <div className={`flex items-center gap-1.5 ${hasUpperCase ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] ${hasUpperCase ? 'bg-emerald-100 text-emerald-700 font-bold' : 'bg-slate-200 text-slate-400'}`}>
                          {hasUpperCase ? <Check className="w-2.5 h-2.5" strokeWidth={3} /> : '•'}
                        </span>
                        <span>1 Majuscule (A-Z)</span>
                      </div>
                      <div className={`flex items-center gap-1.5 ${hasLowerCase ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] ${hasLowerCase ? 'bg-emerald-100 text-emerald-700 font-bold' : 'bg-slate-200 text-slate-400'}`}>
                          {hasLowerCase ? <Check className="w-2.5 h-2.5" strokeWidth={3} /> : '•'}
                        </span>
                        <span>1 Minuscule (a-z)</span>
                      </div>
                      <div className={`flex items-center gap-1.5 ${hasSpecialChar ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] ${hasSpecialChar ? 'bg-emerald-100 text-emerald-700 font-bold' : 'bg-slate-200 text-slate-400'}`}>
                          {hasSpecialChar ? <Check className="w-2.5 h-2.5" strokeWidth={3} /> : '•'}
                        </span>
                        <span>1 Spécial (!?#@)</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {authMode === 'signup' && (
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block">
                    CONFIRMER LE MOT DE PASSE
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Répétez le mot de passe"
                      className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl pl-3 pr-10 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                    >
                      {showConfirmPassword ? <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} /> : <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />}
                    </button>
                  </div>
                </div>
              )}

              {authMode === 'signup' && (
                <div className="flex items-start gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="terms-check"
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                  />
                  <label htmlFor="terms-check" className="text-[11px] text-slate-600 leading-tight cursor-pointer select-none">
                    J'accepte les conditions d'utilisation et la politique de confidentialité de StartBill.
                  </label>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || (authMode === 'login' && lockoutRemainingSec > 0)}
                className="w-full h-11 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 active:scale-[0.99] text-white font-bold rounded-xl shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-2 cursor-pointer text-xs mt-3"
              >
                {isLoading ? (
                  <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                ) : authMode === 'login' && lockoutRemainingSec > 0 ? (
                  <span>Verrouillé ({lockoutRemainingSec}s)</span>
                ) : (
                  <>
                    <span>{authMode === 'signup' ? 'Créer mon compte' : 'Se connecter'}</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                  </>
                )}
              </button>
            </form>
            )}

          </div>

        </div>
      </div>

    </div>
  );
}
