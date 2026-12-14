import React, { useEffect, useId, useRef, useState } from 'react';
import { PaymentApiError, paymentsApi, Refund } from '../../api/paymentsApi';

type Intent = { status: string; note: string; key: string; sourceStatus?: string };
type EvidenceIntent = { key: string; transferAt: string };

export interface AdminRefundActionTarget extends Refund {
  payment_method?: string;
  evidence_recorded?: boolean;
  approved_by?: string | null;
}

const REFERENCE_PATTERN = /^[A-Za-z0-9_-]{12,128}$/;

function toIsoWithLocalTimezone(localDateTime: string): string | null {
  if (!localDateTime) return null;
  const parsed = new Date(localDateTime);
  if (Number.isNaN(parsed.getTime())) return null;
  const pad = (n: number) => String(Math.abs(Math.trunc(n))).padStart(2, '0');
  const offsetMin = -parsed.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const hh = pad(Math.floor(Math.abs(offsetMin) / 60));
  const mm = pad(Math.abs(offsetMin) % 60);
  const yyyy = parsed.getFullYear();
  const mon = pad(parsed.getMonth() + 1);
  const day = pad(parsed.getDate());
  const hr = pad(parsed.getHours());
  const min = pad(parsed.getMinutes());
  const sec = pad(parsed.getSeconds());
  return `${yyyy}-${mon}-${day}T${hr}:${min}:${sec}${sign}${hh}:${mm}`;
}

export function AdminRefundActions({
  refund,
  actorId,
  permissions,
  onUpdate,
}: {
  refund: AdminRefundActionTarget;
  actorId?: string;
  permissions: string[];
  onUpdate: () => Promise<void>;
}) {
  const noteInputId = useId();
  const refInputId = useId();
  const timeInputId = useId();

  const storageKey = `vfit-refund-transition:${actorId || ''}:${refund.id}`;
  const evidenceStorageKey = `vfit-refund-evidence:${actorId || ''}:${refund.id}`;

  const [pending, setPending] = useState<Intent | null>(() => {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(storageKey) || 'null') as Intent | null;
      if (parsed && parsed.sourceStatus && parsed.sourceStatus !== refund.status) {
        sessionStorage.removeItem(storageKey);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [conflictState, setConflictState] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  // Manual evidence (Phase 5B.1) — never persist raw reference in sessionStorage.
  const [evidencePending, setEvidencePending] = useState<EvidenceIntent | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(evidenceStorageKey) || 'null');
    } catch {
      return null;
    }
  });
  const [evidenceRef, setEvidenceRef] = useState('');
  const [evidenceTransferAt, setEvidenceTransferAt] = useState('');
  const [evidenceError, setEvidenceError] = useState('');
  const [evidenceConflict, setEvidenceConflict] = useState(false);
  const [evidenceSuccess, setEvidenceSuccess] = useState('');
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const evidenceLock = useRef(false);

  useEffect(() => {
    if (pending && pending.sourceStatus && pending.sourceStatus !== refund.status) {
      sessionStorage.removeItem(storageKey);
      setPending(null);
      setConflictState(false);
    }
  }, [pending, refund.status, storageKey]);

  const options: Array<[string, string]> =
    refund.status === 'pending_external' && permissions.includes('refund.approve')
      ? [
          ['approved', 'Duyệt'],
          ['rejected', 'Từ chối'],
        ]
      : refund.status === 'approved' && permissions.includes('refund.process')
        ? [['processing', 'Bắt đầu xử lý']]
        : refund.status === 'processing'
          ? [
              ...(permissions.includes('refund.reconcile')
                ? [['requires_reconciliation', 'Cần đối soát'] as [string, string]]
                : []),
              ...(permissions.includes('refund.process')
                ? [['failed', 'Ghi nhận thất bại'] as [string, string]]
                : []),
            ]
          : refund.status === 'failed' && permissions.includes('refund.reconcile')
            ? [['requires_reconciliation', 'Cần đối soát']]
            : [];

  const canRecordManualEvidence =
    refund.status === 'processing' &&
    permissions.includes('refund.reconcile') &&
    !refund.evidence_recorded &&
    (refund.payment_method === undefined || refund.payment_method === 'cod');

  const isSameAsApprover = Boolean(actorId && refund.approved_by && actorId === refund.approved_by);

  async function send(status: string) {
    if (lock.current || !actorId) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setConflictState(false);
    try {
      const intent: Intent = pending || {
        status,
        note: note.trim(),
        key: crypto.randomUUID(),
        sourceStatus: refund.status,
      };
      sessionStorage.setItem(storageKey, JSON.stringify(intent));
      setPending(intent);
      await paymentsApi.transitionRefund(refund.id, intent.status, intent.note, intent.key);
      sessionStorage.removeItem(storageKey);
      setPending(null);
      setNote('');
      await onUpdate();
    } catch (err) {
      if (err instanceof PaymentApiError && err.status === 403) {
        sessionStorage.removeItem(storageKey);
        setPending(null);
        setError(`Không đủ quyền thực hiện thao tác: ${err.message}`);
      } else if (err instanceof PaymentApiError && [409, 422].includes(err.status)) {
        setConflictState(true);
        setError(`${err.message} Vui lòng tải lại trạng thái trước khi xử lý tiếp.`);
      } else {
        setError(err instanceof Error ? err.message : 'Không thể xử lý yêu cầu.');
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function reconcileAndReload() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await onUpdate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải lại trạng thái.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function discardConflictedPending() {
    sessionStorage.removeItem(storageKey);
    setPending(null);
    setConflictState(false);
    setError('');
  }

  async function submitManualEvidence(e: React.FormEvent) {
    e.preventDefault();
    if (evidenceLock.current || !actorId) return;
    const trimmedRef = evidenceRef.trim();
    if (!REFERENCE_PATTERN.test(trimmedRef)) {
      setEvidenceError('Mã chứng từ phải dài 12–128 ký tự và chỉ gồm chữ cái, số, dấu gạch dưới (_) hoặc gạch ngang (-).');
      return;
    }
    const isoTransferAt = evidencePending?.transferAt || toIsoWithLocalTimezone(evidenceTransferAt);
    if (!isoTransferAt) {
      setEvidenceError('Vui lòng chọn thời điểm chuyển khoản hợp lệ.');
      return;
    }
    if (new Date(isoTransferAt).getTime() > Date.now()) {
      setEvidenceError('Thời điểm chuyển khoản không được nằm trong tương lai.');
      return;
    }

    evidenceLock.current = true;
    setEvidenceBusy(true);
    setEvidenceError('');
    setEvidenceConflict(false);
    setEvidenceSuccess('');
    try {
      const intent: EvidenceIntent = evidencePending || {
        key: crypto.randomUUID(),
        transferAt: isoTransferAt,
      };
      // Store only operation key & transfer time — NEVER raw reference.
      sessionStorage.setItem(evidenceStorageKey, JSON.stringify(intent));
      setEvidencePending(intent);
      await paymentsApi.recordManualEvidence(refund.id, trimmedRef, intent.transferAt, intent.key);
      sessionStorage.removeItem(evidenceStorageKey);
      setEvidencePending(null);
      setEvidenceRef('');
      setEvidenceTransferAt('');
      setEvidenceSuccess('Đã ghi nhận chứng từ thủ công (chưa xác minh độc lập). Trạng thái chuyển sang Cần đối soát.');
      await onUpdate();
    } catch (err) {
      if (err instanceof PaymentApiError && err.status === 403) {
        sessionStorage.removeItem(evidenceStorageKey);
        setEvidencePending(null);
        setEvidenceError(`Bị từ chối quyền ghi nhận chứng từ: ${err.message}`);
      } else if (err instanceof PaymentApiError && [409, 422].includes(err.status)) {
        setEvidenceConflict(true);
        setEvidenceError(`${err.message} Vui lòng tải lại trạng thái để đối chiếu.`);
      } else {
        setEvidenceError(err instanceof Error ? err.message : 'Không thể ghi nhận chứng từ.');
      }
    } finally {
      evidenceLock.current = false;
      setEvidenceBusy(false);
    }
  }

  function discardConflictedEvidence() {
    sessionStorage.removeItem(evidenceStorageKey);
    setEvidencePending(null);
    setEvidenceConflict(false);
    setEvidenceError('');
  }

  if (!options.length && !pending && !canRecordManualEvidence && !evidencePending) {
    return null;
  }

  return (
    <div style={{ marginTop: '0.625rem', display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
      {(options.length > 0 || pending) && (
        <div
          style={{
            padding: '0.75rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-bg)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          {error && (
            <p role="alert" className="ds-alert ds-alert--error" style={{ margin: 0, fontSize: '0.8125rem' }}>
              {error}
            </p>
          )}

          {pending ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                Yêu cầu chưa rõ kết quả; thử lại giữ nguyên thông tin.
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  disabled={busy || !actorId}
                  onClick={() => void send(pending.status)}
                >
                  Thử lại thao tác
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  disabled={busy}
                  onClick={() => void reconcileAndReload()}
                >
                  Tải lại &amp; đối chiếu trạng thái
                </button>
                {conflictState && (
                  <button
                    type="button"
                    className="ds-btn ds-btn--ghost ds-btn--sm"
                    disabled={busy}
                    onClick={discardConflictedPending}
                  >
                    Hủy nháp thao tác này
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div className="ds-field" style={{ flex: '1 1 200px' }}>
                <label htmlFor={noteInputId} className="ds-label">
                  Ghi chú xử lý
                </label>
                <input
                  id={noteInputId}
                  className="ds-input"
                  value={note}
                  maxLength={255}
                  placeholder="Nhập ghi chú đối soát / lý do chuyển trạng thái…"
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {options.map(([status, label]) => (
                  <button
                    type="button"
                    key={status}
                    className={
                      status === 'rejected' || status === 'failed'
                        ? 'ds-btn ds-btn--secondary ds-btn--sm'
                        : 'ds-btn ds-btn--primary ds-btn--sm'
                    }
                    disabled={busy || !note.trim() || !actorId}
                    onClick={() => void send(status)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {(canRecordManualEvidence || evidencePending) && (
        <form
          onSubmit={(e) => void submitManualEvidence(e)}
          style={{
            padding: '0.75rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            backgroundColor: '#fffbeb',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
            <strong style={{ fontSize: '0.8125rem' }}>Ghi nhận chứng từ chuyển khoản thủ công (COD)</strong>
            <span className="ds-badge ds-badge--warning">Chưa xác minh độc lập</span>
          </div>

          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
            Hệ thống chỉ lưu hash SHA-256 của mã tham chiếu và chuyển yêu cầu sang trạng thái Cần đối soát — không xác nhận đã hoàn tất thanh toán ngân hàng.
          </p>

          {isSameAsApprover && (
            <p className="ds-alert ds-alert--warning" style={{ margin: 0, fontSize: '0.75rem' }}>
              Tài khoản hiện tại chính là người đã duyệt yêu cầu này. Backend yêu cầu một quản trị viên độc lập khác ghi nhận chứng từ (403).
            </p>
          )}

          {evidenceError && (
            <p role="alert" className="ds-alert ds-alert--error" style={{ margin: 0, fontSize: '0.8125rem' }}>
              {evidenceError}
            </p>
          )}

          {evidenceSuccess && (
            <p role="status" className="ds-alert ds-alert--success" style={{ margin: 0, fontSize: '0.8125rem' }}>
              {evidenceSuccess}
            </p>
          )}

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="ds-field" style={{ flex: '1 1 200px' }}>
              <label htmlFor={refInputId} className="ds-label">
                Mã chứng từ chuyển khoản
              </label>
              <input
                id={refInputId}
                className="ds-input"
                value={evidenceRef}
                maxLength={128}
                placeholder="VD: FT20261214_REF001 (12–128 ký tự)"
                onChange={(e) => setEvidenceRef(e.target.value)}
              />
            </div>

            <div className="ds-field" style={{ minWidth: '190px' }}>
              <label htmlFor={timeInputId} className="ds-label">
                Thời điểm chuyển khoản
              </label>
              <input
                id={timeInputId}
                type="datetime-local"
                className="ds-input"
                value={evidenceTransferAt}
                disabled={Boolean(evidencePending)}
                onChange={(e) => setEvidenceTransferAt(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="ds-btn ds-btn--primary ds-btn--sm"
              disabled={evidenceBusy || !actorId || !evidenceRef.trim() || (!evidenceTransferAt && !evidencePending)}
            >
              {evidencePending ? 'Thử lại ghi nhận chứng từ' : 'Ghi nhận chứng từ (chưa xác minh)'}
            </button>

            {evidencePending && (
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                disabled={evidenceBusy}
                onClick={() => void reconcileAndReload()}
              >
                Tải lại trạng thái
              </button>
            )}

            {evidenceConflict && evidencePending && (
              <button
                type="button"
                className="ds-btn ds-btn--ghost ds-btn--sm"
                disabled={evidenceBusy}
                onClick={discardConflictedEvidence}
              >
                Hủy nháp chứng từ
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
