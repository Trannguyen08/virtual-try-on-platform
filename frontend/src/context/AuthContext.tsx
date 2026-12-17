import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../api/config';
import {
  AUTH_SESSION_EXPIRED_EVENT,
  AUTH_SESSION_UPDATED_EVENT,
  authService,
} from '../api/authService';
import {
  AuthApiError,
  AuthResponse,
  AuthState,
  ChangePasswordPayload,
  LoginCredentials,
  MessageApiResponse,
  RegisterCredentials,
  ResetPasswordPayload,
  UpdateProfilePayload,
  User,
  VerifyOtpPayload,
} from '../api/authTypes';
import { useToast } from './ToastContext';

interface AuthContextType extends AuthState {
  login: (credentials: LoginCredentials) => Promise<User>;
  register: (data: RegisterCredentials) => Promise<MessageApiResponse>;
  verifyOtp: (payload: VerifyOtpPayload) => Promise<void>;
  resendOtp: (email: string, purpose: 'register' | 'reset_password') => Promise<MessageApiResponse>;
  forgotPassword: (email: string) => Promise<MessageApiResponse>;
  resetPassword: (payload: ResetPasswordPayload) => Promise<MessageApiResponse>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<User>;
  changePassword: (payload: ChangePasswordPayload) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEFAULT_ACCESS_TTL_SECONDS = 30 * 60;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { showToast } = useToast();
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const refreshTimerRef = useRef<number | null>(null);

  const clearScheduledRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const scheduleSilentRefresh = useCallback(
    (expiresInSeconds: number = DEFAULT_ACCESS_TTL_SECONDS) => {
      clearScheduledRefresh();
      // Refresh ~2 minutes before access token expires (minimum 30s)
      const refreshDelayMs = Math.max(30_000, (expiresInSeconds - 120) * 1000);
      refreshTimerRef.current = window.setTimeout(async () => {
        try {
          const refreshed = await authService.refreshSession();
          setUser(refreshed.user);
          setToken(refreshed.access_token);
          scheduleSilentRefresh(refreshed.expires_in);
        } catch {
          authService.clearLocalSession();
          setUser(null);
          setToken(null);
          showToast('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'warning', 4000);
        }
      }, refreshDelayMs);
    },
    [clearScheduledRefresh, showToast],
  );

  const handleAuthError = useCallback(
    (err: unknown, fallbackMessage: string): never => {
      const message = err instanceof Error ? err.message : fallbackMessage;
      setError(message);
      const toastType =
        err instanceof AuthApiError && (err.status === 429 || err.status === 423)
          ? 'warning'
          : 'error';
      showToast(message, toastType, 4000);
      throw err;
    },
    [showToast],
  );

  // Listen to silent refresh events triggered by authFetch interceptor
  useEffect(() => {
    const onSessionUpdated = (e: Event) => {
      const detail = (e as CustomEvent<AuthResponse>).detail;
      if (detail?.user && detail?.access_token) {
        setUser(detail.user);
        setToken(detail.access_token);
        scheduleSilentRefresh(detail.expires_in);
      }
    };
    const onSessionExpired = () => {
      clearScheduledRefresh();
      setUser(null);
      setToken(null);
      showToast('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'warning', 4000);
    };

    window.addEventListener(AUTH_SESSION_UPDATED_EVENT, onSessionUpdated);
    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, onSessionExpired);
    return () => {
      window.removeEventListener(AUTH_SESSION_UPDATED_EVENT, onSessionUpdated);
      window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, onSessionExpired);
    };
  }, [clearScheduledRefresh, scheduleSilentRefresh, showToast]);

  // Restore session from localStorage or refresh HttpOnly cookie (including Google OAuth callback)
  useEffect(() => {
    let active = true;
    const initAuth = async () => {
      const params = new URLSearchParams(window.location.search);
      const googleStatus = params.get('auth');
      if (googleStatus === 'google_error') {
        const reason = params.get('reason') || 'unknown';
        showToast(`Đăng nhập Google thất bại (${reason}).`, 'error', 4000);
        window.history.replaceState(null, '', window.location.pathname);
      }

      const stored = authService.getStoredSession();
      // A guest has no local session to restore. Avoid a refresh request that
      // can only return 401 when there is no refresh cookie. Google OAuth is
      // the exception because its callback supplies the HttpOnly cookie.
      if (!stored.token && googleStatus !== 'google_success') {
        if (active) setIsLoading(false);
        return;
      }
      if (stored.token && googleStatus !== 'google_success') {
        try {
          const freshUser = await authService.fetchMe(stored.token);
          const latestToken = authService.getStoredSession().token || stored.token;
          if (active) {
            setUser(freshUser);
            setToken(latestToken);
            scheduleSilentRefresh(DEFAULT_ACCESS_TTL_SECONDS);
            setIsLoading(false);
          }
          return;
        } catch {
          // Access token expired; fall through to silent refresh
        }
      }

      try {
        const refreshed = await authService.refreshSession();
        if (active) {
          setUser(refreshed.user);
          setToken(refreshed.access_token);
          scheduleSilentRefresh(refreshed.expires_in);
          if (googleStatus === 'google_success') {
            showToast(refreshed.message || 'Đăng nhập Google thành công!', 'success', 4000);
            window.history.replaceState(null, '', window.location.pathname);
          }
        }
      } catch {
        authService.clearLocalSession();
        if (active) {
          setUser(null);
          setToken(null);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    void initAuth();
    return () => {
      active = false;
      clearScheduledRefresh();
    };
  }, [clearScheduledRefresh, scheduleSilentRefresh, showToast]);

  const login = async (credentials: LoginCredentials): Promise<User> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authService.login(credentials);
      setUser(response.user);
      setToken(response.access_token);
      scheduleSilentRefresh(response.expires_in);
      showToast(response.message || 'Đăng nhập thành công!', 'success', 4000);
      return response.user;
    } catch (err: unknown) {
      return handleAuthError(err, 'Đăng nhập thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (data: RegisterCredentials): Promise<MessageApiResponse> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authService.register(data);
      showToast(response.message, 'success', 4000);
      return response;
    } catch (err: unknown) {
      return handleAuthError(err, 'Đăng ký thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const verifyOtp = async (payload: VerifyOtpPayload) => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authService.verifyOtp(payload);
      setUser(response.user);
      setToken(response.access_token);
      scheduleSilentRefresh(response.expires_in);
      showToast(response.message || 'Xác thực OTP thành công!', 'success', 4000);
    } catch (err: unknown) {
      handleAuthError(err, 'Xác thực OTP thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const resendOtp = async (
    email: string,
    purpose: 'register' | 'reset_password',
  ): Promise<MessageApiResponse> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authService.resendOtp(email, purpose);
      showToast(response.message, 'info', 4000);
      return response;
    } catch (err: unknown) {
      return handleAuthError(err, 'Không thể gửi lại mã OTP');
    } finally {
      setIsLoading(false);
    }
  };

  const forgotPassword = async (email: string): Promise<MessageApiResponse> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authService.forgotPassword(email);
      showToast(response.message, 'info', 4000);
      return response;
    } catch (err: unknown) {
      return handleAuthError(err, 'Không thể gửi yêu cầu đặt lại mật khẩu');
    } finally {
      setIsLoading(false);
    }
  };

  const resetPassword = async (payload: ResetPasswordPayload): Promise<MessageApiResponse> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authService.resetPassword(payload);
      showToast(response.message, 'success', 4000);
      return response;
    } catch (err: unknown) {
      return handleAuthError(err, 'Đặt lại mật khẩu thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const updateProfile = async (payload: UpdateProfilePayload): Promise<User> => {
    setIsLoading(true);
    setError(null);
    try {
      const updated = await authService.updateProfile(payload, token);
      setUser(updated);
      showToast('Đã cập nhật hồ sơ cá nhân!', 'success', 4000);
      return updated;
    } catch (err: unknown) {
      return handleAuthError(err, 'Không thể cập nhật hồ sơ');
    } finally {
      setIsLoading(false);
    }
  };

  const changePassword = async (payload: ChangePasswordPayload): Promise<void> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authService.changePassword(payload, token);
      setUser(response.user);
      setToken(response.access_token);
      scheduleSilentRefresh(response.expires_in);
      showToast(response.message || 'Đổi mật khẩu thành công!', 'success', 4000);
    } catch (err: unknown) {
      handleAuthError(err, 'Không thể đổi mật khẩu');
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithGoogle = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const cfg = await authService.getGoogleConfig();
      if (!cfg.enabled || !cfg.auth_url) {
        const msg = 'Đăng nhập Google chưa được cấu hình trên máy chủ (thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong .env).';
        showToast(msg, 'warning', 4000);
        setError(msg);
        return;
      }
      window.location.href = `${API_BASE_URL}${cfg.auth_url}`;
    } catch (err: unknown) {
      handleAuthError(err, 'Đăng nhập Google thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    clearScheduledRefresh();
    try {
      const res = await authService.logout(token);
      showToast(res.message || 'Đã đăng xuất.', 'info', 4000);
    } catch {
      authService.clearLocalSession();
      showToast('Đã đăng xuất.', 'info', 4000);
    } finally {
      setUser(null);
      setToken(null);
      setError(null);
    }
  };

  const clearError = () => {
    setError(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!user && !!token,
        isLoading,
        error,
        login,
        register,
        verifyOtp,
        resendOtp,
        forgotPassword,
        resetPassword,
        updateProfile,
        changePassword,
        loginWithGoogle,
        logout,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
