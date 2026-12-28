/**
 * Resolves the backend API base URL for split frontend/backend deployments (Solution 2).
 * - When VITE_API_BASE_URL is unset (local dev, AI Studio, single-server deploy),
 *   requests stay on the same origin ('/api/...').
 * - When VITE_API_BASE_URL is set (e.g. 'https://api.startbill.ca'),
 *   requests target that backend origin cleanly without trailing slashes.
 */
function resolveApiBaseUrl(): string {
  const rawValue = (import.meta.env?.VITE_API_BASE_URL ?? '').toString().trim();
  if (!rawValue) return '';

  try {
    const parsed = new URL(rawValue);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export const API_BASE_URL = resolveApiBaseUrl();

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}
