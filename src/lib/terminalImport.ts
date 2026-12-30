import { Invoice, Expense } from '../types';
import { escapeCsvCell } from './fileSecurity';

export type TerminalPresetId =
  | 'auto'
  | 'supermarket_pos'
  | 'lightspeed'
  | 'shopify_pos'
  | 'global_payments'
  | 'td_merchant'
  | 'square'
  | 'stripe'
  | 'clover'
  | 'moneris'
  | 'sumup'
  | 'zettle'
  | 'custom';

export type TerminalTaxMode =
  | 'from_csv'
  | 'included_province'
  | 'add_province'
  | 'none';

export interface TerminalColumnMapping {
  date: number;
  amount: number;
  tax: number;
  taxSecondary: number;
  fee: number;
  paymentMethod: number;
  client: number;
  transactionId: number;
  status: number;
  description: number;
  register: number;
}

export interface ParsedCsvTable {
  delimiter: ',' | ';' | '\t';
  headers: string[];
  rows: string[][];
}

export interface TerminalPreviewRow {
  rowIndex: number;
  transactionId: string;
  date: string;
  clientName: string;
  description: string;
  paymentMethod: string;
  rawStatus: string;
  isExcludedStatus: boolean;
  isDuplicate: boolean;
  selected: boolean;
  rawAmount: number;
  subtotal: number;
  tps: number;
  tvq: number;
  total: number;
  fee: number;
  error: string | null;
}

export const TERMINAL_PRESET_LABELS: Record<TerminalPresetId, string> = {
  auto: 'Détection automatique',
  supermarket_pos: 'Caisse / Supermarché (Rapport Z / POS)',
  lightspeed: 'Lightspeed Retail / Resto',
  shopify_pos: 'Shopify POS',
  global_payments: 'Global Payments / Desjardins',
  td_merchant: 'TD Solutions aux commerçants',
  square: 'Square',
  stripe: 'Stripe Terminal',
  clover: 'Clover',
  moneris: 'Moneris',
  sumup: 'SumUp',
  zettle: 'Zettle / PayPal',
  custom: 'Autre terminal / caisse (CSV personnalisé)',
};

export const PROVINCE_TAX_RATES: Record<string, { tps: number; tvq: number; label: string }> = {
  'Québec': { tps: 0.05, tvq: 0.09975, label: 'Québec (TPS 5% + TVQ 9,975%)' },
  'Ontario': { tps: 0.13, tvq: 0, label: 'Ontario (TVH 13%)' },
  'Alberta': { tps: 0.05, tvq: 0, label: 'Alberta (TPS 5%)' },
  'Colombie-Britannique': { tps: 0.05, tvq: 0.07, label: 'Colombie-Britannique (TPS 5% + TVP 7%)' },
  'Manitoba': { tps: 0.05, tvq: 0.07, label: 'Manitoba (TPS 5% + TVP 7%)' },
  'Saskatchewan': { tps: 0.05, tvq: 0.06, label: 'Saskatchewan (TPS 5% + TVP 6%)' },
  'Nouvelle-Écosse': { tps: 0.14, tvq: 0, label: 'Nouvelle-Écosse (TVH 14%)' },
  'Nouveau-Brunswick': { tps: 0.15, tvq: 0, label: 'Nouveau-Brunswick (TVH 15%)' },
  'Terre-Neuve-et-Labrador': { tps: 0.15, tvq: 0, label: 'Terre-Neuve-et-Labrador (TVH 15%)' },
  'Île-du-Prince-Édouard': { tps: 0.15, tvq: 0, label: 'Île-du-Prince-Édouard (TVH 15%)' },
  'Territoires': { tps: 0.05, tvq: 0, label: 'Territoires (TPS 5%)' },
};

export const MAX_TERMINAL_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_TERMINAL_ROWS = 2000;

function normalizeHeader(h: string): string {
  return (h || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function detectDelimiter(sample: string): ',' | ';' | '\t' {
  const lines = sample.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 5);
  const candidates: Array<',' | ';' | '\t'> = [',', ';', '\t'];
  let best: ',' | ';' | '\t' = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let counts: number[] = [];
    for (const line of lines) {
      let inQuotes = false;
      let count = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === delim && !inQuotes) {
          count++;
        }
      }
      counts.push(count);
    }
    const maxCount = Math.max(0, ...counts);
    const consistent = counts.every((c) => c === maxCount) && maxCount > 0;
    const score = maxCount * (consistent ? 2 : 1);
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

export function parseCsvText(rawText: string): ParsedCsvTable {
  const cleanText = rawText.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(cleanText);

  const allRows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) allRows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) allRows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    allRows.push(row);
  }

  if (allRows.length < 2) {
    throw new Error('Le fichier CSV doit contenir une ligne d’en-têtes et au moins une transaction.');
  }

  const headers = allRows[0].map((h, idx) => h || `Colonne ${idx + 1}`);
  const rows = allRows.slice(1, MAX_TERMINAL_ROWS + 1);
  return { delimiter, headers, rows };
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  const normHeaders = headers.map(normalizeHeader);
  for (const cand of candidates) {
    const normCand = normalizeHeader(cand);
    const exactIdx = normHeaders.findIndex((h) => h === normCand);
    if (exactIdx !== -1) return exactIdx;
  }
  for (const cand of candidates) {
    const normCand = normalizeHeader(cand);
    if (!normCand) continue;
    const partialIdx = normHeaders.findIndex((h) => h.includes(normCand));
    if (partialIdx !== -1) return partialIdx;
  }
  return -1;
}

export function detectTerminalPreset(headers: string[]): TerminalPresetId {
  const joined = headers.map(normalizeHeader).join(' | ');
  if (joined.includes('lightspeed') || (joined.includes('sale id') && joined.includes('register'))) return 'lightspeed';
  if (joined.includes('shopify') || (joined.includes('pos location') && joined.includes('gross sales'))) return 'shopify_pos';
  if (joined.includes('desjardins') || joined.includes('global payments') || joined.includes('no commercant')) return 'global_payments';
  if (joined.includes('td merchant') || joined.includes('batch number') && joined.includes('card type')) return 'td_merchant';
  if (joined.includes('gross sales') && joined.includes('transaction id')) return 'square';
  if (joined.includes('total collected') && joined.includes('fees')) return 'square';
  if (joined.includes('created date utc') || (joined.includes('card id') && joined.includes('amount'))) return 'stripe';
  if (joined.includes('tender') && joined.includes('order id')) return 'clover';
  if (joined.includes('trans date') || joined.includes('auth code') || joined.includes('moneris')) return 'moneris';
  if (joined.includes('payment type') && joined.includes('price gross')) return 'sumup';
  if (joined.includes('receipt number') && (joined.includes('vat') || joined.includes('zettle'))) return 'zettle';
  if (
    joined.includes('rapport z') ||
    joined.includes('z report') ||
    joined.includes('no ticket') ||
    joined.includes('n ticket') ||
    joined.includes('num ticket') ||
    joined.includes('total ttc') ||
    (joined.includes('caisse') && (joined.includes('tps') || joined.includes('tvq') || joined.includes('ticket') || joined.includes('recu'))) ||
    (joined.includes('magasin') && (joined.includes('tps') || joined.includes('tvq') || joined.includes('total')))
  ) {
    return 'supermarket_pos';
  }
  return 'custom';
}

export function suggestColumnMapping(headers: string[]): TerminalColumnMapping {
  const taxPrimary = findColumnIndex(headers, [
    'total tax',
    'tax total',
    'total taxes',
    'taxes',
    'tax amount',
    'tps tvq',
    'gst hst',
    'gst',
    'hst',
    'tvh',
    'tps',
    'tax',
    'vat',
    'tva',
    'taxe',
  ]);
  const rawTaxSecondary = findColumnIndex(headers, [
    'tvq',
    'qst',
    'pst',
    'tvp',
    'tax 2',
    'taxe provinciale',
  ]);
  const taxSecondary = rawTaxSecondary !== taxPrimary ? rawTaxSecondary : -1;

  return {
    date: findColumnIndex(headers, [
      'date vente',
      'date de vente',
      'sale date',
      'receipt date',
      'date ticket',
      'date',
      'trans date',
      'transaction date',
      'created date utc',
      'created utc',
      'created',
      'date transaction',
      'date de paiement',
      'timestamp',
    ]),
    amount: findColumnIndex(headers, [
      'total ttc',
      'montant ttc',
      'total collected',
      'gross sales',
      'total amount',
      'total vente',
      'total',
      'amount',
      'price gross',
      'montant total',
      'montant brut',
      'montant',
      'gross',
      'net sales',
      'total ht',
      'sous total',
    ]),
    tax: taxPrimary,
    taxSecondary,
    fee: findColumnIndex(headers, [
      'fees',
      'fee',
      'processing fee',
      'transaction fee',
      'frais',
      'commission',
      'terminal fee',
    ]),
    paymentMethod: findColumnIndex(headers, [
      'mode reglement',
      'reglement',
      'payment method',
      'payment type',
      'card brand',
      'card type',
      'tender type',
      'tender',
      'mode de paiement',
      'methode de paiement',
      'type de carte',
      'interac',
      'paiement',
    ]),
    client: findColumnIndex(headers, [
      'customer name',
      'customer',
      'client name',
      'client',
      'customer email',
      'cardholder',
      'fidelite',
      'carte fidelite',
      'nom du client',
      'email',
      'courriel',
    ]),
    transactionId: findColumnIndex(headers, [
      'no ticket',
      'n ticket',
      'num ticket',
      'numero ticket',
      'no recu',
      'num recu',
      'numero recu',
      'ticket',
      'recu',
      'receipt number',
      'sale id',
      'transaction id',
      'payment id',
      'trans id',
      'order id',
      'batch number',
      'reference',
      'ref',
      'auth code',
      'id',
      'numero transaction',
    ]),
    status: findColumnIndex(headers, [
      'status',
      'state',
      'result',
      'response',
      'statut',
      'etat',
    ]),
    description: findColumnIndex(headers, [
      'description',
      'rayon',
      'departement',
      'department',
      'categorie',
      'category',
      'item',
      'items',
      'notes',
      'note',
      'memo',
      'product',
      'libelle',
      'detail',
    ]),
    register: findColumnIndex(headers, [
      'caisse',
      'caissier',
      'register',
      'pos location',
      'pos',
      'magasin',
      'succursale',
      'store',
      'terminal',
    ]),
  };
}

export function parseLocalizedAmount(raw: string): number {
  if (!raw) return NaN;
  let cleaned = raw.trim();
  const isParenNegative = cleaned.startsWith('(') && cleaned.endsWith(')');
  cleaned = cleaned.replace(/[()]/g, '');
  cleaned = cleaned.replace(/(CAD|USD|EUR|XOF|HTG|CA\$|US\$|\$|€)/gi, '');
  cleaned = cleaned.replace(/[\s\u00A0\u202F]/g, '');
  if (!cleaned) return NaN;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      // European / Quebec format: 1.234,56
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // US / EN format: 1,234.56
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const afterComma = cleaned.length - lastComma - 1;
    if (afterComma === 2 || afterComma === 1) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }

  const num = parseFloat(cleaned);
  if (!Number.isFinite(num)) return NaN;
  return isParenNegative ? -Math.abs(num) : num;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, janv: 1, january: 1, janvier: 1,
  feb: 2, fev: 2, fevr: 2, february: 2, fevrier: 2,
  mar: 3, mars: 3, march: 3,
  apr: 4, avr: 4, april: 4, avril: 4,
  may: 5, mai: 5,
  jun: 6, juin: 6, june: 6,
  jul: 7, juil: 7, july: 7, juillet: 7,
  aug: 8, aou: 8, aout: 8, august: 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11,
  dec: 12, december: 12, decembre: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function parseTerminalDate(raw: string): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD (with optional time)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidYmd(y, m, d)) return `${y}-${pad2(m)}-${pad2(d)}`;
  }

  // DD/MM/YYYY or MM/DD/YYYY or DD-MM-YY
  const slashMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;

    if (a > 12 && isValidYmd(y, b, a)) return `${y}-${pad2(b)}-${pad2(a)}`;
    if (b > 12 && isValidYmd(y, a, b)) return `${y}-${pad2(a)}-${pad2(b)}`;

    // Both <= 12: prefer the reading not after today and closest to today
    const todayIso = new Date().toISOString().slice(0, 10);
    const optDmy = isValidYmd(y, b, a) ? `${y}-${pad2(b)}-${pad2(a)}` : null;
    const optMdy = isValidYmd(y, a, b) ? `${y}-${pad2(a)}-${pad2(b)}` : null;
    if (optDmy && optMdy) {
      const valid = [optDmy, optMdy].filter((iso) => iso <= todayIso);
      if (valid.length === 1) return valid[0];
      if (valid.length === 2) return valid[0] > valid[1] ? valid[0] : valid[1];
      return optDmy;
    }
    return optDmy || optMdy;
  }

  // Named month: "10 déc. 2026" or "Dec 10, 2026"
  const norm = normalizeHeader(s);
  const frMatch = norm.match(/\b(\d{1,2})\s+([a-z]+)\s+(\d{4})\b/);
  if (frMatch && MONTH_NAME_MAP[frMatch[2]]) {
    const d = Number(frMatch[1]);
    const m = MONTH_NAME_MAP[frMatch[2]];
    const y = Number(frMatch[3]);
    if (isValidYmd(y, m, d)) return `${y}-${pad2(m)}-${pad2(d)}`;
  }
  const enMatch = norm.match(/\b([a-z]+)\s+(\d{1,2})\s+(\d{4})\b/);
  if (enMatch && MONTH_NAME_MAP[enMatch[1]]) {
    const m = MONTH_NAME_MAP[enMatch[1]];
    const d = Number(enMatch[2]);
    const y = Number(enMatch[3]);
    if (isValidYmd(y, m, d)) return `${y}-${pad2(m)}-${pad2(d)}`;
  }

  return null;
}

function normalizePaymentLabel(raw: string): string {
  const norm = normalizeHeader(raw);
  if (!norm) return 'Terminal de paiement';
  if (norm.includes('interac') || norm.includes('debit')) return 'Interac / Débit';
  if (norm.includes('visa')) return 'Carte Visa (Terminal)';
  if (norm.includes('mastercard') || norm.includes('master card')) return 'Mastercard (Terminal)';
  if (norm.includes('amex') || norm.includes('american express')) return 'Amex (Terminal)';
  if (norm.includes('cash') || norm.includes('especes') || norm.includes('comptant')) return 'Comptant';
  if (norm.includes('credit') || norm.includes('card') || norm.includes('carte')) return 'Carte de crédit (Terminal)';
  return raw.slice(0, 40);
}

function isExcludedTransactionStatus(rawStatus: string, rawAmount: number): boolean {
  if (Number.isFinite(rawAmount) && rawAmount <= 0) return true;
  if (!rawStatus) return false;
  const norm = normalizeHeader(rawStatus);
  const blockedKeywords = [
    'refund', 'rembourse', 'failed', 'echoue', 'declined', 'refuse',
    'canceled', 'cancelled', 'annule', 'void', 'chargeback', 'dispute',
    'pending', 'en attente', 'unpaid', 'non paye',
  ];
  return blockedKeywords.some((kw) => norm.includes(kw));
}

function splitTaxesByProvince(
  taxAmount: number,
  province: string
): { tps: number; tvq: number } {
  const rate = PROVINCE_TAX_RATES[province] || PROVINCE_TAX_RATES['Québec'];
  const taxCents = Math.max(0, Math.round(taxAmount * 100));
  if (taxCents === 0) return { tps: 0, tvq: 0 };

  const combined = rate.tps + rate.tvq;
  if (rate.tvq > 0 && combined > 0) {
    const tpsCents = Math.round(taxCents * (rate.tps / combined));
    const tvqCents = Math.max(0, taxCents - tpsCents);
    return { tps: tpsCents / 100, tvq: tvqCents / 100 };
  }
  return { tps: taxCents / 100, tvq: 0 };
}

function collectExistingTransactionRefs(invoices: Invoice[]): Set<string> {
  const refs = new Set<string>();
  for (const inv of invoices) {
    if (inv.id) refs.add(inv.id.trim().toLowerCase());
    const desc = inv.description || '';
    const m = desc.match(/\[TERM:([^\]]+)\]/i);
    if (m?.[1]) {
      refs.add(m[1].trim().toLowerCase());
    }
  }
  return refs;
}

export function buildTerminalPreviewRows(
  table: ParsedCsvTable,
  mapping: TerminalColumnMapping,
  taxMode: TerminalTaxMode,
  province: string,
  terminalName: string,
  existingInvoices: Invoice[]
): TerminalPreviewRow[] {
  const existingRefs = collectExistingTransactionRefs(existingInvoices);
  const seenInBatch = new Set<string>();
  const rate = PROVINCE_TAX_RATES[province] || PROVINCE_TAX_RATES['Québec'];
  const combinedRate = rate.tps + rate.tvq;

  return table.rows.map((row, idx) => {
    const getCell = (col: number) => (col >= 0 && col < row.length ? (row[col] || '').trim() : '');

    const rawDate = getCell(mapping.date);
    const parsedDate = parseTerminalDate(rawDate);
    const rawAmount = parseLocalizedAmount(getCell(mapping.amount));
    const rawTax = mapping.tax >= 0 ? parseLocalizedAmount(getCell(mapping.tax)) : NaN;
    const rawTaxSecondary =
      mapping.taxSecondary >= 0 ? parseLocalizedAmount(getCell(mapping.taxSecondary)) : NaN;
    const rawFee = mapping.fee >= 0 ? parseLocalizedAmount(getCell(mapping.fee)) : NaN;
    const rawStatus = getCell(mapping.status);
    const rawTxId = getCell(mapping.transactionId);
    const rawClient = getCell(mapping.client);
    const rawDesc = getCell(mapping.description);
    const rawRegister = getCell(mapping.register);
    const paymentMethod = normalizePaymentLabel(getCell(mapping.paymentMethod));

    const fallbackId = parsedDate && Number.isFinite(rawAmount)
      ? `AUTO-${parsedDate}-${Math.round(rawAmount * 100)}-${idx + 1}`
      : `ROW-${idx + 1}`;
    const transactionId = (rawTxId || fallbackId).slice(0, 64);
    const normalizedRef = transactionId.toLowerCase();

    let error: string | null = null;
    if (!parsedDate) {
      error = 'Date illisible';
    } else if (!Number.isFinite(rawAmount)) {
      error = 'Montant illisible';
    }

    const isExcludedStatus = error ? false : isExcludedTransactionStatus(rawStatus, rawAmount);
    const isDuplicate =
      !error &&
      (existingRefs.has(normalizedRef) || seenInBatch.has(normalizedRef));

    if (!error && !isExcludedStatus && !isDuplicate) {
      seenInBatch.add(normalizedRef);
    }

    let subtotal = 0;
    let tps = 0;
    let tvq = 0;
    let total = 0;

    if (!error && rawAmount > 0) {
      const hasPrimaryTax = Number.isFinite(rawTax) && rawTax >= 0;
      const hasSecondaryTax = Number.isFinite(rawTaxSecondary) && rawTaxSecondary >= 0;

      if (taxMode === 'from_csv' && (hasPrimaryTax || hasSecondaryTax)) {
        if (mapping.taxSecondary >= 0 && (hasPrimaryTax || hasSecondaryTax)) {
          // Separate TPS/TVH and TVQ/TVP columns (common in supermarket POS exports)
          const safeTps = Math.max(0, Math.min(hasPrimaryTax ? rawTax : 0, rawAmount));
          const remaining = Math.max(0, rawAmount - safeTps);
          const safeTvq = Math.max(0, Math.min(hasSecondaryTax ? rawTaxSecondary : 0, remaining));
          tps = Number(safeTps.toFixed(2));
          tvq = Number(safeTvq.toFixed(2));
          total = Number(rawAmount.toFixed(2));
          subtotal = Number(Math.max(0, total - tps - tvq).toFixed(2));
        } else {
          const safeTax = Math.min(rawTax, rawAmount);
          const split = splitTaxesByProvince(safeTax, province);
          tps = split.tps;
          tvq = split.tvq;
          total = Number(rawAmount.toFixed(2));
          subtotal = Number(Math.max(0, total - tps - tvq).toFixed(2));
        }
      } else if (taxMode === 'included_province' && combinedRate > 0) {
        total = Number(rawAmount.toFixed(2));
        const subCents = Math.round((total * 100) / (1 + combinedRate));
        const totalTaxCents = Math.max(0, Math.round(total * 100) - subCents);
        const split = splitTaxesByProvince(totalTaxCents / 100, province);
        subtotal = subCents / 100;
        tps = split.tps;
        tvq = split.tvq;
      } else if (taxMode === 'add_province' && combinedRate > 0) {
        subtotal = Number(rawAmount.toFixed(2));
        const tpsCents = Math.round(subtotal * 100 * rate.tps);
        const tvqCents = Math.round(subtotal * 100 * rate.tvq);
        tps = tpsCents / 100;
        tvq = tvqCents / 100;
        total = Number((subtotal + tps + tvq).toFixed(2));
      } else {
        subtotal = Number(rawAmount.toFixed(2));
        tps = 0;
        tvq = 0;
        total = subtotal;
      }
    }

    const fee = Number.isFinite(rawFee) ? Number(Math.abs(rawFee).toFixed(2)) : 0;
    const baseDesc = rawDesc || `Vente caisse / terminal ${terminalName}`;
    const fullDesc = rawRegister ? `${baseDesc} (${rawRegister})` : baseDesc;

    return {
      rowIndex: idx + 1,
      transactionId,
      date: parsedDate || rawDate || '',
      clientName: (rawClient || `Client ${terminalName}`).slice(0, 100),
      description: fullDesc.slice(0, 160),
      paymentMethod,
      rawStatus,
      isExcludedStatus,
      isDuplicate,
      selected: !error && !isExcludedStatus && !isDuplicate,
      rawAmount: Number.isFinite(rawAmount) ? rawAmount : 0,
      subtotal,
      tps,
      tvq,
      total,
      fee,
      error,
    };
  });
}

export function buildInvoiceFromTerminalRow(
  row: TerminalPreviewRow,
  province: string,
  terminalName: string,
  currency: string = 'CAD'
): Invoice {
  const safeSlug = row.transactionId.replace(/[^A-Za-z0-9_-]/g, '').slice(-12) || String(row.rowIndex);
  const year = row.date.slice(0, 4) || String(new Date().getFullYear());
  const invoiceId = `TERM-${year}-${safeSlug}-${row.rowIndex}`;

  return {
    id: invoiceId,
    clientName: row.clientName,
    date: row.date,
    dueDate: row.date,
    paymentDate: row.date,
    status: 'Payée',
    paymentStatus: 'paid',
    subtotal: row.subtotal,
    tps: row.tps,
    tvq: row.tvq,
    total: row.total,
    amountPaid: row.total,
    remainingBalance: 0,
    paymentMethod: row.paymentMethod,
    province,
    currency,
    description: `${row.description} [TERM:${row.transactionId}] (Source : ${terminalName})`,
    items: [
      {
        description: `${row.description} (${terminalName})`,
        quantity: 1,
        unitPrice: row.subtotal,
        total: row.subtotal,
      },
    ],
  };
}

export function buildFeeExpenseFromTerminalRows(
  rows: TerminalPreviewRow[],
  province: string,
  terminalName: string,
  currency: string = 'CAD'
): Expense | null {
  const totalFeeCents = rows.reduce((sum, r) => sum + Math.round(r.fee * 100), 0);
  if (totalFeeCents <= 0) return null;
  const totalFee = Number((totalFeeCents / 100).toFixed(2));
  const latestDate = rows.map((r) => r.date).sort().slice(-1)[0] || new Date().toISOString().slice(0, 10);

  return {
    id: `EXP-FEE-${Date.now().toString().slice(-6)}`,
    category: 'Autres',
    provider: `Frais terminal ${terminalName}`,
    date: latestDate,
    amountHt: totalFee,
    tps: 0,
    tvq: 0,
    total: totalFee,
    province,
    currency,
    paymentMethod: 'Prélèvement automatique',
    paymentStatus: 'paid',
    isEligible: true,
    taxDeductiblePercentage: 100,
    notes: `Frais de transaction cumulés importés depuis ${terminalName} (${rows.length} vente${rows.length > 1 ? 's' : ''}).`,
  };
}

export function generateTerminalCsvTemplate(): string {
  const header = ['Date', 'Transaction ID', 'Client', 'Description', 'Amount', 'Tax', 'Fee', 'Payment Method', 'Status'];
  const sample1 = ['2026-12-15', 'TX-1001', 'Client Comptoir', 'Vente produit A', '114.98', '14.98', '3.30', 'Interac', 'Paid'];
  const sample2 = ['2026-12-16', 'TX-1002', 'Marie Tremblay', 'Consultation rapide', '57.49', '7.49', '1.80', 'Visa', 'Paid'];
  return [header, sample1, sample2]
    .map((line) => line.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');
}

export function generateSupermarketCsvTemplate(): string {
  const header = [
    'Date vente',
    'No ticket',
    'Caisse',
    'Rayon',
    'Client',
    'Total TTC',
    'TPS',
    'TVQ',
    'Frais',
    'Mode reglement',
    'Statut',
  ];
  const sample1 = ['2026-12-28', 'Z-2026-001', 'Caisse 1', 'Rapport Z Epicerie', 'Client Supermarche', '142.85', '6.22', '12.40', '2.10', 'Interac', 'Paye'];
  const sample2 = ['2026-12-28', 'Z-2026-002', 'Caisse 2', 'Boulangerie & Frais', 'Client Supermarche', '68.90', '0.00', '0.00', '0.00', 'Comptant', 'Paye'];
  const sample3 = ['2026-12-28', 'Z-2026-003', 'Caisse 1', 'Produits menagers', 'Client Supermarche', '45.99', '2.00', '3.99', '1.25', 'Visa', 'Paye'];
  return [header, sample1, sample2, sample3]
    .map((line) => line.map((cell) => escapeCsvCell(cell)).join(';'))
    .join('\r\n');
}
