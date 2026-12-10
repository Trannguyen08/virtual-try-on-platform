import { API_BASE_URL } from './config';
import { authService } from './authService';

export function privateHeaders(): Record<string, string> {
  const token = authService.getStoredSession().token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function privateFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input), window.location.href);
  if (url.origin !== new URL(API_BASE_URL).origin) return fetch(input, init);
  const headers = new Headers(init.headers);
  Object.entries(privateHeaders()).forEach(([key, value]) => headers.set(key, value));
  return fetch(input, { ...init, headers, credentials: 'include' });
}
