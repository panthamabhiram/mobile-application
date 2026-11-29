export const CLOUD_BACKEND_URL = 'https://verve-backend-wmnd.onrender.com';

/**
 * Resolves the API origin cleanly across environments:
 * - Vite dev server (localhost:5173): relative /api (proxied to 127.0.0.1:8000)
 * - Capacitor native WebView (capacitor://, https://localhost without 5173, file://): Render backend
 * - Explicit VITE_API_BASE_URL override (when set)
 */
export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (configured) return configured.replace(/\/+$/, '');

  if (typeof window !== 'undefined') {
    const { protocol, hostname, port } = window.location;
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    const isNative = Boolean(cap?.isNativePlatform?.()) || protocol === 'capacitor:' || protocol === 'file:';
    const isCapacitorLocalhost = hostname === 'localhost' && port !== '5173' && port !== '4173';
    if (isNative || isCapacitorLocalhost) {
      return CLOUD_BACKEND_URL;
    }
  }
  return '';
}

export function apiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path) || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }
  const base = getApiBaseUrl();
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalized}` : normalized;
}
