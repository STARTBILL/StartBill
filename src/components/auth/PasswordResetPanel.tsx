import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  PASSWORD_RESET_COOLDOWN_SECONDS,
  completePasswordReset,
  requestPasswordResetEmail,
  validatePasswordPolicy,
  verifyResetCode,
} from '../../lib/passwordReset';

interface PasswordResetPanelProps {
  initialEmail?: string;
  oobCode?: string;
  onBackToLogin: (prefillEmail?: string) => void;
  onClearOobCode: () => void;
  onPasswordUpdated: (email: string) => void;
}

const STRENGTH_WIDTH_CLASSES: Record<number, string> = {
  0: 'w-0',
  1: 'w-1/5',
  2: 'w-2/5',
  3: 'w-3/5',
  4: 'w-4/5',
  5: 'w-full',
};

export default function PasswordResetPanel({
  initialEmail = '',
  oobCode = '',
  onBackToLogin,
  onClearOobCode,
  onPasswordUpdated,
}: PasswordResetPanelProps) {
  // --- Request reset email state ---
  const [resetEmail, setResetEmail] = useState(initialEmail);
  const [isSending, setIsSending] = useState(false);
  const [sentToEmail, setSentToEmail] = useState('');
  const [confirmationMessage, setConfirmationMessage] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');

  // --- Confirm new password (oobCode) state ---
  const [isVerifyingCode, setIsVerifyingCode] = useState(Boolean(oobCode));
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [codeError, setCodeError] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [isPasswordResetDone, setIsPasswordResetDone] = useState(false);

  // Cooldown countdown timer for resend button
  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  // Validate Firebase oobCode automatically when landing from reset email link
  useEffect(() => {
    if (!oobCode) {
      setIsVerifyingCode(false);
      setVerifiedEmail('');
      setCodeError('');
      return;
    }

    let cancelled = false;
    setIsVerifyingCode(true);
    setCodeError('');
    setErrorMessage('');
    setIsPasswordResetDone(false);

    verifyResetCode(oobCode).then((result) => {
      if (cancelled) return;
      if (result.ok === true) {
        setVerifiedEmail(result.email);
      } else if ('error' in result) {
        setCodeError(result.error);
      }
      setIsVerifyingCode(false);
    });

    return () => {
      cancelled = true;
    };
  }, [oobCode]);

  const policy = validatePasswordPolicy(newPassword);
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending || cooldownSec > 0) return;

    setErrorMessage('');
    setIsSending(true);
    try {
      const result = await requestPasswordResetEmail(resetEmail);
      if (result.ok) {
        setSentToEmail(result.normalizedEmail);
        setConfirmationMessage(result.message || '');
        setCooldownSec(PASSWORD_RESET_COOLDOWN_SECONDS);
      } else {
        setErrorMessage(result.error || 'Une erreur est survenue.');
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleResend = async () => {
    if (isSending || cooldownSec > 0 || !sentToEmail) return;
    setErrorMessage('');
    setIsSending(true);
    try {
      const result = await requestPasswordResetEmail(sentToEmail);
      if (result.ok) {
        setConfirmationMessage(result.message || '');
        setCooldownSec(PASSWORD_RESET_COOLDOWN_SECONDS);
      } else {
        setErrorMessage(result.error || 'Impossible de renvoyer le lien pour le moment.');
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUpdatingPassword || !oobCode) return;

    setErrorMessage('');
    setIsUpdatingPassword(true);
    try {
      const result = await completePasswordReset(oobCode, newPassword, confirmPassword);
      if (result.ok) {
        setIsPasswordResetDone(true);
        setNewPassword('');
        setConfirmPassword('');
        onPasswordUpdated(verifiedEmail);
      } else if (result.codeExpired) {
        setCodeError(result.error || 'Lien expiré.');
      } else {
        setErrorMessage(result.error || 'Impossible de mettre à jour le mot de passe.');
      }
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // --- Mode 1: Confirm new password via Firebase email link (oobCode) ---
  if (oobCode) {
    if (isVerifyingCode) {
      return (
        <div className="py-10 flex flex-col items-center justify-center text-center space-y-3" aria-live="polite">
          <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100">
            <span className="inline-block w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900">Vérification du lien sécurisé</p>
            <p className="text-xs text-slate-500">Validation de votre demande auprès de Firebase…</p>
          </div>
        </div>
      );
    }

    if (isPasswordResetDone) {
      return (
        <div className="space-y-4" aria-live="polite">
          <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-black text-emerald-950">Mot de passe mis à jour avec succès</h2>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Votre nouveau mot de passe est immédiatement actif
                  {verifiedEmail ? (
                    <>
                      {' '}pour <strong className="font-semibold break-all">{verifiedEmail}</strong>
                    </>
                  ) : null}
                  . Par sécurité, votre ancien mot de passe ne fonctionne plus.
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onBackToLogin(verifiedEmail)}
            className="w-full h-11 bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-bold rounded-xl shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-2 cursor-pointer text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <span>Se connecter maintenant</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      );
    }

    if (codeError) {
      return (
        <div className="space-y-4" role="alert">
          <div className="p-5 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" strokeWidth={2} />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-black text-red-950">Lien invalide ou expiré</h2>
              <p className="text-xs text-red-800 leading-relaxed">{codeError}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setCodeError('');
              setResetEmail(verifiedEmail || initialEmail);
              onClearOobCode();
            }}
            className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-2 cursor-pointer text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <span>Demander un nouveau lien</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => onBackToLogin(verifiedEmail || initialEmail)}
            className="w-full py-2 text-xs font-bold text-slate-600 hover:text-blue-600 flex items-center justify-center gap-1 transition cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Retour à la connexion</span>
          </button>
        </div>
      );
    }

    return (
      <form onSubmit={handleConfirmSubmit} className="space-y-4" noValidate>
        {errorMessage && (
          <div role="alert" className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" strokeWidth={1.75} />
            <div className="flex-1 leading-relaxed font-medium">{errorMessage}</div>
          </div>
        )}

        <div className="p-3.5 bg-blue-50/70 border border-blue-100 rounded-2xl flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-white border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 block">
              Compte vérifié
            </span>
            <span className="text-xs font-bold text-slate-900 break-all">{verifiedEmail}</span>
          </div>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="reset-new-password"
            className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block"
          >
            NOUVEAU MOT DE PASSE
          </label>
          <div className="relative">
            <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="reset-new-password"
              type={showNewPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              autoFocus
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder="Ex : StartBill2026!"
              aria-invalid={newPassword.length > 0 && !policy.isValid}
              className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl pl-9 pr-10 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <button
              type="button"
              onClick={() => setShowNewPassword((prev) => !prev)}
              aria-label={showNewPassword ? 'Masquer le nouveau mot de passe' : 'Afficher le nouveau mot de passe'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
            >
              {showNewPassword ? <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} /> : <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />}
            </button>
          </div>

          {/* Live strength indicator matching StartBill signup policy */}
          {newPassword.length > 0 && (
            <div className="mt-2 p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold text-slate-600">Force du mot de passe</span>
                <span
                  className={
                    policy.criteriaCount >= 4
                      ? 'text-emerald-600 font-bold'
                      : policy.criteriaCount >= 2
                        ? 'text-amber-600 font-bold'
                        : 'text-red-600 font-bold'
                  }
                >
                  {policy.criteriaCount >= 4 ? 'Robuste' : policy.criteriaCount >= 2 ? 'Moyen' : 'Faible'}
                </span>
              </div>

              <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${STRENGTH_WIDTH_CLASSES[policy.criteriaCount] || 'w-0'} ${
                    policy.criteriaCount >= 4
                      ? 'bg-emerald-500'
                      : policy.criteriaCount >= 2
                        ? 'bg-amber-500'
                        : 'bg-red-500'
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 text-[10px]">
                <CriteriaItem met={policy.hasMinLength} label="8+ caractères" />
                <CriteriaItem met={policy.hasUpperCase} label="1 Majuscule (A-Z)" />
                <CriteriaItem met={policy.hasLowerCase} label="1 Minuscule (a-z)" />
                <CriteriaItem met={policy.hasSpecialChar} label="1 Spécial (!?#@)" />
              </div>
            </div>
          )}
        </div>

        <div className="space-y-1">
          <label
            htmlFor="reset-confirm-password"
            className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block"
          >
            CONFIRMER LE NOUVEAU MOT DE PASSE
          </label>
          <div className="relative">
            <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="reset-confirm-password"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder="Répétez le nouveau mot de passe"
              aria-invalid={passwordsMismatch}
              className={`w-full h-10 bg-white border rounded-xl pl-9 pr-10 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 ${
                passwordsMismatch
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-slate-200 focus:border-blue-600 focus:ring-blue-500/20'
              }`}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Masquer la confirmation' : 'Afficher la confirmation'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
            >
              {showConfirmPassword ? <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} /> : <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />}
            </button>
          </div>
          {passwordsMismatch && (
            <p className="text-[11px] font-medium text-red-600 pt-0.5">
              Les mots de passe ne correspondent pas.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isUpdatingPassword || !policy.isValid || newPassword !== confirmPassword}
          className="w-full h-11 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 disabled:cursor-not-allowed active:scale-[0.99] text-white font-bold rounded-xl shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-2 cursor-pointer text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/40"
        >
          {isUpdatingPassword ? (
            <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <>
              <span>Enregistrer le nouveau mot de passe</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => onBackToLogin(verifiedEmail)}
          className="w-full py-2 text-xs font-bold text-slate-600 hover:text-blue-600 flex items-center justify-center gap-1 transition cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Annuler et retourner à la connexion</span>
        </button>
      </form>
    );
  }

  // --- Mode 2A: Email sent confirmation state ---
  if (sentToEmail && confirmationMessage) {
    return (
      <div className="space-y-4" aria-live="polite">
        {errorMessage && (
          <div role="alert" className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" strokeWidth={1.75} />
            <div className="flex-1 leading-relaxed font-medium">{errorMessage}</div>
          </div>
        )}

        <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" strokeWidth={2} />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="text-sm font-black text-emerald-950">Vérifiez votre boîte courriel</h2>
              <p className="text-xs text-emerald-900 leading-relaxed">{confirmationMessage}</p>
              <p className="text-xs font-bold text-emerald-950 break-all pt-0.5">{sentToEmail}</p>
            </div>
          </div>
        </div>

        <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-2 text-xs text-slate-600">
          <p className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
            Vous ne voyez rien après 2 minutes ?
          </p>
          <ul className="space-y-1.5 text-[11px] leading-relaxed list-disc pl-4">
            <li>Consultez vos dossiers <strong>Courriels indésirables (Spam)</strong> ou <strong>Promotions</strong>.</li>
            <li>Assurez-vous que l’adresse courriel saisie est bien celle de votre compte StartBill.</li>
            <li>Le lien reçu est à usage unique et reste valide environ <strong>1 heure</strong>.</li>
          </ul>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={handleResend}
            disabled={isSending || cooldownSec > 0}
            className="flex-1 h-10 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-slate-700 font-bold rounded-xl transition flex items-center justify-center gap-2 cursor-pointer text-xs"
          >
            {isSending ? (
              <span className="inline-block w-3.5 h-3.5 border-2 border-slate-500 border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{cooldownSec > 0 ? `Renvoyer (${cooldownSec}s)` : 'Renvoyer le lien'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setSentToEmail('');
              setConfirmationMessage('');
              setErrorMessage('');
            }}
            className="flex-1 h-10 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 font-bold rounded-xl transition cursor-pointer text-xs"
          >
            Utiliser une autre adresse
          </button>
        </div>

        <button
          type="button"
          onClick={() => onBackToLogin(sentToEmail)}
          className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-1.5 cursor-pointer text-xs"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Retour à la connexion</span>
        </button>
      </div>
    );
  }

  // --- Mode 2B: Initial request form ---
  return (
    <form onSubmit={handleRequestSubmit} className="space-y-4" noValidate>
      {errorMessage && (
        <div role="alert" className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" strokeWidth={1.75} />
          <div className="flex-1 leading-relaxed font-medium">{errorMessage}</div>
        </div>
      )}

      <div className="p-3.5 bg-blue-50/70 border border-blue-100 rounded-2xl text-xs text-slate-700 leading-relaxed flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" strokeWidth={1.75} />
        <span>
          Saisissez l’adresse courriel associée à votre compte StartBill. Nous vous enverrons un lien chiffré à usage unique pour choisir un nouveau mot de passe.
        </span>
      </div>

      <div className="space-y-1">
        <label
          htmlFor="reset-request-email"
          className="text-[10px] font-extrabold uppercase text-slate-800 tracking-wider block"
        >
          ADRESSE COURRIEL
        </label>
        <div className="relative">
          <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="reset-request-email"
            type="email"
            autoComplete="email"
            required
            autoFocus
            value={resetEmail}
            onChange={(e) => {
              setResetEmail(e.target.value);
              if (errorMessage) setErrorMessage('');
            }}
            placeholder="nom@entreprise.com"
            className="w-full h-10 bg-white border border-slate-200 focus:border-blue-600 rounded-xl pl-9 pr-3 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={isSending || cooldownSec > 0}
        className="w-full h-11 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 disabled:cursor-not-allowed active:scale-[0.99] text-white font-bold rounded-xl shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-2 cursor-pointer text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/40"
      >
        {isSending ? (
          <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
        ) : cooldownSec > 0 ? (
          <span>Patientez ({cooldownSec}s)</span>
        ) : (
          <>
            <span>Envoyer le lien de réinitialisation</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
          </>
        )}
      </button>

      <div className="text-center pt-1">
        <button
          type="button"
          onClick={() => onBackToLogin(resetEmail.trim())}
          className="w-full py-2 text-xs font-bold text-slate-600 hover:text-blue-600 flex items-center justify-center gap-1 transition cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Retour à la connexion</span>
        </button>
      </div>
    </form>
  );
}

function CriteriaItem({ met, label }: { met: boolean; label: string }) {
  return (
    <div className={`flex items-center gap-1.5 ${met ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
      <span
        className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] shrink-0 ${
          met ? 'bg-emerald-100 text-emerald-700 font-bold' : 'bg-slate-200 text-slate-400'
        }`}
      >
        {met ? <Check className="w-2.5 h-2.5" strokeWidth={3} /> : '•'}
      </span>
      <span>{label}</span>
    </div>
  );
}
