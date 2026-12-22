import React, { useCallback, useEffect, useState } from 'react';
import { HardDrive, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import { adminApi, AdminJobItem, AdminJobKind, AdminStorageSummary } from '../../api/adminApi';
import { useToast } from '../../context/ToastContext';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { AdminPagination } from './AdminPagination';

const KIND_TABS: { id: AdminJobKind; label: string }[] = [
  { id: 'image_tryon', label: 'Thử đồ từ ảnh (Image Try-On)' },
  { id: 'tryon', label: 'Fit / Try-On Jobs' },
  { id: 'body', label: 'Tạo Body 3D (MPFB / Analyze)' },
];

function jobStatusClass(status: string): string {
  if (status === 'completed' || status === 'ready') return 'ok';
  if (status === 'failed') return 'fail';
  if (status === 'running' || status === 'processing') return 'admin';
  return 'warn';
}

export const AdminJobs: React.FC<{ canWrite?: boolean }> = ({ canWrite = false }) => {
  const { showToast } = useToast();
  const [kind, setKind] = useState<AdminJobKind>('image_tryon');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AdminJobItem[]>([]);
  const [total, setTotal] = useState(0);
  const [storage, setStorage] = useState<AdminStorageSummary | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [cancelJobTarget, setCancelJobTarget] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [data, disk] = await Promise.all([
        adminApi.listJobs({
          kind,
          status: statusFilter || undefined,
          page,
          page_size: 10,
        }),
        adminApi.getStorageSummary().catch(() => null),
      ]);
      setItems(data.items);
      setTotal(data.total);
      if (disk) setStorage(disk);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải danh sách job 3D/AI');
    } finally {
      setLoading(false);
    }
  }, [kind, statusFilter, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRetry = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      await adminApi.retryImageTryOnJob(jobId);
      showToast(`Đã đưa job ${jobId} vào hàng đợi chạy lại.`, 'success', 3500);
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Không thể thử lại job.', 'error', 4000);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleCancel = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      await adminApi.cancelImageTryOnJob(jobId);
      setCancelJobTarget(null);
      showToast(`Đã hủy job ${jobId}.`, 'success', 3500);
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Không thể hủy job.', 'error', 4000);
    } finally {
      setBusyJobId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div className="adm-panel">
      <div className="adm-panel-head">
        <div>
          <h2 className="adm-panel-title">Giám sát Hàng đợi 3D & AI</h2>
          <p className="adm-panel-sub">
            Theo dõi trạng thái xử lý Body 3D, Image Try-On và Fit Job, thời gian chạy và thông báo lỗi.
          </p>
        </div>
        <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
      </div>

      {storage ? (
        <div className="adm-detail-grid" style={{ marginBottom: '0.9rem', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <HardDrive size={16} aria-hidden="true" />
            <span>
              <strong>Outputs ({storage.outputs.path}):</strong> {storage.outputs.total_mb} MB ({storage.outputs.file_count} file)
            </span>
          </div>
          <div>
            <strong>Assets ({storage.assets.path}):</strong> {storage.assets.total_mb} MB ({storage.assets.file_count} file)
          </div>
          <div>
            <strong>Tổng dung lượng dữ liệu:</strong> {storage.total_mb} MB
          </div>
        </div>
      ) : null}

      <div className="adm-toolbar">
        <div className="adm-subtabs">
          {KIND_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`adm-subtab${kind === t.id ? ' active' : ''}`}
              onClick={() => {
                setKind(t.id);
                setStatusFilter('');
                setPage(1);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <select
          className="adm-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả trạng thái</option>
          {kind === 'body' ? (
            <>
              <option value="processing">processing</option>
              <option value="ready">ready</option>
              <option value="failed">failed</option>
            </>
          ) : (
            <>
              <option value="pending">pending</option>
              <option value="running">running</option>
              <option value="completed">completed</option>
              <option value="failed">failed</option>
            </>
          )}
        </select>
      </div>

      {error ? <p className="ds-alert ds-alert--error">{error}</p> : null}

      {loading ? (
        <div className="adm-empty-box">Đang tải danh sách job…</div>
      ) : items.length === 0 ? (
        <div className="adm-empty-box">Chưa có bản ghi job nào trong danh mục này.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Job / Body ID</th>
                <th>Trạng thái</th>
                <th>Nguồn / Phương thức</th>
                <th>Thời gian chạy</th>
                <th>Lỗi (nếu có)</th>
                <th>Tạo lúc</th>
                {kind === 'image_tryon' ? <th>Thao tác</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((job) => (
                <tr key={job.id}>
                  <td>
                    <div><code>{job.id}</code></div>
                    {job.body_id !== job.id ? (
                      <div className="adm-user-email">Body: <code>{job.body_id}</code></div>
                    ) : null}
                  </td>
                  <td>
                    <span className={`adm-tag ${jobStatusClass(job.status)}`}>{job.status}</span>
                  </td>
                  <td>
                    <div>{job.method}</div>
                    <div className="adm-user-email">source: {job.source} · lần thử: {job.attempt_count}</div>
                  </td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: '0.82rem', color: '#475569' }}>
                    {job.duration_ms !== null ? `${job.duration_ms} ms` : '—'}
                  </td>
                  <td style={{ maxWidth: 260, fontSize: '0.78rem', color: '#b91c1c' }}>
                    {job.error ? <code>{JSON.stringify(job.error)}</code> : '—'}
                  </td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: '0.78rem', color: '#64748b' }}>
                    {new Date(job.created_at).toLocaleString('vi-VN')}
                  </td>
                  {kind === 'image_tryon' ? (
                    <td>
                      <div className="adm-actions">
                        {canWrite && job.status === 'failed' ? (
                          <button
                            type="button"
                            className="adm-icon-btn success"
                            disabled={busyJobId === job.id}
                            onClick={() => void handleRetry(job.id)}
                            title="Thử lại job lỗi"
                            aria-label={`Thử lại ${job.id}`}
                          >
                            <RotateCcw className="vfit-svg-visible" size={15} />
                          </button>
                        ) : null}
                        {canWrite && (job.status === 'pending' || job.status === 'running') ? (
                          <button
                            type="button"
                            className="adm-icon-btn danger"
                            disabled={busyJobId === job.id}
                            onClick={() => setCancelJobTarget(job.id)}
                            title="Hủy job đang treo"
                            aria-label={`Hủy ${job.id}`}
                          >
                            <XCircle className="vfit-svg-visible" size={15} />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AdminPagination page={page} pageSize={10} total={total} disabled={loading} onPageChange={setPage} testId="admin-jobs-pagination" />

      <ConfirmDialog
        open={Boolean(cancelJobTarget)}
        title="Hủy job 3D / AI?"
        description={cancelJobTarget ? `Đánh dấu hủy job ${cancelJobTarget}?` : ''}
        confirmLabel="Xác nhận hủy"
        tone="danger"
        busy={Boolean(busyJobId)}
        onCancel={() => setCancelJobTarget(null)}
        onConfirm={() => {
          if (cancelJobTarget) void handleCancel(cancelJobTarget);
        }}
      />
    </div>
  );
};
