import {
  ActionCodeSettings,
  confirmPasswordReset,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { auth } from '../lib/firebase';

export interface PasswordPolicyResult {
  isValid: boolean;
  hasMinLength: boolean;
  hasUpperCase: boolean;
  hasLowerCase: boolean;
  hasNumber: boolean;
  hasSpecialChar: boolean;
  criteriaCount: number;
  errorMessage: string;
}

export interface PasswordResetUrlParams {
  isPasswordResetRoute: boolean;
  oobCode: string;
  mode: string;
  resetCompletedExternally: boolean;
  prefillEmail: string;
}

export const RESET_EMAIL_GENERIC_CONFIRMATION =
  'Si un compte StartBill est associé à cette adresse courriel, un lien sécurisé de réinitialisation vient d’être envoyé.';

export const PASSWORD_RESET_COOLDOWN_SECONDS = 60;

export const RESET_PATHNAME = '/reinitialiser-mot-de-passe';

/**
 * Validates a password against the Firebase Auth security policy enforced across StartBill.
 */
export function validatePasswordPolicy(password: string): PasswordPolicyResult {
  const hasMinLength = password.length >= 8;
  const hasUpperCase = /[A-Z]/.test(password);
  const hasLowerCase = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecialChar = /[^A-Za-z0-9]/.test(password);
  const criteriaCount = [hasMinLength, hasUpperCase, hasLowerCase, hasNumber, hasSpecialChar].filter(Boolean).length;

  let errorMessage = '';
  if (!hasMinLength) {
    errorMessage = 'Le mot de passe doit comporter au moins 8 caractères.';
  } else if (!hasUpperCase) {
    errorMessage = 'Le mot de passe doit comporter au moins une lettre majuscule (A-Z).';
  } else if (!hasLowerCase) {
    errorMessage = 'Le mot de passe doit comporter au moins une lettre minuscule (a-z).';
  } else if (!hasSpecialChar) {
    errorMessage = 'Le mot de passe doit comporter au moins un caractère spécial (ex : ! @ # $ % & * ?).';
  }

  return {
    isValid: hasMinLength && hasUpperCase && hasLowerCase && hasSpecialChar,
    hasMinLength,
    hasUpperCase,
    hasLowerCase,
    hasNumber,
    hasSpecialChar,
    criteriaCount,
    errorMessage,
  };
}

/**
 * Parses password reset query parameters or pathname safely without throwing.
 */
export function extractPasswordResetParams(): PasswordResetUrlParams {
  try {
    const params = new URLSearchParams(window.location.search);
    const mode = (params.get('mode') || '').trim();
    const oobCode = (params.get('oobCode') || '').trim();
    const resetParam = (params.get('reset') || '').trim().toLowerCase();
    const emailParam = (params.get('email') || '').trim();
    const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();

    const isActionCodeLink = mode === 'resetPassword' && oobCode.length > 0;
    const isResetPath = normalizedPath === RESET_PATHNAME || normalizedPath === '/reset-password';
    const resetCompletedExternally = resetParam === 'success';

    return {
      isPasswordResetRoute: isActionCodeLink || isResetPath || resetCompletedExternally,
      oobCode: isActionCodeLink ? oobCode : '',
      mode,
      resetCompletedExternally,
      prefillEmail: emailParam,
    };
  } catch {
    return {
      isPasswordResetRoute: false,
      oobCode: '',
      mode: '',
      resetCompletedExternally: false,
      prefillEmail: '',
    };
  }
}

/**
 * Strips sensitive Firebase action-code parameters from the URL while preserving the hash.
 */
export function clearPasswordResetUrlParams(targetHash?: string): void {
  try {
    const url = new URL(window.location.href);
    const keysToRemove = ['mode', 'oobCode', 'apiKey', 'lang', 'continueUrl', 'tenantId', 'reset'];
    keysToRemove.forEach((key) => url.searchParams.delete(key));

    const normalizedPath = url.pathname.replace(/\/+$/, '').toLowerCase();
    const nextPath =
      normalizedPath === RESET_PATHNAME || normalizedPath === '/reset-password' ? '/' : url.pathname;
    const nextSearch = url.searchParams.toString();
    const nextHash = targetHash !== undefined ? (targetHash ? `#${targetHash}` : '') : url.hash;

    const cleanUrl = `${nextPath}${nextSearch ? `?${nextSearch}` : ''}${nextHash}`;
    window.history.replaceState({}, document.title, cleanUrl);
  } catch {
    // Ignore history API restrictions in embedded sandboxes
  }
}

function getActionCodeSettings(): ActionCodeSettings {
  return {
    url: `${window.location.origin}/?reset=success`,
    handleCodeInApp: false,
  };
}

export function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Sends a French password reset email via Firebase Auth.
 * - Uses anti-enumeration responses for unknown accounts.
 * - Gracefully falls back to Firebase's default handler if the current origin
 *   is not yet allowlisted in Firebase Console > Authorized domains.
 */
export async function requestPasswordResetEmail(
  rawEmail: string
): Promise<{ ok: boolean; normalizedEmail: string; message?: string; error?: string }> {
  const normalizedEmail = rawEmail.trim().toLowerCase();

  if (!normalizedEmail || !isValidEmailFormat(normalizedEmail)) {
    return {
      ok: false,
      normalizedEmail,
      error: 'Veuillez entrer une adresse courriel valide (ex : nom@entreprise.com).',
    };
  }

  try {
    auth.languageCode = 'fr';
    await sendPasswordResetEmail(auth, normalizedEmail, getActionCodeSettings());
    return {
      ok: true,
      normalizedEmail,
      message: RESET_EMAIL_GENERIC_CONFIRMATION,
    };
  } catch (err: any) {
    const code = err?.code || '';

    // Fallback gracefully on preview/unlisted origins so users always receive their email
    if (
      code === 'auth/unauthorized-continue-uri' ||
      code === 'auth/invalid-continue-uri' ||
      code === 'auth/missing-continue-uri'
    ) {
      try {
        auth.languageCode = 'fr';
        await sendPasswordResetEmail(auth, normalizedEmail);
        return {
          ok: true,
          normalizedEmail,
          message: RESET_EMAIL_GENERIC_CONFIRMATION,
        };
      } catch (fallbackErr: any) {
        return mapResetRequestError(fallbackErr?.code || '', normalizedEmail);
      }
    }

    return mapResetRequestError(code, normalizedEmail);
  }
}

function mapResetRequestError(
  code: string,
  normalizedEmail: string
): { ok: boolean; normalizedEmail: string; message?: string; error?: string } {
  if (code === 'auth/user-not-found') {
    // Anti-enumeration: return identical confirmation as a real account
    return {
      ok: true,
      normalizedEmail,
      message: RESET_EMAIL_GENERIC_CONFIRMATION,
    };
  }
  if (code === 'auth/invalid-email' || code === 'auth/missing-email') {
    return {
      ok: false,
      normalizedEmail,
      error: 'Adresse courriel invalide. Veuillez vérifier votre saisie.',
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      ok: false,
      normalizedEmail,
      error: 'Trop de demandes consécutives. Par sécurité, veuillez patienter quelques minutes avant de réessayer.',
    };
  }
  if (code === 'auth/user-disabled') {
    return {
      ok: false,
      normalizedEmail,
      error: 'Ce compte a été désactivé. Contactez notre support à contact.startbill@gmail.com.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      ok: false,
      normalizedEmail,
      error: 'Connexion réseau interrompue. Vérifiez votre accès Internet et réessayez.',
    };
  }

  return {
    ok: false,
    normalizedEmail,
    error: 'Impossible d’envoyer le lien de réinitialisation pour le moment. Veuillez réessayer dans un instant.',
  };
}

/**
 * Verifies a Firebase password reset action code (oobCode) and returns the linked account email.
 */
export async function verifyResetCode(
  oobCode: string
): Promise<{ ok: true; email: string } | { ok: false; error: string; expired: boolean }> {
  const cleanCode = oobCode.trim();
  if (!cleanCode) {
    return {
      ok: false,
      expired: false,
      error: 'Le lien de réinitialisation est incomplet ou invalide. Veuillez demander un nouveau lien.',
    };
  }

  try {
    const email = await verifyPasswordResetCode(auth, cleanCode);
    return { ok: true, email };
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'auth/expired-action-code') {
      return {
        ok: false,
        expired: true,
        error: 'Ce lien de réinitialisation a expiré (validité limitée par sécurité). Demandez un nouveau lien ci-dessous.',
      };
    }
    if (code === 'auth/invalid-action-code') {
      return {
        ok: false,
        expired: false,
        error: 'Ce lien a déjà été utilisé ou n’est plus valide. Demandez un nouveau lien pour changer votre mot de passe.',
      };
    }
    if (code === 'auth/user-disabled') {
      return {
        ok: false,
        expired: false,
        error: 'Ce compte a été désactivé. Contactez notre support à contact.startbill@gmail.com.',
      };
    }
    if (code === 'auth/network-request-failed') {
      return {
        ok: false,
        expired: false,
        error: 'Impossible de vérifier le lien sans connexion Internet. Vérifiez votre réseau et réessayez.',
      };
    }
    return {
      ok: false,
      expired: false,
      error: 'Impossible de valider ce lien de réinitialisation. Veuillez en demander un nouveau.',
    };
  }
}

/**
 * Confirms the password reset with Firebase Auth after verifying the local security policy.
 */
export async function completePasswordReset(
  oobCode: string,
  newPassword: string,
  confirmPassword: string
): Promise<{ ok: boolean; error?: string; codeExpired?: boolean }> {
  if (newPassword !== confirmPassword) {
    return { ok: false, error: 'Les deux mots de passe ne correspondent pas.' };
  }

  const policy = validatePasswordPolicy(newPassword);
  if (!policy.isValid) {
    return { ok: false, error: policy.errorMessage };
  }

  try {
    await confirmPasswordReset(auth, oobCode.trim(), newPassword);
    return { ok: true };
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
      return {
        ok: false,
        codeExpired: true,
        error: 'Ce lien de réinitialisation a expiré ou a déjà été utilisé. Veuillez demander un nouveau lien.',
      };
    }
    if (code === 'auth/password-does-not-meet-requirements' || code === 'auth/weak-password') {
      return {
        ok: false,
        error: 'Le mot de passe ne respecte pas les exigences de sécurité (8+ caractères, 1 majuscule, 1 minuscule, 1 caractère spécial).',
      };
    }
    if (code === 'auth/network-request-failed') {
      return {
        ok: false,
        error: 'Connexion réseau interrompue. Vérifiez votre accès Internet et réessayez.',
      };
    }
    if (code === 'auth/too-many-requests') {
      return {
        ok: false,
        error: 'Trop de tentatives détectées. Veuillez patienter quelques minutes avant de réessayer.',
      };
    }
    return {
      ok: false,
      error: 'Impossible de mettre à jour votre mot de passe pour le moment. Veuillez réessayer.',
    };
  }
}
