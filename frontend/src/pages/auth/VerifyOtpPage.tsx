import React, { useEffect, useState } from 'react';
import { AuthApiError } from '../../api/authTypes';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { OtpCodeInput } from '../../components/auth/OtpCodeInput';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';

interface VerifyOtpPageProps {
  initialEmail?: string;
  onNavigateToLogin?: () => void;
  onVerifySuccess?: () => void;
}

export const VerifyOtpPage: React.FC<VerifyOtpPageProps> = ({
  initialEmail = '',
  onNavigateToLogin,
  onVerifySuccess,
}) => {
  const { verifyOtp, resendOtp, isLoading, clearError } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState(initialEmail);
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(initialEmail ? 60 : 0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialEmail) setEmail(initialEmail);
  }, [initialEmail]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isLoading) return;

    const cleanEmail = email.trim();
    if (!cleanEmail || otpCode.length !== 6) {
      showToast('Vui lòng nhập email và đủ 6 chữ số OTP.', 'error', 4000);
      return;
    }

    clearError();
    setIsSubmitting(true);
    try {
      await verifyOtp({ email: cleanEmail, otpCode, purpose: 'register' });
      if (onVerifySuccess) {
        onVerifySuccess();
      }
    } catch {
      // Server alert already shown via bottom-right 3s toast
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || isSubmitting || isLoading) return;
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      showToast('Vui lòng nhập email để gửi lại mã OTP.', 'warning', 4000);
      return;
    }

    setIsSubmitting(true);
    try {
      await resendOtp(cleanEmail, 'register');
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
              <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
              <polyline points="22,6 12,13 2,6" />
            </svg>
          </div>
        </div>

        <h1 className="vfit-auth-title">XÁC THỰC OTP EMAIL</h1>
        <p className="vfit-auth-subtitle">
          Nhập mã xác thực 6 chữ số đã được gửi tới hộp thư của bạn
        </p>
      </div>

      <form className="vfit-auth-form" onSubmit={handleSubmit} autoComplete="off" noValidate>
        <div className="vfit-input-group">
          <label className="vfit-input-label" htmlFor="verify-otp-email">
            Email tài khoản
          </label>
          <div className="vfit-input-wrapper">
            <input
              id="verify-otp-email"
              name="vfit_field_otp_account"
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
          </div>
        </div>

        <div className="vfit-input-group">
          <label className="vfit-input-label">Mã xác thực OTP (hiệu lực 5 phút)</label>
          <OtpCodeInput
            value={otpCode}
            onChange={setOtpCode}
            disabled={isLoading || isSubmitting}
          />
        </div>

        <div className="vfit-form-row-between">
          <span style={{ fontSize: '0.84rem', color: 'var(--vfit-secondary)' }}>
            Chưa nhận được mã?
          </span>
          <button
            type="button"
            className="vfit-link"
            onClick={handleResend}
            disabled={resendCooldown > 0 || isLoading || isSubmitting}
            data-testid="resend-otp-btn"
          >
            {resendCooldown > 0 ? `Gửi lại sau ${resendCooldown}s` : 'Gửi lại mã OTP'}
          </button>
        </div>

        <div>
          <button
            type="submit"
            className="vfit-btn-primary"
            disabled={isLoading || isSubmitting || otpCode.length !== 6}
            data-testid="verify-otp-submit-btn"
          >
            {isLoading || isSubmitting ? (
              <div className="vfit-spinner" />
            ) : (
              <span>XÁC NHẬN & KÍCH HOẠT</span>
            )}
          </button>
        </div>
      </form>

      <div className="vfit-switch-prompt">
        <button
          type="button"
          className="vfit-link"
          onClick={onNavigateToLogin}
        >
          ← Quay lại đăng nhập
        </button>
      </div>
    </AuthLayout>
  );
};
