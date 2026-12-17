// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authService } from './authService';

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });
describe('TC-AUTH-32C: frontend auth client', () => {
  it('retrieves Google configuration and refreshes with credentialed cookies', async () => {
    const user = { id: 'synthetic', email: 'user@example.test', name: 'Test', role: 'user' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { enabled: true, auth_url: '/api/auth/google/login' }, error: null }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { user, access_token: 'synthetic-token', expires_in: 60 }, error: null }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect((await authService.getGoogleConfig()).enabled).toBe(true);
    await authService.refreshSession();
    expect(fetchMock.mock.calls[1][0]).toContain('/api/auth/refresh');
    expect(fetchMock.mock.calls[1][1].credentials).toBe('include');
    expect(authService.getStoredSession().user?.id).toBe('synthetic');
  });
  it('clears local session after logout even on network error', async () => {
    localStorage.setItem('vfit_auth_token', 'synthetic-token');
    localStorage.setItem('vfit_auth_user', JSON.stringify({ id: 'synthetic' }));
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(authService.logout('synthetic-token')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(authService.getStoredSession().token).toBeNull();
  });
});
