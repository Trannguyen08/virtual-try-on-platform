"""Unit tests for backend/services/time_filter.py (TC-TF-01..02)."""

from __future__ import annotations

from datetime import date, datetime, timezone

from backend.services.time_filter import parse_search_date_range, resolve_period_window


def test_parse_search_date_range_formats_tc_tf_01() -> None:
    """TC-TF-01: Parse Vietnamese flexible date search queries (DD/MM, DD.MM, DD/MM/YYYY, YYYY-MM-DD, MM/YYYY)."""
    assert parse_search_date_range(None) is None
    assert parse_search_date_range("") is None
    assert parse_search_date_range("   ") is None
    assert parse_search_date_range("VF261223001") is None
    assert parse_search_date_range("99/99/2026") is None
    assert parse_search_date_range("2026-99-99") is None
    assert parse_search_date_range("99/2026") is None
    assert parse_search_date_range("31/02") is None

    r_iso = parse_search_date_range("2026-12-23")
    assert r_iso is not None and r_iso[0] == date(2026, 12, 23) and r_iso[1] == date(2026, 12, 23)

    r_dmy_slash = parse_search_date_range("23/12/2026")
    assert r_dmy_slash is not None and r_dmy_slash[0] == date(2026, 12, 23)

    r_dmy_dot = parse_search_date_range("23.12.2026")
    assert r_dmy_dot is not None and r_dmy_dot[0] == date(2026, 12, 23)

    r_dm_slash = parse_search_date_range("23/12")
    assert r_dm_slash is not None and r_dm_slash[0].day == 23 and r_dm_slash[0].month == 12

    r_dm_dot = parse_search_date_range("23.12")
    assert r_dm_dot is not None and r_dm_dot[0].day == 23 and r_dm_dot[0].month == 12

    r_my = parse_search_date_range("12/2026")
    assert r_my is not None and r_my[0] == date(2026, 12, 1) and r_my[1] == date(2026, 12, 31)


def test_resolve_period_window_all_modes_and_subfilters_tc_tf_02() -> None:
    """TC-TF-02: Resolve period windows & bucket classifiers across day, week, month, quarter, year + sub-ranges."""
    sample_dt = datetime(2026, 12, 10, 5, 0, tzinfo=timezone.utc)  # 12:00 VN

    w_day = resolve_period_window(period="day", ref_date=date(2026, 12, 23))
    assert len(w_day.buckets) == 6
    assert w_day.bucket_for_dt(sample_dt) == "h12"
    assert w_day.bucket_for_date(date(2026, 12, 23)) == "h12"

    w_week = resolve_period_window(period="week", ref_date=date(2026, 12, 23))
    assert len(w_week.buckets) == 7 and w_week.start_date == date(2026, 12, 17)

    w_month_all = resolve_period_window(period="month", year=2026, month=12, sub="all")
    assert len(w_month_all.buckets) == 4
    assert w_month_all.bucket_for_date(date(2026, 12, 5)) == "w1"
    assert w_month_all.bucket_for_date(date(2026, 12, 10)) == "w2"
    assert w_month_all.bucket_for_date(date(2026, 12, 18)) == "w3"
    assert w_month_all.bucket_for_date(date(2026, 12, 28)) == "w4"

    w_month_w2 = resolve_period_window(period="month", year=2026, month=12, sub="2")
    assert len(w_month_w2.buckets) == 7 and w_month_w2.start_date == date(2026, 12, 8)

    w_q_all = resolve_period_window(period="quarter", year=2026, quarter=4, sub="all")
    assert len(w_q_all.buckets) == 3 and w_q_all.bucket_for_date(date(2026, 11, 5)) == "2026-11"

    w_q_m2 = resolve_period_window(period="quarter", year=2026, quarter=4, sub="2")
    assert len(w_q_m2.buckets) == 4 and w_q_m2.start_date == date(2026, 11, 1)

    w_y_all = resolve_period_window(period="year", year=2026, sub="all")
    assert len(w_y_all.buckets) == 4 and w_y_all.bucket_for_date(date(2026, 12, 10)) == "2026-Q4"
    assert w_y_all.bucket_for_dt(sample_dt) == "2026-Q4"

    w_y_q1 = resolve_period_window(period="year", year=2026, sub="1")
    assert len(w_y_q1.buckets) == 3 and w_y_q1.start_date == date(2026, 1, 1)
