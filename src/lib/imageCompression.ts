/**
 * Compresses and downscales receipt images client-side before sending to OCR and storing in Firestore.
 * Keeps receipt text crisp (~1400px max dimension) while reducing 5-12 MB mobile photos to ~150-300 KB.
 */

const MAX_DIMENSION = 1400;
const JPEG_QUALITY = 0.82;
const MAX_RAW_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PDF_BYTES = 8 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Format d'image non pris en charge par le navigateur."));
    img.src = objectUrl;
  });
}

export async function prepareReceiptFileForOcr(file: File): Promise<string> {
  if (!file) {
    throw new Error('Aucun fichier sélectionné.');
  }

  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Le fichier est trop volumineux (maximum 20 Mo).');
  }

  const mime = (file.type || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (isPdf) {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error('Le PDF est trop volumineux pour l’OCR (maximum 8 Mo).');
    }
    return readFileAsDataUrl(file);
  }

  if (mime === 'image/svg+xml') {
    throw new Error('Les fichiers SVG ne sont pas acceptés pour les reçus.');
  }

  // Try fast canvas resize + JPEG compression for raster images
  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objectUrl);
      const srcWidth = img.naturalWidth || img.width || 0;
      const srcHeight = img.naturalHeight || img.height || 0;

      if (srcWidth > 0 && srcHeight > 0) {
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
          if (compressed && compressed.startsWith('data:image/jpeg')) {
            return compressed;
          }
        }
      }
    } catch {
      // Fallback to raw DataURL if browser cannot decode format on canvas (e.g., HEIC)
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  return readFileAsDataUrl(file);
}
