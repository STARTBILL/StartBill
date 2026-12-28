import { auth } from './firebase';
import { apiUrl } from './apiBase';

export type ReceiptCategory =
  | 'meals'
  | 'travel'
  | 'software'
  | 'office_supplies'
  | 'equipment'
  | null;

export type ReceiptPaymentMethod = 'cash' | 'credit' | 'debit' | 'interac' | null;

export interface ReceiptOcrResult {
  receipt: boolean;
  vendor: string | null;
  date: string | null;
  currency: string | null;
  totalCents: number | null;
  taxCents: number | null;
  category: ReceiptCategory;
  paymentMethod: ReceiptPaymentMethod;
}

export async function extractReceiptData(dataUrl: string): Promise<ReceiptOcrResult> {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    throw new Error('Fichier de reçu invalide.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Veuillez vous connecter pour analyser un reçu.');
  }

  const idToken = await currentUser.getIdToken();

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 30_000);

  let response: Response;
  try {
    response = await fetch(apiUrl('/api/expenses/extract-receipt'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ dataUrl }),
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('L’analyse du reçu a pris trop de temps. Essayez une photo plus nette ou plus légère.');
    }
    throw new Error('Connexion au serveur OCR impossible. Vérifiez votre réseau et réessayez.');
  } finally {
    window.clearTimeout(timeoutId);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success || !payload?.data) {
    if (payload?.error) {
      throw new Error(payload.error);
    }
    if (response.status === 404) {
      throw new Error("Le service OCR n'est pas encore déployé sur ce domaine. Republiez la nouvelle version.");
    }
    if (response.status === 413) {
      throw new Error('Le fichier est trop volumineux pour le serveur. Essayez une photo plus légère.');
    }
    if (response.status === 502 || response.status === 504) {
      throw new Error("Le serveur OCR a expiré ou est temporairement indisponible. Réessayez dans un instant.");
    }
    throw new Error(
      `Impossible d'analyser ce reçu (code ${response.status}). Veuillez réessayer ou saisir les champs manuellement.`
    );
  }

  return payload.data as ReceiptOcrResult;
}

export function mapOcrCategoryToStartBill(category: ReceiptCategory): string | null {
  switch (category) {
    case 'meals':
      return "Repas d'affaires";
    case 'travel':
      return 'Transport';
    case 'software':
      return 'Logiciels';
    case 'office_supplies':
      return 'Fournitures de bureau';
    case 'equipment':
      return 'Autres';
    default:
      return null;
  }
}

export function mapOcrPaymentMethodToStartBill(paymentMethod: ReceiptPaymentMethod): string | null {
  switch (paymentMethod) {
    case 'cash':
      return 'Comptant';
    case 'credit':
      return 'Carte de crédit';
    case 'debit':
      return 'Carte bancaire';
    case 'interac':
      return 'Virement Interac';
    default:
      return null;
  }
}

/**
 * Splits printed included tax (in cents) into TPS / TVQ for Quebec expenses
 * while preserving the exact printed cent sum (never estimates missing tax).
 */
export function splitPrintedTaxForProvince(
  taxCents: number,
  province: string
): { tps: string; tvq: string } {
  const safeTaxCents = Math.max(0, Math.round(taxCents));
  if (safeTaxCents === 0) {
    return { tps: '0.00', tvq: '0.00' };
  }

  if (province === 'Québec') {
    const combinedRate = 0.05 + 0.09975;
    const tpsCents = Math.round(safeTaxCents * (0.05 / combinedRate));
    const tvqCents = Math.max(0, safeTaxCents - tpsCents);
    return {
      tps: (tpsCents / 100).toFixed(2),
      tvq: (tvqCents / 100).toFixed(2),
    };
  }

  return {
    tps: (safeTaxCents / 100).toFixed(2),
    tvq: '0.00',
  };
}
