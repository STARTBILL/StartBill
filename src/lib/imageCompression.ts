/**
 * Compresses, validates, and downscales receipt images client-side before storing in Firestore.
 * Verifies magic bytes, blocks SVG/HTML/script polyglots, and keeps payloads under Firestore limits.
 */
import {
  hasDangerousTextSignature,
  matchesPdfMagicBytes,
  matchesRasterImageMagicBytes,
  readFileAsDataUrl,
  readFileBytes,
} from './fileSecurity';

const MAX_DIMENSION = 1400;
const JPEG_QUALITY = 0.82;
const MAX_RAW_FILE_BYTES = 20 * 1024 * 1024;
// Firestore document limit is 1 MB (~650 KB raw PDF becomes ~865 KB base64 DataURL)
const MAX_PDF_BYTES = 650 * 1024;
const MAX_STORED_DATAURL_CHARS = 880_000;

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Format d'image non pris en charge par le navigateur."));
    img.src = objectUrl;
  });
}

export async function prepareReceiptFile(file: File): Promise<string> {
  if (!file) {
    throw new Error('Aucun fichier sélectionné.');
  }
  if (file.size <= 0) {
    throw new Error('Le fichier sélectionné est vide.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Le fichier est trop volumineux (maximum 20 Mo).');
  }

  const mime = (file.type || '').toLowerCase();
  const lowerName = (file.name || '').toLowerCase();

  if (mime.includes('svg') || /\.(svg|svgz|html?|xhtml|js)$/i.test(lowerName)) {
    throw new Error('Les fichiers SVG, HTML ou scripts ne sont pas acceptés pour les reçus.');
  }

  const headerBytes = await readFileBytes(file, 512);
  if (hasDangerousTextSignature(headerBytes)) {
    throw new Error('Contenu SVG/HTML/script détecté et bloqué dans ce fichier.');
  }

  const isPdf = mime === 'application/pdf' || lowerName.endsWith('.pdf');
  if (isPdf) {
    if (!matchesPdfMagicBytes(headerBytes)) {
      throw new Error('Le fichier PDF ne possède pas une signature %PDF- valide.');
    }
    if (file.size > MAX_PDF_BYTES) {
      throw new Error('Le PDF est trop volumineux pour le stockage sécurisé (maximum 650 Ko).');
    }
    const pdfDataUrl = await readFileAsDataUrl(file);
    if (pdfDataUrl.length > MAX_STORED_DATAURL_CHARS) {
      throw new Error('Le PDF encodé dépasse la taille maximale autorisée.');
    }
    return pdfDataUrl;
  }

  if (mime && !mime.startsWith('image/')) {
    throw new Error('Seules les images (PNG, JPG, WebP, GIF) et PDF valides sont acceptés.');
  }

  // Require valid raster magic bytes for standard image types
  const detectedRaster = matchesRasterImageMagicBytes(headerBytes);
  if (
    (/image\/(png|jpeg|jpg|gif|webp)/i.test(mime) || /\.(png|jpe?g|gif|webp)$/i.test(lowerName)) &&
    !detectedRaster
  ) {
    throw new Error('Signature de fichier image invalide ou corrompue.');
  }

  // Re-encode via canvas to strip metadata/EXIF & resize cleanly
  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objectUrl);
      const srcWidth = img.naturalWidth || img.width || 0;
      const srcHeight = img.naturalHeight || img.height || 0;

      if (srcWidth > 0 && srcHeight > 0 && srcWidth <= 12000 && srcHeight <= 12000) {
        const scale = Math.min(1, MAX_DIMENSION / Math.max(srcWidth, srcHeight));
        const targetWidth = Math.max(1, Math.round(srcWidth * scale));
        const targetHeight = Math.max(1, Math.round(srcHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetWidth, targetHeight);
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          const compressed = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
          if (compressed && compressed.startsWith('data:image/jpeg') && compressed.length <= MAX_STORED_DATAURL_CHARS) {
            return compressed;
          }
        }
      }
    } catch {
      if (!detectedRaster) {
        throw new Error("Format d'image non pris en charge ou corrompu.");
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  if (!detectedRaster) {
    throw new Error('Seules les images PNG, JPG, WebP, GIF ou PDF valides sont acceptées.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (rawDataUrl.length > MAX_STORED_DATAURL_CHARS) {
    throw new Error('L’image dépasse la limite de taille autorisée (880 Ko après encodage).');
  }
  return rawDataUrl;
}
