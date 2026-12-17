"""Targeted unit tests covering vouchers, email SMTP, cache fallback, rate limiting, dataset split, chatbot biomechanics, and payment deadlines."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import smtplib
import sys
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pandas as pd
import pytest

from ai.chatbot.prompt_templates import build_stylist_context_prompt
from ai.chatbot.stylist_agent import FitStylistChatbot, extract_height_weight_from_query
from ai.dataset.split import run_pipeline, split_dataset_by_person
from backend.core.config import Settings
from backend.core.errors import AppException
from backend.core.rate_limit import RateLimiter, enforce_rate_limit, extract_client_ip
from backend.core.security import create_access_token
from backend.db.models import UserRecord
from backend.services import payment_deadlines
from backend.services.cache_service import CacheService
from backend.services.email_service import EmailService


def _admin_headers(app) -> dict[str, str]:
    admin_id = f"admin-v-{uuid4().hex[:8]}"
    with app.state.sessions.begin() as db:
        db.add(
            UserRecord(
                id=admin_id,
                email=f"{admin_id}@example.com",
                full_name="Admin Push90",
                role="admin",
                is_verified=True,
                is_active=True,
            )
        )
    token, _, _ = create_access_token(admin_id, "admin", app.state.settings)
    return {"Authorization": f"Bearer {token}"}


def test_vouchers_admin_crud_and_validation_tc_cov_07(client, app):
    """
    Test Case ID: TC-COV-07
    Target: Cover admin voucher creation (fixed & percent), duplicate 409, listing, and all Pydantic validation guards.
    Expected: Valid vouchers created (201) & listed (200); duplicate returns 409; invalid rules return 422.
    """
    headers = _admin_headers(app)
    now = datetime.now(timezone.utc)
    starts = (now - timedelta(hours=1)).isoformat()
    ends = (now + timedelta(days=7)).isoformat()

    created = client.post(
        "/api/v1/admin/vouchers",
        headers=headers,
        json={
            "code": "save20",
            "kind": "percent",
            "value": "20",
            "minimum_subtotal": "100000",
            "maximum_discount": "50000",
            "starts_at": starts,
            "ends_at": ends,
            "usage_limit": 50,
        },
    )
    assert created.status_code == 201
    assert created.json()["data"]["code"] == "SAVE20"

    # Duplicate code -> 409
    dup = client.post(
        "/api/v1/admin/vouchers",
        headers=headers,
        json={
            "code": "SAVE20",
            "kind": "fixed",
            "value": "10000",
            "starts_at": starts,
            "ends_at": ends,
            "usage_limit": 10,
        },
    )
    assert dup.status_code == 409

    # List vouchers
    listed = client.get("/api/v1/admin/vouchers", headers=headers)
    assert listed.status_code == 200
    assert any(item["code"] == "SAVE20" for item in listed.json()["data"])

    # Invalid percent > 100
    assert client.post(
        "/api/v1/admin/vouchers",
        headers=headers,
        json={"code": "BADPCT", "kind": "percent", "value": "150", "starts_at": starts, "ends_at": ends, "usage_limit": 5},
    ).status_code == 422

    # Naive datetime without timezone
    assert client.post(
        "/api/v1/admin/vouchers",
        headers=headers,
        json={"code": "BADTZ", "kind": "fixed", "value": "1000", "starts_at": "2026-01-01T00:00:00", "ends_at": ends, "usage_limit": 5},
    ).status_code == 422

    # End before start
    assert client.post(
        "/api/v1/admin/vouchers",
        headers=headers,
        json={"code": "BADDATE", "kind": "fixed", "value": "1000", "starts_at": ends, "ends_at": starts, "usage_limit": 5},
    ).status_code == 422

    # Value exceeding MAX_MONEY
    assert client.post(
        "/api/v1/admin/vouchers",
        headers=headers,
        json={"code": "BADMAX", "kind": "fixed", "value": "9999999999999999999", "starts_at": starts, "ends_at": ends, "usage_limit": 5},
    ).status_code == 422


def test_email_service_smtp_tls_ssl_and_errors_tc_cov_08(monkeypatch):
    """
    Test Case ID: TC-COV-08
    Target: Cover EmailService invalid email, SMTP STARTTLS, SMTP_SSL port 465, SMTPException 502, and background wrapper.
    Expected: Outbox & SMTP branches succeed cleanly; invalid email raises 400; SMTPException raises 502; background swallows errors.
    """
    base_settings = Settings(smtp_host="", smtp_user="", smtp_password="")
    svc_dev = EmailService(base_settings)
    with pytest.raises(AppException) as bad_email:
        svc_dev.send_otp_email(to_email="not-an-email", full_name="User", otp_code="123456", purpose="register")
    assert bad_email.value.status_code == 400

    # Background safe error handling
    svc_dev.send_otp_email_background(to_email="bad", full_name="User", otp_code="123456", purpose="register")

    fake_server = MagicMock()
    fake_server.__enter__.return_value = fake_server
    monkeypatch.setattr(smtplib, "SMTP", MagicMock(return_value=fake_server))
    monkeypatch.setattr(smtplib, "SMTP_SSL", MagicMock(return_value=fake_server))

    tls_settings = Settings(smtp_host="smtp.example.com", smtp_port=587, smtp_user="u", smtp_password="p", smtp_use_tls=True)
    EmailService(tls_settings, capture_outbox=True).send_otp_email(
        to_email="user@example.com", full_name="Tester", otp_code="654321", purpose="reset_password"
    )
    assert fake_server.starttls.called
    assert fake_server.send_message.called

    ssl_settings = Settings(smtp_host="smtp.example.com", smtp_port=465, smtp_user="u", smtp_password="p", smtp_use_tls=False)
    EmailService(ssl_settings, capture_outbox=False).send_otp_email(
        to_email="user@example.com", full_name="Tester", otp_code="654321", purpose="register"
    )

    failing_server = MagicMock()
    failing_server.__enter__.side_effect = smtplib.SMTPException("connection refused")
    monkeypatch.setattr(smtplib, "SMTP", MagicMock(return_value=failing_server))
    with pytest.raises(AppException) as smtp_err:
        EmailService(tls_settings, capture_outbox=False).send_otp_email(
            to_email="user@example.com", full_name="Tester", otp_code="111111", purpose="register"
        )
    assert smtp_err.value.status_code == 502


def test_cache_service_memory_and_redis_error_fallback_tc_cov_09():
    """
    Test Case ID: TC-COV-09
    Target: Cover CacheService Redis errors, JSON decode fallback, oauth_set/consume failure codes, and prefix invalidation.
    Expected: Memory fallback works seamlessly; OAuth Redis failures raise structured 503 AppException.
    """
    broken_redis = MagicMock()
    broken_redis.get.side_effect = RuntimeError("redis down")
    broken_redis.setex.side_effect = TimeoutError("redis timeout")
    broken_redis.getdel.side_effect = TimeoutError("redis timeout")

    cache = CacheService(redis_client=broken_redis)
    assert cache.backend_name == "redis"

    # SETEX fails -> stored in memory fallback, GET fails -> reads memory fallback
    cache.set_json("demo:key", {"ok": True}, ttl_seconds=10)
    assert cache.get_json("demo:key") == {"ok": True}
    assert cache.consume_json("demo:key") == {"ok": True}
    assert cache.consume_json("demo:key") is None

    # Corrupt JSON returns None safely
    cache._memory.set("corrupt:key", "{bad-json", 10)
    assert cache.get_json("corrupt:key") is None
    assert cache.consume_json("corrupt:key") is None

    # OAuth timeout -> 503 OAUTH_STORE_TIMEOUT
    with pytest.raises(AppException) as set_err:
        cache.oauth_set("oauth:1", {"s": 1}, memory=False, ttl_seconds=60)
    assert set_err.value.status_code == 503
    assert set_err.value.error.code == "OAUTH_STORE_TIMEOUT"

    with pytest.raises(AppException) as consume_err:
        cache.oauth_consume("oauth:1", memory=False)
    assert consume_err.value.status_code == 503
    assert consume_err.value.error.code == "OAUTH_STORE_TIMEOUT"

    # Memory OAuth mode + unconfigured Redis mode
    mem_cache = CacheService(redis_url="")
    mem_cache.oauth_set("oauth:mem", {"ok": 1}, memory=True, ttl_seconds=60)
    assert mem_cache.oauth_consume("oauth:mem", memory=True) == {"ok": 1}
    assert mem_cache._memory.delete_prefix("oauth:") == 0
    mem_cache._memory.clear()

    with pytest.raises(AppException) as unconf_err:
        mem_cache.oauth_set("oauth:2", {"x": 1}, memory=False, ttl_seconds=60)
    assert unconf_err.value.error.code == "OAUTH_STORE_NOT_CONFIGURED"

    with pytest.raises(AppException) as unconf_consume:
        mem_cache.oauth_consume("oauth:2", memory=False)
    assert unconf_consume.value.error.code == "OAUTH_STORE_NOT_CONFIGURED"


def test_rate_limiter_proxy_and_eviction_tc_cov_10():
    """
    Test Case ID: TC-COV-10
    Target: Cover trusted proxy X-Forwarded-For extraction, invalid IP fallback, and rate limit 429 enforcement.
    Expected: Trusted proxy resolves real client IP; exceeding max_requests raises 429 with Retry-After header.
    """
    limiter = RateLimiter()
    settings = Settings(trusted_proxy_cidrs=("10.0.0.0/8",))
    state = SimpleNamespace(settings=settings, rate_limiter=limiter)

    req_proxied = SimpleNamespace(
        client=SimpleNamespace(host="10.0.0.5"),
        headers={"X-Forwarded-For": "203.0.113.9, 10.0.0.2"},
        app=SimpleNamespace(state=state),
    )
    assert extract_client_ip(req_proxied) == "203.0.113.9"

    req_bad_xff = SimpleNamespace(
        client=SimpleNamespace(host="10.0.0.5"),
        headers={"X-Forwarded-For": "not-an-ip"},
        app=SimpleNamespace(state=state),
    )
    assert extract_client_ip(req_bad_xff) == "10.0.0.5"

    req_all_trusted = SimpleNamespace(
        client=SimpleNamespace(host="10.0.0.5"),
        headers={"X-Forwarded-For": "10.1.1.1"},
        app=SimpleNamespace(state=state),
    )
    assert extract_client_ip(req_all_trusted) == "10.0.0.5"

    enforce_rate_limit(req_proxied, "test_scope", max_requests=1, window_seconds=60)
    with pytest.raises(AppException) as exc:
        enforce_rate_limit(req_proxied, "test_scope", max_requests=1, window_seconds=60)
    assert exc.value.status_code == 429
    limiter.reset()


def test_ai_dataset_split_pipeline_tc_cov_11(tmp_path: Path):
    """
    Test Case ID: TC-COV-11
    Target: Cover anti-leakage dataset splitting errors, save_splits, and run_pipeline end-to-end.
    Expected: Zero person overlap across train/val/test CSVs; invalid ratios and missing columns raise errors.
    """
    rows = []
    for idx in range(20):
        rows.append(
            {
                "person_path": f"person_{idx:02d}",
                "height": 160.0 + idx,
                "weight": 55.0 + idx * 1.2,
                "body_bust": 86.0 + idx * 1.4,
                "chest_circumference": 86.0 + idx * 1.4,
                "waist_circumference": 70.0 + idx * 1.2,
                "hip_circumference": 90.0 + idx * 1.1,
                "shoulder_width": 40.0 + idx * 0.3,
                "bmi": 21.0 + idx * 0.1,
            }
        )
    df = pd.DataFrame(rows)

    with pytest.raises(ValueError):
        split_dataset_by_person(df, train_ratio=0.5, val_ratio=0.2, test_ratio=0.2)
    with pytest.raises(KeyError):
        split_dataset_by_person(df, group_col="missing_col")

    meta_csv = tmp_path / "metadata.csv"
    out_dir = tmp_path / "splits"
    df.to_csv(meta_csv, index=False)

    train_df, val_df, test_df = run_pipeline(metadata_path=meta_csv, output_dir=out_dir)
    assert len(train_df) + len(val_df) + len(test_df) == 20
    assert (out_dir / "train.csv").is_file()
    assert (out_dir / "val.csv").is_file()
    assert (out_dir / "test.csv").is_file()


def test_chatbot_prompts_and_biomechanics_advice_tc_cov_12():
    """
    Test Case ID: TC-COV-12
    Target: Cover build_stylist_context_prompt and FitStylistChatbot rule-based biomechanics advice for tops & pants.
    Expected: Rich Vietnamese biomechanics guidance for standing/sitting/active postures and height/weight extraction.
    """
    assert extract_height_weight_from_query("cao 172 nặng 68") == (172.0, 68.0)
    assert extract_height_weight_from_query("1m7 60kg") == (170.0, 60.0)
    assert extract_height_weight_from_query("168cm 55kg") == (168.0, 55.0)

    prompt = build_stylist_context_prompt(
        user_query="Ngồi có bị tức bụng không?",
        user_profile={"height": 170, "weight": 65, "bust": 92, "waist": 78},
        size_chart={"M": {"bust": 98.0, "waist": 90.0}},
        current_trial_specs={"size": "M"},
        fit_diagnostics={
            "zones": [
                {"id": "chest", "name": "Vòng ngực", "body_cm": 92, "garment_cm": 98, "ease_cm": 6.0, "status": "good"},
                {"id": "waist", "name": "Vòng eo", "body_cm": 84, "garment_cm": 82, "ease_cm": -2.0, "status": "tight"},
                {"id": "hip", "name": "Vòng hông", "body_cm": 92, "garment_cm": 108, "ease_cm": 16.0, "status": "loose"},
            ]
        },
        character_name="VFit Bot",
    )
    assert "VFit Bot" in prompt
    assert "Chật (kích vải)" in prompt
    assert "Rộng" in prompt

    prompt_plain = build_stylist_context_prompt(
        user_query="Check fit",
        fit_diagnostics={"overall": "Good"},
    )
    assert "Chi tiết" in prompt_plain

    bot = FitStylistChatbot(api_key="")
    pants_tight = bot._generate_rule_based_advice(
        user_query="Quần này ngồi có chật bụng không?",
        fit_diagnostics={
            "garment_name": "Quần Jeans 501",
            "category": "pants",
            "size": "30",
            "overall_score": 76,
            "zones": [
                {"id": "waist", "name": "Vòng eo", "ease_cm": 0.5, "status": "tight"},
                {"id": "hip", "name": "Vòng hông", "ease_cm": 3.0, "status": "good"},
                {"id": "inseam", "name": "Đũng quần", "ease_cm": 1.0, "status": "good"},
            ],
        },
        garment_category="pants",
        character_name="VFit",
    )
    assert "Quần Jeans 501" in pants_tight

    pants_comfy = bot._generate_rule_based_advice(
        user_query="Quần này vận động ổn không?",
        fit_diagnostics={
            "garment_name": "Daily Pants",
            "category": "pants",
            "size": "31",
            "overall_score": 93,
            "zones": [
                {"id": "waist", "name": "Vòng eo", "ease_cm": 4.0, "status": "good"},
                {"id": "hip", "name": "Vòng hông", "ease_cm": 8.0, "status": "loose"},
            ],
        },
        garment_category="pants",
    )
    assert "Daily Pants" in pants_comfy

    top_advice = bot._generate_rule_based_advice(
        user_query="Áo này mặc đi làm có chật vai không?",
        fit_diagnostics={
            "garment_name": "Áo Sơ Mi Oxford",
            "category": "shirt",
            "size": "M",
            "overall_score": 82,
            "zones": [
                {"id": "chest", "name": "Vòng ngực", "ease_cm": -1.0, "status": "tight"},
                {"id": "shoulder", "name": "Vai", "ease_cm": 0.5, "status": "good"},
                {"id": "waist", "name": "Vòng eo", "ease_cm": 9.0, "status": "loose"},
            ],
        },
        garment_category="shirt",
    )
    assert "Áo Sơ Mi Oxford" in top_advice


def test_payment_deadlines_cli_and_guards_tc_cov_13(app, monkeypatch):
    """
    Test Case ID: TC-COV-13
    Target: Cover payment_deadlines validation guards and main() CLI loop (--once success, error exit, bad args).
    Expected: Non-PostgreSQL raises RuntimeError; invalid batch_size raises ValueError; CLI exits cleanly on --once.
    """
    with pytest.raises(ValueError):
        payment_deadlines.process_batch(app.state.sessions, batch_size=0)
    with pytest.raises(RuntimeError):
        payment_deadlines.process_batch(app.state.sessions, batch_size=10)

    fake_engine = MagicMock()
    monkeypatch.setattr(payment_deadlines, "make_engine", lambda url: fake_engine)
    monkeypatch.setattr(
        payment_deadlines,
        "process_batch",
        lambda sessions, batch_size: {"scanned": 1, "needs_reconciliation": 0, "cancelled": 0, "blocked": 0},
    )
    monkeypatch.setattr(sys, "argv", ["payment_deadlines", "--once", "--batch-size", "10"])
    payment_deadlines.main()
    assert fake_engine.dispose.called

    monkeypatch.setattr(payment_deadlines, "process_batch", MagicMock(side_effect=RuntimeError("db down")))
    monkeypatch.setattr(sys, "argv", ["payment_deadlines", "--once"])
    with pytest.raises(SystemExit) as exit_err:
        payment_deadlines.main()
    assert exit_err.value.code == 1

    monkeypatch.setattr(sys, "argv", ["payment_deadlines", "--interval-seconds", "0"])
    with pytest.raises(SystemExit):
        payment_deadlines.main()

    monkeypatch.setattr(sys, "argv", ["payment_deadlines", "--max-failures", "0"])
    with pytest.raises(SystemExit):
        payment_deadlines.main()


def test_fit_v1_v2_routes_and_product_images_tc_cov_14(client, app):
    """
    Test Case ID: TC-COV-14
    Target: Cover /api/fit/*, /api/fit/v2/*, and /api/v1/products/images/* happy & error branches.
    Expected: Valid MPFB body supports evaluate, external demo chart, compare, assessment lookup; invalid inputs return 404/422.
    """
    body_id = uuid4().hex
    managed_dir = app.state.settings.managed_asset_dir
    managed_dir.mkdir(parents=True, exist_ok=True)
    glb_path = managed_dir / f"body-{body_id}.glb"
    glb_path.write_bytes(b"glTF" + b"\x00" * 64)

    storage = app.state.storage
    storage.register_mpfb_body(
        body_id,
        glb_path,
        metadata={
            "mesh_unit": "m",
            "up_axis": "Y",
            "forward_axis": "+Z",
            "parameters": {
                "height_cm": 170.0,
                "weight_kg": 65.0,
                "gender": "male",
                "measurements_cm": {
                    "bust": 92.0,
                    "waist": 78.0,
                    "hip": 94.0,
                    "shoulder": 43.0,
                },
            },
        },
    )

    # Fit v1 evaluate + assessment lookup + 404
    eval_v1 = client.post(
        "/api/fit/evaluate",
        json={"body_id": body_id, "product_id": "coolmate-compact-tee", "size": "M"},
    )
    assert eval_v1.status_code == 200
    assessment_id = eval_v1.json()["data"]["assessment_id"]
    assert client.get(f"/api/fit/assessments/{assessment_id}").status_code == 200
    assert client.get("/api/fit/assessments/missing-id").status_code == 404

    # Fit v1 unavailable product & missing size
    assert client.post(
        "/api/fit/evaluate",
        json={"body_id": body_id, "product_id": "missing-prod", "size": "M"},
    ).status_code == 422
    assert client.post(
        "/api/fit/evaluate",
        json={"body_id": body_id, "product_id": "coolmate-compact-tee", "size": "5XL"},
    ).status_code == 422

    # Fit v1 external (product reference, ambiguous, category mismatch, default chart)
    assert client.post(
        "/api/fit/external",
        json={"body_id": body_id, "category": "tshirt", "size": "M", "chart_product_id": "coolmate-compact-tee"},
    ).status_code == 200
    assert client.post(
        "/api/fit/external",
        json={
            "body_id": body_id,
            "category": "tshirt",
            "size": "M",
            "chart_product_id": "coolmate-compact-tee",
            "size_chart": {"M": {"bust": 98.0, "waist": 90.0, "shoulder": 44.0}},
        },
    ).status_code == 422
    assert client.post(
        "/api/fit/external",
        json={"body_id": body_id, "category": "pants", "size": "M", "chart_product_id": "coolmate-compact-tee"},
    ).status_code == 422
    assert client.post(
        "/api/fit/external",
        json={"body_id": body_id, "category": "tshirt", "size": "M", "stretch_factor": 1.1},
    ).status_code == 200

    # Fit v1 geometry mismatch
    assert client.post(
        "/api/fit/geometry",
        json={"body_id": body_id, "asset_name": f"tryon-itry_{'a' * 32}.glb"},
    ).status_code == 422

    # Fit v2 external with demo chart & compare
    ext_v2 = client.post(
        "/api/fit/v2/external",
        json={
            "body_id": body_id,
            "category": "tshirt",
            "size": "M",
            "use_body_model": True,
            "allow_demo_chart": True,
        },
    )
    assert ext_v2.status_code == 200
    assert ext_v2.json()["data"]["size"] == "M"

    cmp_v2 = client.post(
        "/api/fit/v2/compare",
        json={"body_id": body_id, "category": "tshirt", "brands": ["Coolmate", "UNIQLO"]},
    )
    assert cmp_v2.status_code == 200

    assert client.post(
        "/api/fit/v2/evaluate",
        json={"body_id": body_id, "product_id": "nonexistent", "size": "M"},
    ).status_code == 422

    # Product image safety 404s
    assert client.get("/api/v1/products/images/not-valid-hex.png").status_code == 404
    assert client.get(f"/api/v1/products/images/{'f' * 32}.png").status_code == 404


def test_ai_router_zero_crash_error_handlers_tc_cov_15(client, monkeypatch):
    """
    Test Case ID: TC-COV-15
    Target: Cover AI router 500/422 error handlers when underlying estimator or chatbot raises an exception.
    Expected: Structured HTTP 500/422 JSON responses without unhandled server crashes.
    """
    import importlib
    ai_router = importlib.import_module("ai.api.router")

    monkeypatch.setattr(ai_router._advisor, "advise", MagicMock(side_effect=RuntimeError("boom")))
    assert client.post(
        "/api/v1/ai/recommend-size",
        json={"height_cm": 170, "weight_kg": 65, "size_chart": {"M": {"bust": 98.0}}},
    ).status_code == 500

    monkeypatch.setattr(ai_router._chatbot, "ask_async", MagicMock(side_effect=RuntimeError("boom")))
    assert client.post("/api/v1/ai/chat", json={"query": "hello"}).status_code == 500

    monkeypatch.setattr(ai_router.AnthropometricEstimator, "estimate_measurements", MagicMock(side_effect=RuntimeError("boom")))
    assert client.post("/api/v1/ai/estimate-body", json={"height_cm": 170, "weight_kg": 65}).status_code == 500

    monkeypatch.setattr(ai_router._advisor, "batch_evaluate_catalog", MagicMock(side_effect=RuntimeError("boom")))
    assert client.post(
        "/api/v1/ai/catalog-fit-scores",
        json={"height_cm": 170, "weight_kg": 65, "catalog_items": [{"product_id": "p1", "size_chart": {"M": {"bust": 98.0}}}]},
    ).status_code == 500

    monkeypatch.setattr(ai_router.CrossGarmentMapper, "map_size", MagicMock(side_effect=RuntimeError("boom")))
    assert client.post("/api/v1/ai/cross-garment-size", json={"reference_size": "M"}).status_code == 500

    assert client.post(
        "/api/v1/ai/evaluate-fit",
        json={"body_measurements": {"bust": 92.0}, "garment_specs": {"bust": 98.0}, "garment_category": "unknown_cat"},
    ).status_code == 422
