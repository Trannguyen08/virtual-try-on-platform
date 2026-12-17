import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Search, Star, Trash2 } from 'lucide-react';
import { AdminReviewItem, reviewsApi } from '../../api/reviewsApi';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useToast } from '../../context/ToastContext';

interface AdminReviewsProps {
  /** Lock to one product (used inside product management). */
  productId?: string;
  /** Lock to one user (used inside user management). */
  userId?: string;
  canWrite?: boolean;
  compact?: boolean;
}

const Stars: React.FC<{ value: number; size?: number }> = ({ value, size = 13 }) => (
  <span style={{ display: 'inline-flex', gap: '0.1rem' }} aria-label={`${value} sao`}>
    {[1, 2, 3, 4, 5].map((s) => (
      <Star
        key={s}
        size={size}
        className="vfit-svg-visible"
        fill={s <= value ? '#f59e0b' : 'none'}
        color={s <= value ? '#f59e0b' : '#cbd5e1'}
      />
    ))}
  </span>
);

export const AdminReviews: React.FC<AdminReviewsProps> = ({ productId, userId, canWrite = true, compact = false }) => {
  const { showToast } = useToast();
  const [items, setItems] = useState<AdminReviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [rating, setRating] = useState<number | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminReviewItem | null>(null);
  const pageSize = compact ? 5 : 10;

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await reviewsApi.adminList({
        page,
        page_size: pageSize,
        rating,
        search: debounced || undefined,
        product_id: productId,
        user_id: userId,
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải danh sách đánh giá.', 'error');
    } finally {
      setLoading(false);
    }
  }, [debounced, page, pageSize, productId, rating, showToast, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleHidden = async (rev: AdminReviewItem) => {
    setBusyId(rev.id);
    try {
      await reviewsApi.adminSetHidden(rev.id, !rev.is_hidden);
      showToast(rev.is_hidden ? 'Đã hiển thị lại đánh giá.' : 'Đã ẩn đánh giá khỏi trang sản phẩm.', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật đánh giá.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (rev: AdminReviewItem) => {
    setBusyId(rev.id);
    try {
      await reviewsApi.adminDelete(rev.id);
      setDeleteTarget(null);
      showToast('Đã xóa đánh giá.', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xóa đánh giá.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={compact ? '' : 'adm-panel'} data-testid="admin-reviews">
      <div className="adm-toolbar" style={compact ? { padding: 0, marginBottom: '0.75rem' } : undefined}>
        {!compact ? (
          <div className="adm-search-wrap">
            <span className="adm-search-icon">
              <Search className="vfit-svg-visible" size={15} />
            </span>
            <input
              type="text"
              className="adm-input"
              placeholder="Tìm theo sản phẩm, khách hàng, mã đơn, nội dung…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        ) : (
          <span style={{ fontSize: '0.8rem', color: '#64748b' }}>{total} đánh giá</span>
        )}
        <select
          className="adm-select"
          value={rating ?? ''}
          onChange={(e) => {
            setRating(e.target.value ? Number(e.target.value) : undefined);
            setPage(1);
          }}
        >
          <option value="">Tất cả số sao</option>
          {[5, 4, 3, 2, 1].map((s) => (
            <option key={s} value={s}>
              {s} sao
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="adm-empty-box">Đang tải đánh giá…</div>
      ) : items.length === 0 ? (
        <div className="adm-empty-box">Chưa có đánh giá nào.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                {!productId ? <th>Sản phẩm</th> : null}
                {!userId ? <th>Khách hàng</th> : null}
                <th>Số sao</th>
                <th>Nội dung</th>
                <th>Trạng thái</th>
                <th>Ngày</th>
                {canWrite ? <th>Thao tác</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((rev) => (
                <tr key={rev.id} style={rev.is_hidden ? { opacity: 0.6 } : undefined}>
                  {!productId ? (
                    <td>
                      <div className="adm-user-name">{rev.product_name}</div>
                      <div className="adm-user-email">Đơn {rev.order_number}</div>
                    </td>
                  ) : null}
                  {!userId ? (
                    <td>
                      <div className="adm-user-name">{rev.user_name}</div>
                      <div className="adm-user-email">{rev.user_email}</div>
                    </td>
                  ) : null}
                  <td>
                    <Stars value={rev.rating} />
                  </td>
                  <td style={{ maxWidth: 320, textAlign: 'left', fontSize: '0.82rem', color: '#334155' }}>
                    {rev.comment || <span style={{ color: '#94a3b8' }}>(Không có nhận xét)</span>}
                  </td>
                  <td>
                    <span className={`adm-tag ${rev.is_hidden ? 'neutral' : 'ok'}`}>
                      {rev.is_hidden ? 'Đã ẩn' : 'Hiển thị'}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.78rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                    {new Date(rev.created_at).toLocaleDateString('vi-VN')}
                  </td>
                  {canWrite ? (
                    <td>
                      <div className="adm-actions">
                        <button
                          type="button"
                          className="adm-icon-btn"
                          disabled={busyId === rev.id}
                          onClick={() => void toggleHidden(rev)}
                          title={rev.is_hidden ? 'Hiển thị lại' : 'Ẩn đánh giá'}
                          aria-label={rev.is_hidden ? 'Hiển thị lại đánh giá' : 'Ẩn đánh giá'}
                        >
                          {rev.is_hidden ? (
                            <Eye className="vfit-svg-visible" size={15} />
                          ) : (
                            <EyeOff className="vfit-svg-visible" size={15} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="adm-icon-btn danger"
                          disabled={busyId === rev.id}
                          onClick={() => setDeleteTarget(rev)}
                          title="Xóa đánh giá"
                          aria-label="Xóa đánh giá"
                        >
                          <Trash2 className="vfit-svg-visible" size={15} />
                        </button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
        <div className="adm-pagination">
          <div className="adm-pagination-info">
            Trang <strong>{page}</strong> / <strong>{totalPages}</strong> ({total} đánh giá)
          </div>
          <div className="adm-pagination-controls">
            <button
              type="button"
              className="adm-page-btn"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Trang trước"
            >
              <ChevronLeft className="vfit-svg-visible" size={15} />
            </button>
            <button
              type="button"
              className="adm-page-btn"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Trang sau"
            >
              <ChevronRight className="vfit-svg-visible" size={15} />
            </button>
          </div>
        </div>
      ) : null}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa vĩnh viễn đánh giá?"
        description={
          deleteTarget
            ? `Đánh giá của ${deleteTarget.user_name} cho sản phẩm "${deleteTarget.product_name}" sẽ bị xóa vĩnh viễn.`
            : ''
        }
        confirmLabel="Xóa đánh giá"
        tone="danger"
        busy={Boolean(busyId)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) void remove(deleteTarget);
        }}
      />
    </div>
  );
};
