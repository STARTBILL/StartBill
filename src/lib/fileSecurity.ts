/**
 * File Upload, Image Re-encoding, Filename Sanitization & CSV Export Security Helpers
 * Protects against SVG XSS, polyglot payloads, malicious extensions, path traversal,
 * oversized uploads, and CSV Formula Injection (DDE/Excel).
 */

const DANGEROUS_TEXT_PREFIX_RE = /^\s*(?:<\?xml|<svg\b|<!doctype\b|<html\b|<script\b|<iframe\b)/i;
const DANGEROUS_EXTENSION_RE = /\.(svg|svgz|html?|xhtml|js|mjs|cjs|ts|php|phtml|exe|bat|cmd|sh|ps1|vbs|jar|scr)$/i;

export function sanitizeFilename(rawName: string, fallback = 'document'): string {
  const base = (rawName || '')
    .split(/[\\/]/)
    .pop() || fallback;
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

export async function readFileBytes(file: File, maxBytes = 512): Promise<Uint8Array> {
  const slice = file.slice(0, maxBytes);
  const buffer = await slice.arrayBuffer();
  return new Uint8Array(buffer);
}

export function hasDangerousTextSignature(bytes: Uint8Array): boolean {
  try {
    const snippet = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return DANGEROUS_TEXT_PREFIX_RE.test(snippet);
  } catch {
    return false;
  }
}

export function matchesPdfMagicBytes(bytes: Uint8Array): boolean {
  // %PDF-
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

export function matchesRasterImageMagicBytes(bytes: Uint8Array): 'png' | 'jpeg' | 'gif' | 'webp' | null {
  if (bytes.length < 4) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  // GIF: 47 49 46 38
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'gif';
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return null;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
    reader.readAsDataURL(file);
  });
}

function loadImageFromObjectUrl(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Format d'image invalide ou corrompu."));
    img.src = objectUrl;
  });
}

/**
 * Strictly validates and re-encodes uploaded logos/signatures via Canvas
 * to neutralize embedded SVG/script payloads and strip metadata.
 */
export async function validateAndPrepareImageAsset(
  file: File,
  options: { maxRawBytes?: number; maxDimension?: number; mimeType?: 'image/png' | 'image/jpeg' } = {}
): Promise<string> {
  const maxRawBytes = options.maxRawBytes ?? 2 * 1024 * 1024;
  const maxDimension = options.maxDimension ?? 640;
  const outputMime = options.mimeType ?? 'image/png';

  if (!file) throw new Error('Aucun fichier sélectionné.');
  if (file.size <= 0) throw new Error('Le fichier sélectionné est vide.');
  if (file.size > maxRawBytes) {
    throw new Error(`Image trop volumineuse (maximum ${Math.round(maxRawBytes / (1024 * 1024))} Mo).`);
  }

  const mime = (file.type || '').toLowerCase();
  const lowerName = (file.name || '').toLowerCase();

  if (mime.includes('svg') || DANGEROUS_EXTENSION_RE.test(lowerName)) {
    throw new Error('Format non autorisé. Utilisez uniquement PNG, JPG, WebP ou GIF.');
  }
  if (mime && !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime)) {
    throw new Error('Format d’image non supporté. Utilisez PNG, JPG, WebP ou GIF.');
  }

  const headerBytes = await readFileBytes(file, 512);
  if (hasDangerousTextSignature(headerBytes)) {
    throw new Error('Contenu de fichier non sécurisé détecté et bloqué.');
  }
  if (!matchesRasterImageMagicBytes(headerBytes)) {
    throw new Error('Signature de fichier image invalide (PNG, JPG, WebP ou GIF requis).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageFromObjectUrl(objectUrl);
    const srcW = img.naturalWidth || img.width || 0;
    const srcH = img.naturalHeight || img.height || 0;
    if (srcW <= 0 || srcH <= 0 || srcW > 10000 || srcH > 10000) {
      throw new Error('Dimensions d’image invalides.');
    }

    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Impossible de traiter cette image dans le navigateur.');
    }

    if (outputMime === 'image/jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const reencoded = canvas.toDataURL(outputMime, outputMime === 'image/jpeg' ? 0.86 : undefined);
    if (!reencoded || !reencoded.startsWith(`data:${outputMime};base64,`)) {
      throw new Error('Échec de la ré-encodage sécurisé de l’image.');
    }
    return reencoded;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function validateClientDocumentFile(
  file: File,
  maxBytes = 10 * 1024 * 1024
): Promise<{ safeName: string; sizeLabel: string }> {
  if (!file) throw new Error('Aucun fichier sélectionné.');
  if (file.size <= 0) throw new Error('Le fichier sélectionné est vide.');
  if (file.size > maxBytes) {
    throw new Error(`Fichier trop volumineux (maximum ${Math.round(maxBytes / (1024 * 1024))} Mo).`);
  }

  const safeName = sanitizeFilename(file.name, 'document');
  const lowerName = safeName.toLowerCase();
  if (DANGEROUS_EXTENSION_RE.test(lowerName)) {
    throw new Error('Extension de fichier dangereuse refusée.');
  }

  const allowedExt = /\.(pdf|doc|docx|csv|xlsx)$/i;
  if (!allowedExt.test(lowerName)) {
    throw new Error('Formats autorisés uniquement : PDF, DOC, DOCX, CSV, XLSX.');
  }

  const headerBytes = await readFileBytes(file, 512);
  if (hasDangerousTextSignature(headerBytes)) {
    throw new Error('Contenu HTML/SVG/Script détecté et bloqué.');
  }

  if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    if (!matchesPdfMagicBytes(headerBytes)) {
      throw new Error('Le fichier PDF ne possède pas un en-tête %PDF- valide.');
    }
  }

  const sizeKb = Math.max(1, Math.round(file.size / 1024));
  const sizeLabel = sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;
  return { safeName, sizeLabel };
}

/**
 * Neutralizes spreadsheet Formula Injection (=, +, -, @, tab, CR)
 * and properly escapes quotes for RFC-4180 CSV output.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  const formulaSafe = /^[\s]*[=+\-@\t\r]/.test(cleaned) ? `'${cleaned}` : cleaned;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function downloadSafeCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const safeFile = sanitizeFilename(filename, 'export.csv');
  const finalName = safeFile.toLowerCase().endsWith('.csv') ? safeFile : `${safeFile}.csv`;
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const csvBody = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', finalName);
  link.setAttribute('rel', 'noopener noreferrer');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
