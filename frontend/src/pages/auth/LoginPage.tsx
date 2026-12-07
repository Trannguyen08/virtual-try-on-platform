import React, { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { AuthApiError, User } from '../../api/authTypes';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { SocialLoginButtons } from '../../components/auth/SocialLoginButtons';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';

interface LoginPageProps {
  onNavigateToRegister?: () => void;
  onNavigateToForgotPassword?: () => void;
  onNavigateToVerifyOtp?: (email: string) => void;
  onLoginSuccess?: (user: User) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onNavigateToRegister,
  onNavigateToForgotPassword,
  onNavigateToVerifyOtp,
  onLoginSuccess,
}) => {
  const { login, loginWithGoogle, isLoading, clearError } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isLoading || cooldownSeconds > 0) return;

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      showToast('Vui lòng nhập đầy đủ email và mật khẩu.', 'error', 4000);
      return;
    }

    clearError();
    setIsSubmitting(true);
    try {
      const loggedInUser = await login({ email: cleanEmail, password, rememberMe: true });
      if (onLoginSuccess) {
        onLoginSuccess(loggedInUser);
      }
    } catch (err: unknown) {
      if (err instanceof AuthApiError) {
        if ((err.status === 423 || err.status === 429) && err.retryAfterSeconds) {
          setCooldownSeconds(Math.min(err.retryAfterSeconds, 3600));
        } else if (err.code === 'EMAIL_NOT_VERIFIED' && onNavigateToVerifyOtp) {
          onNavigateToVerifyOtp(cleanEmail);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (isSubmitting || isLoading) return;
    clearError();
    setIsSubmitting(true);
    try {
      await loginWithGoogle();
    } finally {
      setIsSubmitting(false);
    }
  };

  const busy = isLoading || isSubmitting || cooldownSeconds > 0;

  return (
    <AuthLayout>
      <div className="vfit-auth-header">
        <div className="vfit-security-badge-outer">
          <div className="vfit-security-badge-inner">
            <svg
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
          </div>
        </div>

        <h1 className="vfit-auth-title">ĐĂNG NHẬP</h1>
        <p className="vfit-auth-subtitle">
          Chào mừng bạn quay trở lại với{' '}
          <span className="vfit-brand-highlight">AI TRY-ON</span>
        </p>
      </div>

      {cooldownSeconds > 0 && (
        <div className="vfit-cooldown-pill" data-testid="login-cooldown-badge">
          Tạm khóa thao tác: vui lòng chờ {cooldownSeconds}s
        </div>
      )}

      <form className="vfit-auth-form" onSubmit={handleSubmit} autoComplete="off" noValidate>
        <div className="vfit-input-group">
          <label className="vfit-input-label" htmlFor="login-email">
            Email
          </label>
          <div className="vfit-input-wrapper">
            <input
              id="login-email"
              name="vfit_field_login_account"
              type="text"
              className="vfit-input-field"
              placeholder="example@gmail.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="one-time-code"
              spellCheck={false}
              autoCapitalize="none"
            />
            <div className="vfit-input-icon">
              <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                />
              </svg>
            </div>
          </div>
        </div>

        <div className="vfit-input-group">
          <label className="vfit-input-label" htmlFor="login-password">
            Mật khẩu
          </label>
          <div className="vfit-input-wrapper">
            <input
              id="login-password"
              name="vfit_secret_login_key"
              type="text"
              className={`vfit-input-field${!showPassword ? ' vfit-password-masked' : ''}`}
              placeholder="•••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="one-time-code"
              spellCheck={false}
              autoCapitalize="none"
            />
            <button
              id="toggle-password"
              type="button"
              className="vfit-password-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            >
              {showPassword ? (
                <EyeOff className="vfit-svg-visible" size={18} strokeWidth={2} />
              ) : (
                <Eye className="vfit-svg-visible" size={18} strokeWidth={2} />
              )}
            </button>
          </div>
          <div className="vfit-forgot-inline-row">
            <button
              type="button"
              className="vfit-link"
              onClick={onNavigateToForgotPassword}
              data-testid="goto-forgot-password-btn"
            >
              Quên mật khẩu?
            </button>
          </div>
        </div>

        <div>
          <button
            type="submit"
            className="vfit-btn-primary"
            disabled={busy}
            data-testid="login-submit-btn"
          >
            {isLoading || isSubmitting ? (
              <div className="vfit-spinner" />
            ) : cooldownSeconds > 0 ? (
              <span>VUI LÒNG CHỜ ({cooldownSeconds}s)</span>
            ) : (
              <>
                <span>ĐĂNG NHẬP</span>
                <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    d="M14 5l7 7m0 0l-7 7m7-7H3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                  />
                </svg>
              </>
            )}
          </button>
        </div>
      </form>

      <div className="vfit-divider-row">
        <div className="vfit-divider-line" />
        <span className="vfit-divider-text">HOẶC</span>
        <div className="vfit-divider-line" />
      </div>

      <SocialLoginButtons
        onGoogleLogin={handleGoogleLogin}
        isLoading={isLoading || isSubmitting}
        label="Đăng nhập với Google"
      />

      <div className="vfit-switch-prompt">
        <span>Chưa có tài khoản? </span>
        <button
          type="button"
          className="vfit-link"
          onClick={onNavigateToRegister}
          data-testid="goto-register-btn"
        >
          Đăng ký ngay
        </button>
      </div>
    </AuthLayout>
  );
};
