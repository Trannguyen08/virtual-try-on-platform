// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_SESSION_EXPIRED_EVENT,
  authService,
} from '../api/authService';

describe('authService unit tests (Auth Core & Admin Pagination)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('TC-FE-UNIT-01 deduplicates concurrent 401 refreshes via single-flight mutex', async () => {
    localStorage.setItem('vfit_auth_token', 'expired-token');
    localStorage.setItem(
      'vfit_auth_user',
      JSON.stringify({ id: 'u1', email: 'user@tryon.dev', name: 'User', role: 'user', provider: 'local', isVerified: true }),
    );

    let refreshCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get('Authorization');

      if (url.endsWith('/api/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return new Response(
          JSON.stringify({
            data: {
              user: { id: 'u1', email: 'user@tryon.dev', name: 'User', role: 'user', provider: 'local', isVerified: true },
              access_token: 'fresh-token-123',
              token_type: 'bearer',
              expires_in: 900,
              message: 'Refreshed',
            },
            error: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (authHeader === 'Bearer expired-token') {
        return new Response(
          JSON.stringify({ data: null, error: { code: 'TOKEN_EXPIRED', message: 'Expired' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          data: { id: 'u1', email: 'user@tryon.dev', name: 'User', role: 'user', provider: 'local', isVerified: true },
          error: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    vi.stubGlobal('fetch', fetchMock);

    const results = await Promise.all([
      authService.fetchMe('expired-token'),
      authService.fetchMe('expired-token'),
      authService.fetchMe('expired-token'),
    ]);

    expect(refreshCalls).toBe(1);
    expect(results).toHaveLength(3);
    expect(localStorage.getItem('vfit_auth_token')).toBe('fresh-token-123');
  });

  it('TC-FE-UNIT-02 clears local session and dispatches expired event when refresh fails', async () => {
    localStorage.setItem('vfit_auth_token', 'bad-token');
    localStorage.setItem('vfit_auth_user', JSON.stringify({ id: 'u1' }));

    const expiredListener = vi.fn();
    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, expiredListener);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ data: null, error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(authService.fetchMe('bad-token')).rejects.toThrow();
    expect(localStorage.getItem('vfit_auth_token')).toBeNull();
    expect(expiredListener).toHaveBeenCalledTimes(1);

    window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, expiredListener);
  });

  it('TC-FE-UNIT-03 sends 10-per-page pagination & filter query params for Admin APIs', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        requestedUrls.push(String(input));
        return new Response(
          JSON.stringify({
            data: { items: [], total: 0, page: 2, page_size: 10, total_pages: 1 },
            error: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    await authService.adminListUsers(
      { page: 2, page_size: 10, search: 'tran chi nguyen', role: 'user', is_active: true },
      'admin-jwt',
    );
    await authService.adminListAuditLogs(
      { page: 3, page_size: 10, search: 'dang nhap', risk_only: true },
      'admin-jwt',
    );

    expect(requestedUrls[0]).toContain('/api/auth/admin/users?');
    expect(requestedUrls[0]).toContain('page=2');
    expect(requestedUrls[0]).toContain('page_size=10');
    expect(requestedUrls[0]).toContain('search=tran+chi+nguyen');
    expect(requestedUrls[0]).toContain('role=user');
    expect(requestedUrls[0]).toContain('is_active=true');

    expect(requestedUrls[1]).toContain('/api/auth/admin/audit-logs?');
    expect(requestedUrls[1]).toContain('page=3');
    expect(requestedUrls[1]).toContain('page_size=10');
    expect(requestedUrls[1]).toContain('risk_only=true');
  });
});
