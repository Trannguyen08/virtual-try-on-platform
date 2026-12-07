import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { API_BASE_URL } from '../api/config';
import { authService } from '../api/authService';
import {
  AuthApiError,
  AuthState,
  LoginCredentials,
  MessageApiResponse,
  RegisterCredentials,
  ResetPasswordPayload,
  User,
  VerifyOtpPayload,
} from '../api/authTypes';
import { useToast } from './ToastContext';

interface AuthContextType extends AuthState {
  login: (credentials: LoginCredentials) => Promise<void>;
  register: (data: RegisterCredentials) => Promise<MessageApiResponse>;
  verifyOtp: (payload: VerifyOtpPayload) => Promise<void>;
  resendOtp: (email: string, purpose: 'register' | 'reset_password') => Promise<MessageApiResponse>;
  forgotPassword: (email: string) => Promise<MessageApiResponse>;
  resetPassword: (payload: ResetPasswordPayload) => Promise<MessageApiResponse>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { showToast } = useToast();
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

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

  // Restore session from sessionStorage or refresh HttpOnly cookie (including Google OAuth callback)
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
      if (stored.token) {
        try {
          const freshUser = await authService.fetchMe(stored.token);
          if (active) {
            setUser(freshUser);
            setToken(stored.token);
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
    };
  }, [showToast]);

  const login = async (credentials: LoginCredentials) => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authService.login(credentials);
      setUser(response.user);
      setToken(response.access_token);
      showToast(response.message || 'Đăng nhập thành công!', 'success', 4000);
    } catch (err: unknown) {
      handleAuthError(err, 'Đăng nhập thất bại');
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
