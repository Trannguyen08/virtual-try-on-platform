import React, { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { AuthApiError } from '../../api/authTypes';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { OtpCodeInput } from '../../components/auth/OtpCodeInput';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';

interface ForgotPasswordPageProps {
  onNavigateToLogin?: () => void;
}

export const ForgotPasswordPage: React.FC<ForgotPasswordPageProps> = ({
  onNavigateToLogin,
}) => {
  const { forgotPassword, resetPassword, resendOtp, isLoading, clearError } = useAuth();
  const { showToast } = useToast();

  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isLoading) return;

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      showToast('Vui lòng nhập email đã đăng ký.', 'error', 4000);
      return;
    }

    clearError();
    setIsSubmitting(true);
    try {
      await forgotPassword(cleanEmail);
      setStep('reset');
      setResendCooldown(60);
    } catch (err: unknown) {
      if (err instanceof AuthApiError && err.retryAfterSeconds) {
        setResendCooldown(err.retryAfterSeconds);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isLoading) return;

    if (otpCode.length !== 6) {
      showToast('Vui lòng nhập đầy đủ 6 chữ số OTP.', 'error', 4000);
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('Mật khẩu mới xác nhận không khớp.', 'error', 4000);
      return;
    }

    clearError();
    setIsSubmitting(true);
    try {
      await resetPassword({
        email: email.trim(),
        otpCode,
        newPassword,
        confirmPassword,
      });
      if (onNavigateToLogin) {
        onNavigateToLogin();
      }
    } catch {
      // Toast already emitted by AuthContext
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || isSubmitting || isLoading) return;
    setIsSubmitting(true);
    try {
      await resendOtp(email.trim(), 'reset_password');
      setResendCooldown(60);
    } catch (err: unknown) {
      if (err instanceof AuthApiError && err.retryAfterSeconds) {
        setResendCooldown(err.retryAfterSeconds);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="vfit-auth-header">
        <div className="vfit-security-badge-outer">
          <div className="vfit-security-badge-inner">
            <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 019.9-1" />
            </svg>
          </div>
        </div>

        <h1 className="vfit-auth-title">QUÊN MẬT KHẨU</h1>
        <p className="vfit-auth-subtitle">
          {step === 'request'
            ? 'Nhập email để nhận mã OTP khôi phục tài khoản'
            : `Nhập mã OTP đã gửi tới ${email} và đặt mật khẩu mới`}
        </p>

        <div className="vfit-step-pills" aria-label="Tiến trình khôi phục">
          <span className={`vfit-step-pill ${step === 'request' ? 'active' : 'done'}`}>
            1. Gửi email OTP
          </span>
          <span className={`vfit-step-pill ${step === 'reset' ? 'active' : ''}`}>
            2. Đặt lại mật khẩu
          </span>
        </div>
      </div>

      {step === 'request' ? (
        <form className="vfit-auth-form" onSubmit={handleRequestOtp} autoComplete="off" noValidate>
          <div className="vfit-input-group">
            <label className="vfit-input-label" htmlFor="forgot-email">
              Email tài khoản
            </label>
            <div className="vfit-input-wrapper">
              <input
                id="forgot-email"
                name="vfit_field_forgot_account"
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

          <button
            type="submit"
            className="vfit-btn-primary"
            disabled={isLoading || isSubmitting}
            data-testid="forgot-submit-btn"
          >
            {isLoading || isSubmitting ? <div className="vfit-spinner" /> : <span>GỬI MÃ OTP KHÔI PHỤC</span>}
          </button>
        </form>
      ) : (
        <form className="vfit-auth-form" onSubmit={handleResetPassword} autoComplete="off" noValidate>
          <div className="vfit-input-group">
            <label className="vfit-input-label">Mã OTP (6 chữ số)</label>
            <OtpCodeInput
              value={otpCode}
              onChange={setOtpCode}
              disabled={isLoading || isSubmitting}
            />
          </div>

          <div className="vfit-input-group">
            <label className="vfit-input-label" htmlFor="reset-new-password">
              Mật khẩu mới
            </label>
            <div className="vfit-input-wrapper">
              <input
                id="reset-new-password"
                name="vfit_secret_reset_key"
                type="text"
                className={`vfit-input-field${!showPassword ? ' vfit-password-masked' : ''}`}
                placeholder="Tối thiểu 8 ký tự, hoa/thường/số/đặc biệt"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                autoComplete="one-time-code"
                spellCheck={false}
                autoCapitalize="none"
              />
              <button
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
          </div>

          <div className="vfit-input-group">
            <label className="vfit-input-label" htmlFor="reset-confirm-password">
              Xác nhận mật khẩu mới
            </label>
            <div className="vfit-input-wrapper">
              <input
                id="reset-confirm-password"
                name="vfit_secret_reset_confirm"
                type="text"
                className={`vfit-input-field${!showConfirmPassword ? ' vfit-password-masked' : ''}`}
                placeholder="•••••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                autoComplete="one-time-code"
                spellCheck={false}
                autoCapitalize="none"
              />
              <button
                type="button"
                className="vfit-password-toggle"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
              >
                {showConfirmPassword ? (
                  <EyeOff className="vfit-svg-visible" size={18} strokeWidth={2} />
                ) : (
                  <Eye className="vfit-svg-visible" size={18} strokeWidth={2} />
                )}
              </button>
            </div>
          </div>

          <div className="vfit-form-row-between">
            <button
              type="button"
              className="vfit-link"
              onClick={() => setStep('request')}
            >
              Đổi email khác
            </button>
            <button
              type="button"
              className="vfit-link"
              onClick={handleResend}
              disabled={resendCooldown > 0 || isLoading || isSubmitting}
            >
              {resendCooldown > 0 ? `Gửi lại OTP (${resendCooldown}s)` : 'Gửi lại OTP'}
            </button>
          </div>

          <button
            type="submit"
            className="vfit-btn-primary"
            disabled={isLoading || isSubmitting || otpCode.length !== 6}
            data-testid="reset-password-submit-btn"
          >
            {isLoading || isSubmitting ? <div className="vfit-spinner" /> : <span>CẬP NHẬT MẬT KHẨU</span>}
          </button>
        </form>
      )}

      <div className="vfit-switch-prompt">
        <button
          type="button"
          className="vfit-link"
          onClick={onNavigateToLogin}
          data-testid="back-to-login-btn"
        >
          ← Quay lại đăng nhập
        </button>
      </div>
    </AuthLayout>
  );
};
