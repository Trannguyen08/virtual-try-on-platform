"""Unit tests for Wave 2 server-side refit cache key determinism and 3-layer payload schema."""
from __future__ import annotations

import pytest

from backend.api.body_builder import ClothingParameters
from backend.services.blender_body import BlenderBodyJobs


def test_refit_cache_key_deterministic_and_layer_sensitive_tc_be_31():
    """
    Test Case ID: TC-BE-31
    Target: Server-side refit cache key is deterministic for identical requests and invalidates
            when product, color, underlayer, or secondary_underlayer changes.
    """
    base_params = {
        "garment_id": "studio-jacket-denim",
        "product_id": "studio-jacket-denim",
        "category": "jacket",
        "template_size": "M",
        "color_hex": "#2563eb",
        "underlayer": {"product_id": "studio-tshirt-regular-crew", "size": "M"},
        "secondary_underlayer": {"product_id": "studio-pants-straight", "size": "M"},
    }
    k1 = BlenderBodyJobs._refit_cache_key("0" * 32, base_params)
    k2 = BlenderBodyJobs._refit_cache_key("0" * 32, dict(base_params))
    assert k1 is not None and k1 == k2

    # Different secondary_underlayer (trousers under inner top + outerwear) must produce a distinct key
    changed_pants = dict(
        base_params,
        secondary_underlayer={"product_id": "studio-pants-wide-leg", "size": "M"},
    )
    k3 = BlenderBodyJobs._refit_cache_key("0" * 32, changed_pants)
    assert k3 != k1

    # Different color_hex must invalidate cache
    changed_color = dict(base_params, color_hex="#111827")
    assert BlenderBodyJobs._refit_cache_key("0" * 32, changed_color) != k1

    # Missing source_id returns None (never caches unanchored jobs)
    assert BlenderBodyJobs._refit_cache_key(None, base_params) is None


def test_clothing_parameters_accepts_three_layer_payload_tc_be_32():
    """
    Test Case ID: TC-BE-32
    Target: ClothingParameters schema accepts underlayer + secondary_underlayer for 3-layer outfits.
    """
    body_id = "a" * 32
    payload = ClothingParameters(
        body_job_id=body_id,
        category="jacket",
        garment_id="studio-jacket-hoodie",
        product_id="studio-jacket-hoodie",
        size="L",
        color_hex="#1e293b",
        underlayer_product_id="studio-tshirt-regular-crew",
        underlayer_size="M",
        secondary_underlayer_product_id="studio-pants-cargo",
        secondary_underlayer_size="M",
    )
    assert payload.underlayer_product_id == "studio-tshirt-regular-crew"
    assert payload.secondary_underlayer_product_id == "studio-pants-cargo"
    assert payload.secondary_underlayer_size == "M"
