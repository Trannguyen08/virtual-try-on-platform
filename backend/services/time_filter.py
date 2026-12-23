"""Shared Vietnam-timezone (UTC+7) period window & bucket resolver for Dashboard and Warehouse Cashflow."""

from __future__ import annotations

import calendar
import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Callable

from backend.core.security import ensure_utc, utc_now

VN_TZ = timezone(timedelta(hours=7))


def vn_today() -> date:
    return (utc_now() + timedelta(hours=7)).date()


def parse_search_date_range(raw: str | None) -> tuple[date, date, datetime, datetime] | None:
    """Parse flexible Vietnamese date queries like '23/12', '23.12', '23-12', '23/12/2026', '23.12.2026', '2026-12-23', '12/2026'.
    Returns (start_date, end_date, start_utc, end_utc) in VN timezone (UTC+7), or None if not a date query.
    """
    if not raw:
        return None
    s = raw.strip()
    if not s:
        return None
    today = vn_today()

    # YYYY-MM-DD
    m_iso = re.fullmatch(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", s)
    if m_iso:
        try:
            d = date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
            return (d, d, _vn_day_start_utc(d), _vn_day_end_exclusive_utc(d))
        except ValueError:
            return None

    # DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY
    m_dmy = re.fullmatch(r"(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})", s)
    if m_dmy:
        try:
            d = date(int(m_dmy.group(3)), int(m_dmy.group(2)), int(m_dmy.group(1)))
            return (d, d, _vn_day_start_utc(d), _vn_day_end_exclusive_utc(d))
        except ValueError:
            return None

    # MM/YYYY or MM.YYYY (whole month)
    m_my = re.fullmatch(r"(\d{1,2})[/.\-](\d{4})", s)
    if m_my:
        mo, yr = int(m_my.group(1)), int(m_my.group(2))
        if 1 <= mo <= 12 and 2000 <= yr <= 2100:
            sd = date(yr, mo, 1)
            ed = date(yr, mo, calendar.monthrange(yr, mo)[1])
            return (sd, ed, _vn_day_start_utc(sd), _vn_day_end_exclusive_utc(ed))
        return None

    # DD/MM or DD.MM or DD-MM (assumes current VN year)
    m_dm = re.fullmatch(r"(\d{1,2})[/.\-](\d{1,2})", s)
    if m_dm:
        try:
            d = date(today.year, int(m_dm.group(2)), int(m_dm.group(1)))
            return (d, d, _vn_day_start_utc(d), _vn_day_end_exclusive_utc(d))
        except ValueError:
            return None

    return None


def _vn_day_start_utc(d: date) -> datetime:
    return datetime.combine(d, time.min, tzinfo=VN_TZ).astimezone(timezone.utc)


def _vn_day_end_exclusive_utc(d: date) -> datetime:
    return datetime.combine(d + timedelta(days=1), time.min, tzinfo=VN_TZ).astimezone(timezone.utc)


@dataclass(frozen=True)
class TimeBucket:
    key: str
    label: str
    date_str: str


@dataclass(frozen=True)
class PeriodWindow:
    period: str
    sub: str
    label: str
    start_utc: datetime
    end_utc: datetime
    start_date: date
    end_date: date
    buckets: list[TimeBucket]
    bucket_for_dt: Callable[[datetime], str]
    bucket_for_date: Callable[[date], str]


def _month_week_ranges(year: int, month: int) -> list[tuple[int, date, date]]:
    last_day = calendar.monthrange(year, month)[1]
    return [
        (1, date(year, month, 1), date(year, month, min(7, last_day))),
        (2, date(year, month, 8), date(year, month, min(14, last_day))),
        (3, date(year, month, 15), date(year, month, min(21, last_day))),
        (4, date(year, month, 22), date(year, month, last_day)),
    ]


def _week_index_in_month(day_num: int) -> int:
    if day_num <= 7:
        return 1
    if day_num <= 14:
        return 2
    if day_num <= 21:
        return 3
    return 4


def resolve_period_window(
    *,
    period: str = "week",
    ref_date: date | None = None,
    year: int | None = None,
    quarter: int | None = None,
    month: int | None = None,
    sub: str | None = None,
) -> PeriodWindow:
    """Build exact UTC boundaries, ordered buckets, and dt/date classifiers for:
    - day: single VN date (6 x 4-hour buckets)
    - week: 7 rolling VN days ending at ref_date
    - month: selected month -> 'all' (4 weeks) or sub='1'..'4' (days of that week)
    - quarter: selected quarter -> 'all' (3 months) or sub='1'..'3' (4 weeks of that month)
    - year: selected year -> 'all' (4 quarters) or sub='1'..'4' (3 months of that quarter)
    """
    today = vn_today()
    norm_period = period if period in ("day", "week", "month", "quarter", "year") else "week"
    norm_sub = (sub or "all").strip().lower()
    y = year if (year is not None and 2000 <= year <= 2100) else today.year

    # 1. DAY: specific date (6 4-hour buckets)
    if norm_period == "day":
        d = ref_date or today
        buckets = [
            TimeBucket(key=f"h{h:02d}", label=f"{h:02d}h–{h + 4:02d}h", date_str=f"{d.isoformat()}T{h:02d}:00")
            for h in (0, 4, 8, 12, 16, 20)
        ]

        def _dt_day(dt_val: datetime) -> str:
            vn_dt = ensure_utc(dt_val).astimezone(VN_TZ)
            slot = (vn_dt.hour // 4) * 4
            return f"h{slot:02d}"

        return PeriodWindow(
            period="day",
            sub="all",
            label=f"Ngày {d.strftime('%d/%m/%Y')}",
            start_utc=_vn_day_start_utc(d),
            end_utc=_vn_day_end_exclusive_utc(d),
            start_date=d,
            end_date=d,
            buckets=buckets,
            bucket_for_dt=_dt_day,
            bucket_for_date=lambda _d: "h12",
        )

    # 2. WEEK: 7 rolling days ending at ref_date (or today)
    if norm_period == "week":
        end_d = ref_date or today
        start_d = end_d - timedelta(days=6)
        buckets = [
            TimeBucket(
                key=(start_d + timedelta(days=i)).isoformat(),
                label=(start_d + timedelta(days=i)).strftime("%d/%m"),
                date_str=(start_d + timedelta(days=i)).isoformat(),
            )
            for i in range(7)
        ]

        return PeriodWindow(
            period="week",
            sub="all",
            label=f"7 ngày gần nhất ({start_d.strftime('%d/%m')} – {end_d.strftime('%d/%m/%Y')})",
            start_utc=_vn_day_start_utc(start_d),
            end_utc=_vn_day_end_exclusive_utc(end_d),
            start_date=start_d,
            end_date=end_d,
            buckets=buckets,
            bucket_for_dt=lambda dt_val: ensure_utc(dt_val).astimezone(VN_TZ).date().isoformat(),
            bucket_for_date=lambda d_val: d_val.isoformat(),
        )

    # Helper for 4-week view of any (yr, mo)
    def _build_month_4weeks(yr: int, mo: int, label_prefix: str, period_name: str, sub_val: str) -> PeriodWindow:
        ranges = _month_week_ranges(yr, mo)
        start_d, end_d = ranges[0][1], ranges[-1][2]
        buckets = [
            TimeBucket(
                key=f"w{w_idx}",
                label=f"Tuần {w_idx} ({w_s.strftime('%d')}-{w_e.strftime('%d/%m')})",
                date_str=w_s.isoformat(),
            )
            for w_idx, w_s, w_e in ranges
        ]
        return PeriodWindow(
            period=period_name,
            sub=sub_val,
            label=label_prefix,
            start_utc=_vn_day_start_utc(start_d),
            end_utc=_vn_day_end_exclusive_utc(end_d),
            start_date=start_d,
            end_date=end_d,
            buckets=buckets,
            bucket_for_dt=lambda dt_val: f"w{_week_index_in_month(ensure_utc(dt_val).astimezone(VN_TZ).day)}",
            bucket_for_date=lambda d_val: f"w{_week_index_in_month(d_val.day)}",
        )

    # Helper for 3-month view of any (yr, q)
    def _build_quarter_3months(yr: int, q: int, label_prefix: str, period_name: str, sub_val: str) -> PeriodWindow:
        first_m = (q - 1) * 3 + 1
        months_in_q = [first_m, first_m + 1, first_m + 2]
        start_d = date(yr, first_m, 1)
        last_m = months_in_q[-1]
        end_d = date(yr, last_m, calendar.monthrange(yr, last_m)[1])
        buckets = [
            TimeBucket(
                key=f"{yr:04d}-{m:02d}",
                label=f"Tháng {m:02d}/{yr}",
                date_str=f"{yr:04d}-{m:02d}",
            )
            for m in months_in_q
        ]
        return PeriodWindow(
            period=period_name,
            sub=sub_val,
            label=label_prefix,
            start_utc=_vn_day_start_utc(start_d),
            end_utc=_vn_day_end_exclusive_utc(end_d),
            start_date=start_d,
            end_date=end_d,
            buckets=buckets,
            bucket_for_dt=lambda dt_val: ensure_utc(dt_val).astimezone(VN_TZ).strftime("%Y-%m"),
            bucket_for_date=lambda d_val: d_val.strftime("%Y-%m"),
        )

    # 3. MONTH: whole month (4 weeks) OR specific week 1..4 (daily)
    if norm_period == "month":
        m = month if (month is not None and 1 <= month <= 12) else today.month
        if norm_sub in ("1", "2", "3", "4"):
            w_idx = int(norm_sub)
            ranges = _month_week_ranges(y, m)
            _, w_s, w_e = ranges[w_idx - 1]
            span = (w_e - w_s).days + 1
            buckets = [
                TimeBucket(
                    key=(w_s + timedelta(days=i)).isoformat(),
                    label=(w_s + timedelta(days=i)).strftime("%d/%m"),
                    date_str=(w_s + timedelta(days=i)).isoformat(),
                )
                for i in range(span)
            ]
            return PeriodWindow(
                period="month",
                sub=norm_sub,
                label=f"Tuần {w_idx} · Tháng {m:02d}/{y} ({w_s.strftime('%d/%m')} – {w_e.strftime('%d/%m')})",
                start_utc=_vn_day_start_utc(w_s),
                end_utc=_vn_day_end_exclusive_utc(w_e),
                start_date=w_s,
                end_date=w_e,
                buckets=buckets,
                bucket_for_dt=lambda dt_val: ensure_utc(dt_val).astimezone(VN_TZ).date().isoformat(),
                bucket_for_date=lambda d_val: d_val.isoformat(),
            )
        return _build_month_4weeks(y, m, f"Tháng {m:02d}/{y} (4 tuần)", "month", "all")

    # 4. QUARTER: whole quarter (3 months) OR specific month 1..3 of quarter (4 weeks)
    if norm_period == "quarter":
        q = quarter if (quarter is not None and 1 <= quarter <= 4) else ((today.month - 1) // 3 + 1)
        if norm_sub in ("1", "2", "3"):
            mo = (q - 1) * 3 + int(norm_sub)
            return _build_month_4weeks(y, mo, f"Tháng {mo:02d} · Quý {q}/{y}", "quarter", norm_sub)
        return _build_quarter_3months(y, q, f"Quý {q}/{y} (3 tháng)", "quarter", "all")

    # 5. YEAR: whole year (4 quarters) OR specific quarter 1..4 of year (3 months)
    if norm_sub in ("1", "2", "3", "4"):
        q_idx = int(norm_sub)
        return _build_quarter_3months(y, q_idx, f"Quý {q_idx} · Năm {y}", "year", norm_sub)

    start_d = date(y, 1, 1)
    end_d = date(y, 12, 31)
    buckets = [
        TimeBucket(key=f"{y:04d}-Q{q}", label=f"Quý {q}/{y}", date_str=f"{y:04d}-Q{q}")
        for q in (1, 2, 3, 4)
    ]

    def _dt_quarter(dt_val: datetime) -> str:
        vn_d = ensure_utc(dt_val).astimezone(VN_TZ).date()
        return f"{vn_d.year:04d}-Q{(vn_d.month - 1) // 3 + 1}"

    def _d_quarter(d_val: date) -> str:
        return f"{d_val.year:04d}-Q{(d_val.month - 1) // 3 + 1}"

    return PeriodWindow(
        period="year",
        sub="all",
        label=f"Năm {y} (4 quý)",
        start_utc=_vn_day_start_utc(start_d),
        end_utc=_vn_day_end_exclusive_utc(end_d),
        start_date=start_d,
        end_date=end_d,
        buckets=buckets,
        bucket_for_dt=_dt_quarter,
        bucket_for_date=_d_quarter,
    )
