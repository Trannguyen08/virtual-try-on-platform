import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReload = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    this.props.onReset?.();
  };

  private handleHardReset = () => {
    try {
      window.sessionStorage.clear();
    } catch {}
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '60vh',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            padding: '2.5rem',
            textAlign: 'center',
            background: 'radial-gradient(ellipse at center, #0f172a 0%, #070b14 100%)',
            color: '#f1f5f9',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: '560px',
              padding: '2rem',
              borderRadius: '20px',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              background: 'rgba(15, 23, 42, 0.95)',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.7), 0 0 30px rgba(239, 68, 68, 0.15)',
            }}
          >
            <div style={{ fontSize: '3rem', marginBottom: '0.8rem' }}>⚠️</div>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#f87171', marginBottom: '0.6rem' }}>
              {this.props.fallbackTitle || 'Đã Xảy Ra Lỗi Khởi Tạo Giao Diện'}
            </h2>
            <p style={{ fontSize: '0.88rem', color: '#94a3b8', lineHeight: 1.6, marginBottom: '1.2rem' }}>
              Hệ thống đã tự động bảo vệ giao diện tránh bị trắng màn hình. Bạn có thể nhấn thử lại hoặc xóa cache phiên làm việc.
            </p>

            {this.state.error && (
              <div
                style={{
                  background: 'rgba(0, 0, 0, 0.45)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  borderRadius: '10px',
                  padding: '0.8rem',
                  fontSize: '0.78rem',
                  fontFamily: 'monospace',
                  color: '#fca5a5',
                  textAlign: 'left',
                  maxHeight: '140px',
                  overflowY: 'auto',
                  marginBottom: '1.4rem',
                  wordBreak: 'break-word',
                }}
              >
                {this.state.error.toString()}
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
              <button
                type="button"
                onClick={this.handleReload}
                style={{
                  padding: '0.65rem 1.4rem',
                  borderRadius: '9999px',
                  border: '1px solid #00f0ff',
                  background: 'linear-gradient(135deg, rgba(0,240,255,0.2) 0%, rgba(56,189,248,0.3) 100%)',
                  color: '#00f0ff',
                  fontSize: '0.86rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                ↺ Thử lại ngay
              </button>
              <button
                type="button"
                onClick={this.handleHardReset}
                style={{
                  padding: '0.65rem 1.4rem',
                  borderRadius: '9999px',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  background: 'rgba(255, 255, 255, 0.08)',
                  color: '#e2e8f0',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                🧹 Xóa Cache & Tải lại
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

