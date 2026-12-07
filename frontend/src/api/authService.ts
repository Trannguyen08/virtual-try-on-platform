import { API_BASE_URL } from './config';
import {
  AuthApiError,
  AuthResponse,
  GoogleConfigResponse,
  LoginCredentials,
  MessageApiResponse,
  RegisterCredentials,
  ResetPasswordPayload,
  User,
  VerifyOtpPayload,
} from './authTypes';

const STORAGE_KEY_USER = 'vfit_auth_user';
const STORAGE_KEY_TOKEN = 'vfit_auth_token';

interface Envelope<T> {
  data: T | null;
  error: {
    code: string;
    message: string;
    details?: Array<{ field: string; message: string }>;
  } | null;
}

async function authFetch<T>(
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

export const authService = {
  async login(credentials: LoginCredentials): Promise<AuthResponse> {
    const data = await authFetch<AuthResponse>('/api/auth/login', {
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
    return authFetch<MessageApiResponse>('/api/auth/register', {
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
    const data = await authFetch<AuthResponse>('/api/auth/verify-otp', {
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
    return authFetch<MessageApiResponse>('/api/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify({
        email: email.trim(),
        purpose,
      }),
    });
  },

  async forgotPassword(email: string): Promise<MessageApiResponse> {
    return authFetch<MessageApiResponse>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    });
  },

  async resetPassword(payload: ResetPasswordPayload): Promise<MessageApiResponse> {
    return authFetch<MessageApiResponse>('/api/auth/reset-password', {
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
    return authFetch<GoogleConfigResponse>('/api/auth/google/config', { method: 'GET' });
  },

  async googleLoginWithIdToken(idToken: string): Promise<AuthResponse> {
    const data = await authFetch<AuthResponse>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ id_token: idToken }),
    });
    saveSession(data.user, data.access_token);
    return data;
  },

  async refreshSession(): Promise<AuthResponse> {
    const data = await authFetch<AuthResponse>('/api/auth/refresh', {
      method: 'POST',
    });
    saveSession(data.user, data.access_token);
    return data;
  },

  async fetchMe(token: string): Promise<User> {
    return authFetch<User>('/api/auth/me', { method: 'GET' }, token);
  },

  async logout(token?: string | null): Promise<MessageApiResponse> {
    try {
      return await authFetch<MessageApiResponse>(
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
