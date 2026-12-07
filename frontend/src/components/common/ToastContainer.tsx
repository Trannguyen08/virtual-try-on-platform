import React from 'react';
import { ToastType, useToast } from '../../context/ToastContext';

const TYPE_LABELS: Record<ToastType, string> = {
  success: 'Thành công',
  error: 'Cảnh báo',
  warning: 'Lưu ý',
  info: 'Thông báo',
};

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      className="vfit-toast-viewport"
      aria-live="polite"
      aria-atomic="true"
      data-testid="vfit-toast-viewport"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="alert"
          className={`vfit-toast-card vfit-toast-${toast.type}`}
          data-testid="vfit-toast-item"
          data-toast-type={toast.type}
        >
          <div className="vfit-toast-icon" aria-hidden="true">
            {toast.type === 'success' && (
              <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" strokeLinecap="round" strokeLinejoin="round" />
                <polyline points="22 4 12 14.01 9 11.01" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            {toast.type === 'error' && (
              <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" strokeLinecap="round" />
                <line x1="12" y1="16" x2="12.01" y2="16" strokeLinecap="round" />
              </svg>
            )}
            {toast.type === 'warning' && (
              <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" strokeLinecap="round" />
                <line x1="12" y1="17" x2="12.01" y2="17" strokeLinecap="round" />
              </svg>
            )}
            {toast.type === 'info' && (
              <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" strokeLinecap="round" />
                <line x1="12" y1="8" x2="12.01" y2="8" strokeLinecap="round" />
              </svg>
            )}
          </div>

          <div className="vfit-toast-body">
            <div className="vfit-toast-title">{TYPE_LABELS[toast.type]}</div>
            <div className="vfit-toast-message">{toast.message}</div>
          </div>

          <button
            type="button"
            className="vfit-toast-close"
            onClick={() => dismissToast(toast.id)}
            aria-label="Đóng thông báo"
          >
            ✕
          </button>

          <div
            className="vfit-toast-progress"
            style={{ animationDuration: `${toast.duration}ms` }}
          />
        </div>
      ))}
    </div>
  );
};
