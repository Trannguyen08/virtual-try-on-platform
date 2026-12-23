import React, { useEffect, useRef, useState } from 'react';
import { Calendar, RefreshCw } from 'lucide-react';

export type TimePeriodMode = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface TimeFilterState {
  period: TimePeriodMode;
  refDate: string; // YYYY-MM-DD
  year: number;
  quarter: number; // 1..4
  month: number; // 1..12
  sub: string; // 'all' | '1' | '2' | '3' | '4'
}

export function todayIsoLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatIsoToVn(iso?: string | null): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function parseVnToIso(display: string): string | null {
  const m = display.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 2000 || yyyy > 2100) return null;
  const d = new Date(yyyy, mm - 1, dd);
  if (d.getFullYear() !== yyyy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
  return `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export function defaultTimeFilter(initialPeriod: TimePeriodMode = 'week'): TimeFilterState {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const q = Math.floor((m - 1) / 3) + 1;
  return {
    period: initialPeriod,
    refDate: todayIsoLocal(),
    year: y,
    quarter: q,
    month: m,
    sub: 'all',
  };
}

export function toTimeQueryParams(state: TimeFilterState): {
  period: TimePeriodMode;
  ref_date?: string;
  year?: number;
  quarter?: number;
  month?: number;
  sub?: string;
} {
  if (state.period === 'day') {
    return { period: 'day', ref_date: state.refDate };
  }
  if (state.period === 'week') {
    return { period: 'week', ref_date: todayIsoLocal() };
  }
  if (state.period === 'month') {
    return { period: 'month', year: state.year, month: state.month, sub: state.sub };
  }
  if (state.period === 'quarter') {
    return { period: 'quarter', year: state.year, quarter: state.quarter, sub: state.sub };
  }
  return { period: 'year', year: state.year, sub: state.sub };
}

const MODE_TABS: { key: TimePeriodMode; label: string }[] = [
  { key: 'day', label: 'Ngày' },
  { key: 'week', label: 'Tuần' },
  { key: 'month', label: 'Tháng' },
  { key: 'quarter', label: 'Quý' },
  { key: 'year', label: 'Năm' },
];

const CompactVnDateInput: React.FC<{ value: string; max: string; onChange: (iso: string) => void }> = ({
  value,
  max,
  onChange,
}) => {
  const [text, setText] = useState(() => formatIsoToVn(value));
  const nativeRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setText(formatIsoToVn(value));
  }, [value]);

  const handleText = (raw: string) => {
    const digits = raw.replace(/[^0-9]/g, '').slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    else if (digits.length > 2) formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    setText(formatted);
    if (formatted.length === 10) {
      const iso = parseVnToIso(formatted);
      if (iso && iso <= max) onChange(iso);
    }
  };

  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <input
        type="text"
        inputMode="numeric"
        className="adm-input"
        placeholder="dd/mm/yyyy"
        value={text}
        onChange={(e) => handleText(e.target.value)}
        onBlur={() => {
          const iso = parseVnToIso(text);
          if (iso && iso <= max) onChange(iso);
          else setText(formatIsoToVn(value));
        }}
        style={{ width: 162, paddingLeft: '0.65rem', paddingRight: '2.1rem', height: 34, fontSize: '0.82rem' }}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Chọn ngày"
        onClick={() => {
          const el = nativeRef.current;
          if (!el) return;
          if (typeof el.showPicker === 'function') el.showPicker();
          else el.click();
        }}
        style={{
          position: 'absolute',
          right: '0.35rem',
          background: 'transparent',
          border: 'none',
          color: '#64748b',
          cursor: 'pointer',
          padding: 2,
          display: 'inline-flex',
        }}
      >
        <Calendar size={14} className="vfit-svg-visible" />
      </button>
      <input
        ref={nativeRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        max={max}
        value={value}
        onChange={(e) => {
          if (e.target.value) {
            onChange(e.target.value);
            setText(formatIsoToVn(e.target.value));
          }
        }}
        style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', width: 1, height: 1, right: 0, bottom: 0 }}
      />
    </div>
  );
};

export const AdminTimeFilterBar: React.FC<{
  state: TimeFilterState;
  onChange: (next: TimeFilterState) => void;
  periodLabel?: string;
  onRefresh?: () => void;
  loading?: boolean;
}> = ({ state, onChange, periodLabel, onRefresh, loading }) => {
  const curYear = new Date().getFullYear();
  const years = [curYear, curYear - 1, curYear - 2, curYear - 3];
  const todayMax = todayIsoLocal();
  const qStartMonth = (state.quarter - 1) * 3 + 1;

  return (
    <div
      className="adm-period-bar"
      role="region"
      aria-label="Chọn kỳ thống kê"
      style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', alignItems: 'stretch' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div className="adm-period-tabs" role="tablist" aria-label="Kỳ thống kê">
            {MODE_TABS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={state.period === opt.key}
                className={`adm-period-tab${state.period === opt.key ? ' active' : ''}`}
                onClick={() => onChange({ ...state, period: opt.key, sub: 'all' })}
                data-testid={`admin-period-${opt.key}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {state.period === 'day' ? (
            <CompactVnDateInput
              value={state.refDate}
              max={todayMax}
              onChange={(iso) => onChange({ ...state, refDate: iso })}
            />
          ) : null}

          {state.period === 'week' ? (
            <span className="adm-tag info" style={{ fontSize: '0.76rem' }}>
              7 ngày gần nhất
            </span>
          ) : null}

          {state.period === 'month' ? (
            <>
              <select
                className="adm-select"
                style={{ height: 34, fontSize: '0.8rem' }}
                value={state.month}
                onChange={(e) => onChange({ ...state, month: Number(e.target.value), sub: 'all' })}
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
              <select
                className="adm-select"
                style={{ height: 34, fontSize: '0.8rem' }}
                value={state.year}
                onChange={(e) => onChange({ ...state, year: Number(e.target.value), sub: 'all' })}
              >
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    Năm {yr}
                  </option>
                ))}
              </select>
              <select
                className="adm-select"
                style={{ height: 34, fontSize: '0.8rem' }}
                value={state.sub}
                onChange={(e) => onChange({ ...state, sub: e.target.value })}
              >
                <option value="all">Cả tháng (4 tuần)</option>
                <option value="1">Tuần 1 (01–07)</option>
                <option value="2">Tuần 2 (08–14)</option>
                <option value="3">Tuần 3 (15–21)</option>
                <option value="4">Tuần 4 (22–cuối tháng)</option>
              </select>
            </>
          ) : null}

          {state.period === 'quarter' ? (
            <>
              <select
                className="adm-select"
                style={{ height: 34, fontSize: '0.8rem' }}
                value={state.quarter}
                onChange={(e) => onChange({ ...state, quarter: Number(e.target.value), sub: 'all' })}
              >
                {[1, 2, 3, 4].map((q) => (
                  <option key={q} value={q}>
                    Quý {q}
                  </option>
                ))}
              </select>
              <select
                className="adm-select"
                style={{ height: 34, fontSize: '0.8rem' }}
                value={state.year}
                onChange={(e) => onChange({ ...state, year: Number(e.target.value), sub: 'all' })}
              >
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    Năm {yr}
                  </option>
                ))}
              </select>
              <select
                className="adm-select"
                style={{ height: 34, fontSize: '0.8rem' }}
                value={state.sub}
                onChange={(e) => onChange({ ...state, sub: e.target.value })}
              >
                <option value="all">Cả quý {state.quarter} (3 tháng)</option>
                <option value="1">Tháng {qStartMonth} (Quý {state.quarter})</option>
                <option value="2">Tháng {qStartMonth + 1} (Quý {state.quarter})</option>
                <option value="3">Tháng {qStartMonth + 2} (Quý {state.quarter})</option>
              </select>
            </>
          ) : null}

          {state.period === 'year' ? (
            <>
              <select
                className="adm-select"
                style={{ height: 34, fontSize: '0.8rem' }}
                value={state.year}
                onChange={(e) => onChange({ ...state, year: Number(e.target.value), sub: 'all' })}
              >
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    Năm {yr}
                  </option>
                ))}
              </select>
              <select
                className="adm-select"
                style={{ height: 34, fontSize: '0.8rem' }}
                value={state.sub}
                onChange={(e) => onChange({ ...state, sub: e.target.value })}
              >
                <option value="all">Cả năm {state.year} (4 quý)</option>
                <option value="1">Quý 1 (T1–T3)</option>
                <option value="2">Quý 2 (T4–T6)</option>
                <option value="3">Quý 3 (T7–T9)</option>
                <option value="4">Quý 4 (T10–T12)</option>
              </select>
            </>
          ) : null}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          {periodLabel ? (
            <span style={{ fontSize: '0.8rem', color: '#475569', fontWeight: 600 }}>
              Kỳ đang xem: <strong style={{ color: '#0f172a' }}>{periodLabel}</strong>
            </span>
          ) : null}
          {onRefresh ? (
            <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={14} className="vfit-svg-visible" />
              <span>Làm mới</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};
