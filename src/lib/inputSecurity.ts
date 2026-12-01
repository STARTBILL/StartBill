/**
 * Input, URL, and Media Security Helpers
 * Protects against XSS, unsafe URL schemes (javascript:, data:text/html, data:image/svg+xml),
 * open redirects, and reverse tabnabbing.
 */

export function sanitizeTextInput(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function isSafeExternalUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeStripeRedirectUrl(rawUrl?: string | null): boolean {
  if (!isSafeExternalUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl!.trim());
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'checkout.stripe.com' ||
        parsed.hostname === 'billing.stripe.com' ||
        parsed.hostname.endsWith('.stripe.com'))
    );
  } catch {
    return false;
  }
}

export function isSafeImageSrc(rawSrc?: string | null): string | undefined {
  if (!rawSrc || typeof rawSrc !== 'string') return undefined;
  const trimmed = rawSrc.trim();
  if (!trimmed) return undefined;

  // Allow safe local relative assets
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  // Allow safe raster base64 data URLs (strictly exclude SVG which can embed scripts)
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }

  // Allow standard http/https URLs
  if (isSafeExternalUrl(trimmed)) {
    return trimmed;
  }

  return undefined;
}

export function openSafeExternalWindow(
  rawUrl: string,
  allowedSchemes: Array<'https:' | 'http:' | 'mailto:' | 'sms:'> = ['https:', 'http:']
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  try {
    // Handle mailto: and sms: carefully since URL.hostname may be empty
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('mailto:') && allowedSchemes.includes('mailto:')) {
      window.open(trimmed, '_blank', 'noopener,noreferrer');
      return true;
    }
    if (lower.startsWith('sms:') && allowedSchemes.includes('sms:')) {
      window.open(trimmed, '_blank', 'noopener,noreferrer');
      return true;
    }
    const parsed = new URL(trimmed);
    if (allowedSchemes.includes(parsed.protocol as 'https:' | 'http:')) {
      window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
