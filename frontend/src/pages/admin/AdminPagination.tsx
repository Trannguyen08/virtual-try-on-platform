import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

function getVisiblePages(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export interface AdminPaginationProps {
  page: number;
  pageSize?: number;
  total: number;
  disabled?: boolean;
  onPageChange: (nextPage: number) => void;
  testId?: string;
}

export const AdminPagination: React.FC<AdminPaginationProps> = ({
  page,
  pageSize = 10,
  total,
  disabled,
  onPageChange,
  testId,
}) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const pages = getVisiblePages(page, totalPages);

  return (
    <div className="adm-pagination" data-testid={testId}>
      <div className="adm-pagination-info">
        {total === 0 ? (
          <span>Không có bản ghi nào</span>
        ) : (
          <span>
            Hiển thị <strong>{from}–{to}</strong> / <strong>{total}</strong> bản ghi ({pageSize} bản/trang)
          </span>
        )}
      </div>
      <div className="adm-pagination-controls">
        <button
          type="button"
          className="adm-page-btn"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Trang trước"
        >
          <ChevronLeft className="vfit-svg-visible" size={15} />
        </button>
        {pages.map((p, idx) =>
          p === 'ellipsis' ? (
            <span key={`e-${idx}`} className="adm-page-ellipsis">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              className={`adm-page-btn${p === page ? ' active' : ''}`}
              disabled={disabled}
              onClick={() => onPageChange(p)}
              aria-current={p === page ? 'page' : undefined}
            >
              {p}
            </button>
          ),
        )}
        <button
          type="button"
          className="adm-page-btn"
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Trang sau"
        >
          <ChevronRight className="vfit-svg-visible" size={15} />
        </button>
      </div>
    </div>
  );
};
