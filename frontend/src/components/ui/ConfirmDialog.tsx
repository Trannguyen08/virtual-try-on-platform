import React, { useEffect, useId } from 'react';
import { X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="ds-dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="ds-dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="ds-dialog-header">
          <h2 id={titleId} className="ds-dialog-title">
            {title}
          </h2>
          <button
            type="button"
            className="ds-icon-btn"
            onClick={onCancel}
            disabled={busy}
            aria-label="Đóng hộp thoại"
          >
            <X className="vfit-svg-visible" size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <p id={descId} className="ds-dialog-body">
          {description}
        </p>
        <div className="ds-dialog-footer">
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`ds-btn ds-btn--sm ${tone === 'danger' ? 'ds-btn--danger' : 'ds-btn--primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Đang xử lý…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
