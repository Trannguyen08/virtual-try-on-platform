import { API_BASE_URL } from './config';
import {
  AdminAuditLogsQuery,
  AdminOverviewStats,
  AdminUser,
  AdminUsersQuery,
  AuditLogItem,
  AuthApiError,
  AuthResponse,
  ChangePasswordPayload,
  GoogleConfigResponse,
  LoginCredentials,
  MessageApiResponse,
  PaginatedResponse,
  RegisterCredentials,
  ResetPasswordPayload,
  UpdateProfilePayload,
  User,
  VerifyOtpPayload,
} from './authTypes';

const STORAGE_KEY_USER = 'vfit_auth_user';
const STORAGE_KEY_TOKEN = 'vfit_auth_token';

export const AUTH_SESSION_UPDATED_EVENT = 'vfit_auth_session_updated';
export const AUTH_SESSION_EXPIRED_EVENT = 'vfit_auth_session_expired';

interface Envelope<T> {
  data: T | null;
  error: {
    code: string;
    message: string;
    details?: Array<{ field: string; message: string }>;
  } | null;
}

interface AuthFetchConfig {
  retryOnAuthError?: boolean;
}

let inFlightRefresh: Promise<AuthResponse> | null = null;

function saveSession(user: User, token: string): void {
  localStorage.setItem(STORAGE_KEY_TOKEN, token);
  localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(user));
}

function clearSession(): void {
  sessionStorage.removeItem(STORAGE_KEY_TOKEN);
  sessionStorage.removeItem(STORAGE_KEY_USER);
  localStorage.removeItem(STORAGE_KEY_TOKEN);
  localStorage.removeItem(STORAGE_KEY_USER);
}

async function rawAuthFetch<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new AuthApiError('Không thể kết nối tới máy chủ xác thực.', 0, 'NETWORK_ERROR');
  }

  const retryHeader = response.headers.get('Retry-After');
  const retryAfterSeconds = retryHeader ? Number.parseInt(retryHeader, 10) : undefined;

  let payload: Envelope<T> | null = null;
  try {
    payload = (await response.json()) as Envelope<T>;
  } catch {
    payload = null;
  }

  if (!response.ok || payload?.error) {
    const firstDetail = payload?.error?.details?.[0]?.message;
    const msg =
      firstDetail ||
      payload?.error?.message ||
      `Yêu cầu thất bại (mã ${response.status})`;
    const code = payload?.error?.code || 'HTTP_ERROR';
    throw new AuthApiError(
      msg,
      response.status,
      code,
      Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
    );
  }

  if (payload?.data === null || payload?.data === undefined) {
    throw new AuthApiError('Phản hồi từ máy chủ không hợp lệ', response.status, 'EMPTY_RESPONSE');
  }

  return payload.data;
}

async function refreshSessionSingleFlight(): Promise<AuthResponse> {
  if (!inFlightRefresh) {
    inFlightRefresh = rawAuthFetch<AuthResponse>('/api/auth/refresh', {
      method: 'POST',
    })
      .then((data) => {
        saveSession(data.user, data.access_token);
        window.dispatchEvent(new CustomEvent(AUTH_SESSION_UPDATED_EVENT, { detail: data }));
        return data;
      })
      .finally(() => {
        inFlightRefresh = null;
      });
  }
  return inFlightRefresh;
}

async function authFetch<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string | null,
  config: AuthFetchConfig = {},
): Promise<T> {
  const activeToken = accessToken ?? authService.getStoredSession().token;
  try {
    return await rawAuthFetch<T>(path, options, accessToken ? accessToken : config.retryOnAuthError ? activeToken : undefined);
  } catch (err) {
    const shouldRetry =
      config.retryOnAuthError &&
      err instanceof AuthApiError &&
      err.status === 401 &&
      path !== '/api/auth/refresh' &&
      path !== '/api/auth/login';

    if (!shouldRetry) {
      throw err;
    }

    try {
      const refreshed = await refreshSessionSingleFlight();
      return await rawAuthFetch<T>(path, options, refreshed.access_token);
    } catch {
      clearSession();
      window.dispatchEvent(new CustomEvent(AUTH_SESSION_EXPIRED_EVENT));
      throw err;
    }
  }
}

export const authService = {
  async login(credentials: LoginCredentials): Promise<AuthResponse> {
    const data = await rawAuthFetch<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: credentials.email.trim(),
        password: credentials.password,
        remember_me: Boolean(credentials.rememberMe),
      }),
    });
    saveSession(data.user, data.access_token);
    return data;
  },

  async register(credentials: RegisterCredentials): Promise<MessageApiResponse> {
    return rawAuthFetch<MessageApiResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        full_name: credentials.fullName.trim(),
        email: credentials.email.trim(),
        password: credentials.password,
        confirm_password: credentials.confirmPassword,
        agree_terms: credentials.agreeTerms,
      }),
    });
  },

  async verifyOtp(payload: VerifyOtpPayload): Promise<AuthResponse> {
    const data = await rawAuthFetch<AuthResponse>('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({
        email: payload.email.trim(),
        otp_code: payload.otpCode.trim(),
        purpose: payload.purpose || 'register',
      }),
    });
    saveSession(data.user, data.access_token);
    return data;
  },

  async resendOtp(email: string, purpose: 'register' | 'reset_password'): Promise<MessageApiResponse> {
    return rawAuthFetch<MessageApiResponse>('/api/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify({
        email: email.trim(),
        purpose,
      }),
    });
  },

  async forgotPassword(email: string): Promise<MessageApiResponse> {
    return rawAuthFetch<MessageApiResponse>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    });
  },

  async resetPassword(payload: ResetPasswordPayload): Promise<MessageApiResponse> {
    return rawAuthFetch<MessageApiResponse>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: payload.email.trim(),
        otp_code: payload.otpCode.trim(),
        new_password: payload.newPassword,
        confirm_password: payload.confirmPassword,
      }),
    });
  },

  async getGoogleConfig(): Promise<GoogleConfigResponse> {
    return rawAuthFetch<GoogleConfigResponse>('/api/auth/google/config', { method: 'GET' });
  },

  async googleLoginWithIdToken(idToken: string): Promise<AuthResponse> {
    const data = await rawAuthFetch<AuthResponse>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ id_token: idToken }),
    });
    saveSession(data.user, data.access_token);
    return data;
  },

  async refreshSession(): Promise<AuthResponse> {
    return refreshSessionSingleFlight();
  },

  async fetchMe(token?: string | null): Promise<User> {
    return authFetch<User>('/api/auth/me', { method: 'GET' }, token, { retryOnAuthError: true });
  },

  async updateProfile(payload: UpdateProfilePayload, token?: string | null): Promise<User> {
    const updated = await authFetch<User>(
      '/api/auth/me',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      token,
      { retryOnAuthError: true },
    );
    const activeToken = token ?? authService.getStoredSession().token;
    if (activeToken) {
      saveSession(updated, activeToken);
    }
    return updated;
  },

  async changePassword(payload: ChangePasswordPayload, token?: string | null): Promise<AuthResponse> {
    const data = await authFetch<AuthResponse>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
      { retryOnAuthError: true },
    );
    saveSession(data.user, data.access_token);
    return data;
  },

  async adminGetOverview(token?: string | null): Promise<AdminOverviewStats> {
    return authFetch<AdminOverviewStats>('/api/auth/admin/overview', { method: 'GET' }, token, {
      retryOnAuthError: true,
    });
  },

  async adminListUsers(
    params?: AdminUsersQuery,
    token?: string | null,
  ): Promise<PaginatedResponse<AdminUser>> {
    const qs = new URLSearchParams();
    qs.set('page', String(params?.page ?? 1));
    qs.set('page_size', String(params?.page_size ?? 10));
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.role) qs.set('role', params.role);
    if (typeof params?.is_active === 'boolean') qs.set('is_active', String(params.is_active));
    if (params?.locked_only) qs.set('locked_only', 'true');
    return authFetch<PaginatedResponse<AdminUser>>(
      `/api/auth/admin/users?${qs.toString()}`,
      { method: 'GET' },
      token,
      { retryOnAuthError: true },
    );
  },

  async adminUpdateUserStatus(
    userId: string,
    isActive: boolean,
    token?: string | null,
  ): Promise<AdminUser> {
    return authFetch<AdminUser>(
      `/api/auth/admin/users/${encodeURIComponent(userId)}/status`,
      {
        method: 'PUT',
        body: JSON.stringify({ is_active: isActive }),
      },
      token,
      { retryOnAuthError: true },
    );
  },

  async adminUnlockUser(userId: string, token?: string | null): Promise<AdminUser> {
    return authFetch<AdminUser>(
      `/api/auth/admin/users/${encodeURIComponent(userId)}/unlock`,
      { method: 'POST' },
      token,
      { retryOnAuthError: true },
    );
  },

  async adminListAuditLogs(
    params?: AdminAuditLogsQuery,
    token?: string | null,
  ): Promise<PaginatedResponse<AuditLogItem>> {
    const qs = new URLSearchParams();
    qs.set('page', String(params?.page ?? 1));
    qs.set('page_size', String(params?.page_size ?? 10));
    if (params?.event_type) qs.set('event_type', params.event_type);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.email?.trim()) qs.set('email', params.email.trim());
    if (typeof params?.success === 'boolean') qs.set('success', String(params.success));
    if (params?.risk_only) qs.set('risk_only', 'true');
    return authFetch<PaginatedResponse<AuditLogItem>>(
      `/api/auth/admin/audit-logs?${qs.toString()}`,
      { method: 'GET' },
      token,
      { retryOnAuthError: true },
    );
  },

  async logout(token?: string | null): Promise<MessageApiResponse> {
    try {
      return await rawAuthFetch<MessageApiResponse>(
        '/api/auth/logout',
        { method: 'POST' },
        token,
      );
    } finally {
      clearSession();
    }
  },

  getStoredSession(): { user: User | null; token: string | null } {
    try {
      const token =
        localStorage.getItem(STORAGE_KEY_TOKEN) ||
        sessionStorage.getItem(STORAGE_KEY_TOKEN);
      const userRaw =
        localStorage.getItem(STORAGE_KEY_USER) ||
        sessionStorage.getItem(STORAGE_KEY_USER);
      if (token && userRaw) {
        return { token, user: JSON.parse(userRaw) as User };
      }
    } catch {
      clearSession();
    }
    return { user: null, token: null };
  },

  clearLocalSession(): void {
    clearSession();
  },
};
