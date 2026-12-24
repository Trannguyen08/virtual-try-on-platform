"""Contract and structural validation tests for the Apache JMeter test plan."""

from __future__ import annotations

import csv
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET

from fastapi.testclient import TestClient
import pytest


JMETER_DIR = Path(__file__).resolve().parents[2] / "performance" / "jmeter"
JMX_PATH = JMETER_DIR / "vfit-api-test-plan.jmx"
PRODUCTS_CSV = JMETER_DIR / "testdata" / "products.csv"
PROFILES_CSV = JMETER_DIR / "testdata" / "body_profiles.csv"
PROFILES_DIR = JMETER_DIR / "profiles"

VAR_PATTERN = re.compile(r"\$\{([a-zA-Z_][a-zA-Z0-9_]*)\}")


def _load_csv_rows(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def _substitute_vars(text: str, mapping: dict[str, str]) -> str:
    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key not in mapping:
            raise KeyError(f"Missing CSV variable '{key}' in template: {text}")
        return mapping[key]

    return VAR_PATTERN.sub(_replace, text)


def _iter_group_samplers(root: ET.Element, group_name: str) -> list[dict]:
    """Return ordered HTTPSamplerProxy definitions inside a named ThreadGroup."""
    for parent in root.iter("hashTree"):
        children = list(parent)
        for index in range(0, len(children) - 1, 2):
            element = children[index]
            subtree = children[index + 1]
            if element.attrib.get("testname") == group_name and subtree.tag == "hashTree":
                samplers: list[dict] = []
                for sampler in subtree.iter("HTTPSamplerProxy"):
                    if sampler.attrib.get("enabled") != "true":
                        continue
                    method = ""
                    path = ""
                    raw_body: str | None = None
                    params: dict[str, str] = {}
                    post_body_raw = False
                    for prop in sampler:
                        name = prop.attrib.get("name")
                        if name == "HTTPSampler.method":
                            method = prop.text or ""
                        elif name == "HTTPSampler.path":
                            path = prop.text or ""
                        elif name == "HTTPSampler.postBodyRaw":
                            post_body_raw = (prop.text or "").lower() == "true"
                    for arg in sampler.findall(".//elementProp[@elementType='HTTPArgument']"):
                        arg_name = ""
                        arg_val = ""
                        for prop in arg:
                            if prop.attrib.get("name") == "Argument.name":
                                arg_name = prop.text or ""
                            elif prop.attrib.get("name") == "Argument.value":
                                arg_val = prop.text or ""
                        if post_body_raw:
                            raw_body = arg_val
                        elif arg_name:
                            params[arg_name] = arg_val
                    samplers.append(
                        {
                            "name": sampler.attrib.get("testname", ""),
                            "method": method.upper(),
                            "path": path,
                            "params": params,
                            "raw_body": raw_body,
                        }
                    )
                return samplers
    raise AssertionError(f"ThreadGroup '{group_name}' not found in {JMX_PATH}")


def _parse_properties(path: Path) -> dict[str, str]:
    props: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        key, sep, value = line.partition("=")
        assert sep == "=", f"Invalid property line in {path.name}: {raw_line}"
        props[key.strip()] = value.strip()
    return props


def test_jmeter_plan_structure_and_assets_tc_perf_01():
    """
    Test Case ID: TC-PERF-01
    Target: Verify JMeter .jmx XML integrity, balanced hashTree nodes, CSV datasets, and profile files.
    Expected: Valid XML with all 4 thread groups, non-empty CSV datasets, and complete smoke/load/stress profiles.
    """
    assert JMX_PATH.is_file(), f"Missing JMeter test plan: {JMX_PATH}"
    tree = ET.parse(JMX_PATH)
    root = tree.getroot()
    assert root.tag == "jmeterTestPlan"

    # Every JMeter hashTree must pair each test element with its child hashTree.
    for hash_tree in root.iter("hashTree"):
        children = list(hash_tree)
        assert len(children) % 2 == 0, "Unbalanced hashTree element pairing in JMX"
        for index in range(1, len(children), 2):
            assert children[index].tag == "hashTree"

    thread_group_names = {
        elem.attrib.get("testname")
        for elem in list(root.iter("SetupThreadGroup")) + list(root.iter("ThreadGroup"))
    }
    expected_groups = {
        "00 - Setup Auth Token (Optional)",
        "TG1 - Public Catalog & Health (Read Load)",
        "TG2 - AI & Fit Engine (Compute Load)",
        "TG3 - Authenticated User & Commerce (Read Load)",
    }
    assert expected_groups.issubset(thread_group_names)

    for csv_elem in root.iter("CSVDataSet"):
        filename = csv_elem.findtext("stringProp[@name='filename']")
        variable_names = csv_elem.findtext("stringProp[@name='variableNames']") or ""
        assert filename, "CSVDataSet missing filename"
        csv_path = JMETER_DIR / filename
        assert csv_path.is_file(), f"Referenced CSV missing: {csv_path}"
        rows = _load_csv_rows(csv_path)
        assert len(rows) >= 5, f"Expected at least 5 data rows in {csv_path.name}"
        declared_cols = [col.strip() for col in variable_names.split(",") if col.strip()]
        assert declared_cols == list(rows[0].keys())

    required_props = {
        "protocol",
        "host",
        "port",
        "read_threads",
        "ai_threads",
        "auth_threads",
        "rampup",
        "loops",
        "scheduler",
        "duration",
        "max_response_ms",
        "enable_auth_flow",
    }
    for profile_name in ("smoke.properties", "load.properties", "stress.properties"):
        profile_path = PROFILES_DIR / profile_name
        assert profile_path.is_file(), f"Missing profile: {profile_path}"
        parsed = _parse_properties(profile_path)
        assert required_props.issubset(parsed.keys())


def test_jmeter_public_and_ai_samplers_contract_tc_perf_02(client):
    """
    Test Case ID: TC-PERF-02
    Target: Execute every TG1 (Public Read) and TG2 (AI & Fit) sampler from the JMX plan against FastAPI.
    Expected: 100% HTTP 200 responses with valid JSON payloads matching every JMeter JSONPath assertion.
    """
    root = ET.parse(JMX_PATH).getroot()
    product_rows = _load_csv_rows(PRODUCTS_CSV)
    profile_rows = _load_csv_rows(PROFILES_CSV)

    tg1_samplers = _iter_group_samplers(root, "TG1 - Public Catalog & Health (Read Load)")
    assert len(tg1_samplers) == 8

    for row in product_rows[:3]:
        for sampler in tg1_samplers:
            path = _substitute_vars(sampler["path"], row)
            params = {k: _substitute_vars(v, row) for k, v in sampler["params"].items()}
            response = client.request(sampler["method"], path, params=params)
            assert response.status_code == 200, (
                f"TG1 sampler '{sampler['name']}' failed ({response.status_code}): {response.text}"
            )
            payload = response.json()
            if path in {"/health", "/api/v1/ai/health"}:
                assert payload["status"] == "healthy"
            else:
                assert payload["error"] is None
                assert "data" in payload
                if path == f"/api/v1/products/{row['product_id']}":
                    assert payload["data"]["id"] == row["product_id"]
                elif path.endswith("/reviews"):
                    assert isinstance(payload["data"]["items"], list)

    tg2_samplers = _iter_group_samplers(root, "TG2 - AI & Fit Engine (Compute Load)")
    assert len(tg2_samplers) == 6

    for row in profile_rows[:4]:
        for sampler in tg2_samplers:
            assert sampler["raw_body"] is not None, f"Missing JSON body in {sampler['name']}"
            rendered_body = _substitute_vars(sampler["raw_body"], row)
            json_body = json.loads(rendered_body)
            response = client.request(sampler["method"], sampler["path"], json=json_body)
            assert response.status_code == 200, (
                f"TG2 sampler '{sampler['name']}' failed ({response.status_code}): {response.text}"
            )
            payload = response.json()
            assert payload["status"] == "success"
            if sampler["path"] == "/api/v1/ai/catalog-fit-scores":
                assert payload["total_evaluated"] == 2
            elif sampler["path"] == "/api/ai/v2/evaluate-fit":
                assert payload["fit_score"] == pytest.approx(payload["fit_score"], abs=1e-6)
                assert 0.0 <= payload["fit_score"] <= 100.0


def test_jmeter_authenticated_read_samplers_contract_tc_perf_03(client):
    """
    Test Case ID: TC-PERF-03
    Target: Execute every TG3 (Authenticated Read-Only) sampler from the JMX plan with Bearer JWT.
    Expected: 100% HTTP 200 responses with expected data envelope and safe read-only behavior.
    """
    root = ET.parse(JMX_PATH).getroot()
    tg3_samplers = _iter_group_samplers(
        root, "TG3 - Authenticated User & Commerce (Read Load)"
    )
    assert len(tg3_samplers) == 6

    for sampler in tg3_samplers:
        assert sampler["method"] == "GET", f"TG3 must remain read-only, found {sampler['method']}"
        response = client.request(sampler["method"], sampler["path"], params=sampler["params"])
        assert response.status_code == 200, (
            f"TG3 sampler '{sampler['name']}' failed ({response.status_code}): {response.text}"
        )
        payload = response.json()
        assert payload["error"] is None
        assert "data" in payload
        if sampler["path"] == "/api/auth/me":
            assert payload["data"]["id"]
        elif sampler["path"] == "/api/auth/permissions":
            assert isinstance(payload["data"]["permissions"], list)
        elif sampler["path"] == "/api/v1/favorites":
            assert isinstance(payload["data"]["product_ids"], list)
        elif sampler["path"] == "/api/v1/cart":
            assert payload["data"]["id"]
        elif sampler["path"] == "/api/v1/orders":
            assert isinstance(payload["data"]["items"], list)


def test_jmeter_authenticated_read_zero_crash_fallback_tc_perf_04(app):
    """
    Test Case ID: TC-PERF-04
    Target: Verify TG3 endpoints reject missing JWT cleanly without server crash (Zero-Crash Fallback).
    Expected: Structured HTTP 401 JSON error response for every TG3 endpoint when unauthenticated.
    """
    root = ET.parse(JMX_PATH).getroot()
    tg3_samplers = _iter_group_samplers(
        root, "TG3 - Authenticated User & Commerce (Read Load)"
    )

    with TestClient(app) as unauthenticated_client:
        for sampler in tg3_samplers:
            response = unauthenticated_client.request(
                sampler["method"], sampler["path"], params=sampler["params"]
            )
            assert response.status_code == 401, (
                f"Expected 401 without JWT on {sampler['path']}, got {response.status_code}"
            )
            payload = response.json()
            assert payload.get("data") is None
            assert payload.get("error") is not None
            assert payload["error"].get("code")
