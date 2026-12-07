import React, { useMemo, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { SocialLoginButtons } from '../../components/auth/SocialLoginButtons';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';

interface RegisterPageProps {
  onNavigateToLogin?: () => void;
  onRegisterPendingOtp?: (email: string) => void;
}

export const RegisterPage: React.FC<RegisterPageProps> = ({
  onNavigateToLogin,
  onRegisterPendingOtp,
}) => {
  const { register, loginWithGoogle, isLoading, clearError } = useAuth();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const passwordRules = useMemo(
    () => [
      { label: 'Ít nhất 8 ký tự', ok: password.length >= 8 },
      { label: 'Có chữ hoa (A-Z) & chữ thường (a-z)', ok: /[A-Z]/.test(password) && /[a-z]/.test(password) },
      { label: 'Có chữ số (0-9)', ok: /\d/.test(password) },
      { label: 'Có ký tự đặc biệt (!@#$...)', ok: /[^A-Za-z0-9\s]/.test(password) },
    ],
    [password],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isLoading) return;

    const cleanName = fullName.trim();
    const cleanEmail = email.trim();

    if (!cleanName || !cleanEmail || !password || !confirmPassword) {
      showToast('Vui lòng điền đầy đủ tất cả các trường.', 'error', 4000);
      return;
    }

    if (password !== confirmPassword) {
      showToast('Mật khẩu xác nhận không khớp.', 'error', 4000);
      return;
    }

    if (!agreeTerms) {
      showToast('Vui lòng đồng ý với Điều khoản dịch vụ.', 'warning', 4000);
      return;
    }

    clearError();
    setIsSubmitting(true);
    try {
      await register({
        fullName: cleanName,
        email: cleanEmail,
        password,
        confirmPassword,
        agreeTerms,
      });
      if (onRegisterPendingOtp) {
        onRegisterPendingOtp(cleanEmail);
      }
    } catch {
      // Server alert already pushed to bottom-right 3s toast by AuthContext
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

  return (
    <AuthLayout wide>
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
              <path d="M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
              <circle cx="8.5" cy="7" r="4" />
              <line x1="20" y1="8" x2="20" y2="14" />
              <line x1="23" y1="11" x2="17" y2="11" />
            </svg>
          </div>
        </div>

        <h1 className="vfit-auth-title">TẠO TÀI KHOẢN</h1>
        <p className="vfit-auth-subtitle">
          Khám phá trải nghiệm thử đồ 3D cùng{' '}
          <span className="vfit-brand-highlight">AI TRY-ON</span>
        </p>
      </div>

      <form className="vfit-auth-form vfit-auth-form-compact" onSubmit={handleSubmit} autoComplete="off" noValidate>
        <div className="vfit-input-row-name-email">
          <div className="vfit-input-group">
            <label className="vfit-input-label" htmlFor="register-name">
              Họ và tên
            </label>
            <div className="vfit-input-wrapper">
              <input
                id="register-name"
                name="vfit_field_reg_display"
                type="text"
                className="vfit-input-field"
                placeholder="Nguyễn Văn A"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                autoComplete="one-time-code"
                spellCheck={false}
              />
            </div>
          </div>

          <div className="vfit-input-group">
            <label className="vfit-input-label" htmlFor="register-email">
              Email
            </label>
            <div className="vfit-input-wrapper">
              <input
                id="register-email"
                name="vfit_field_reg_account"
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
        </div>

        <div className="vfit-input-row-2">
          <div className="vfit-input-group">
            <label className="vfit-input-label" htmlFor="register-password">
              Mật khẩu
            </label>
            <div className="vfit-input-wrapper">
              <input
                id="register-password"
                name="vfit_secret_reg_key"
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
            <label className="vfit-input-label" htmlFor="register-confirm-password">
              Xác nhận mật khẩu
            </label>
            <div className="vfit-input-wrapper">
              <input
                id="register-confirm-password"
                name="vfit_secret_reg_confirm"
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
        </div>

        {password.length > 0 && (
          <ul className="vfit-password-rules vfit-password-rules-2col">
            {passwordRules.map((rule) => (
              <li key={rule.label} className={rule.ok ? 'ok' : 'pending'}>
                <span>{rule.ok ? '✓' : '•'}</span>
                <span>{rule.label}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="vfit-form-row-between" style={{ justifyContent: 'flex-start' }}>
          <label className="vfit-checkbox-label">
            <input
              type="checkbox"
              className="vfit-checkbox-input"
              checked={agreeTerms}
              onChange={(e) => setAgreeTerms(e.target.checked)}
              required
            />
            <span style={{ fontSize: '0.85rem' }}>
              Tôi đồng ý với{' '}
              <a href="#terms" className="vfit-link">
                Điều khoản dịch vụ
              </a>{' '}
              &{' '}
              <a href="#privacy" className="vfit-link">
                Chính sách bảo mật
              </a>
            </span>
          </label>
        </div>

        <div>
          <button
            type="submit"
            className="vfit-btn-primary"
            disabled={isLoading || isSubmitting}
            data-testid="register-submit-btn"
          >
            {isLoading || isSubmitting ? (
              <div className="vfit-spinner" />
            ) : (
              <>
                <span>ĐĂNG KÝ</span>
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
        label="Đăng ký nhanh với Google"
      />

      <div className="vfit-switch-prompt">
        <span>Đã có tài khoản? </span>
        <button
          type="button"
          className="vfit-link"
          onClick={onNavigateToLogin}
          data-testid="goto-login-btn"
        >
          Đăng nhập ngay
        </button>
      </div>
    </AuthLayout>
  );
};
