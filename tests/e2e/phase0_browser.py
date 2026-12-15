"""Optional real Chromium checks against an isolated Phase 0 test deployment.

Run: python tests/e2e/phase0_browser.py --frontend http://localhost:5174
The API on port 8010 must contain only disposable seed users/products.
Requires playwright and an installed Chrome. Outputs evidence under tmp/.
"""
import argparse
import json
import re
from pathlib import Path
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--frontend", default="http://localhost:5174")
    parser.add_argument("--api", default="http://localhost:8010")
    args = parser.parse_args()
    evidence = Path("tmp/phase0-browser")
    evidence.mkdir(parents=True, exist_ok=True)
    results = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="C:/Program Files/Google/Chrome/Application/chrome.exe", headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(args.frontend + "/")
        page.wait_for_selector(".vfit-products-section")
        assert page.locator(".vfit-products-section").inner_text().count("₫") > 0
        assert page.locator("svg:visible").count() > 0
        page.screenshot(path=str(evidence / "home.png"), full_page=True)
        results.append("TC-P0-WEB-01: home product prices and SVG visible")
        page.goto(args.frontend + "/catalog")
        page.get_by_role("button", name="⊞ Lưới", exact=True).click()
        page.wait_for_selector(".vfit-product-price")
        assert all("₫" in value for value in page.locator(".vfit-product-price").all_text_contents())
        products = page.request.get(args.api + "/api/products").json()["data"]
        for gender, label in [("womenswear", "Nữ (Womenswear)"), ("menswear", "Nam (Menswear)")]:
            page.get_by_role("button", name=re.compile("⚡ Bộ lọc")).click()
            page.get_by_role("radio", name=label, exact=True).check()
            # The drawer applies changes immediately; close via its explicit button.
            page.get_by_role("button", name="Áp dụng", exact=True).click()
            page.wait_for_timeout(200)
            names = page.locator(".vfit-product-name").all_text_contents()
            expected = {product["name"] for product in products if product["gender"] == gender and product["price"] <= 2_000_000}
            assert expected and expected.issubset(set(names)), (gender, names)
            opposite = {product["name"] for product in products if product["gender"] not in {gender, "unisex"}}
            assert not opposite.intersection(names)
            results.append(f"TC-P0-WEB-02-{gender}: correct gender products and prices")
        page.screenshot(path=str(evidence / "catalog.png"), full_page=True)
        page.goto(args.frontend + "/login")
        page.locator('#login-email').fill("admin@tryon.dev")
        page.locator('#login-password').fill("Admin@123456")
        page.get_by_test_id("login-submit-btn").click()
        page.wait_for_function("localStorage.getItem('vfit_auth_token') !== null")
        page.goto(args.frontend + "/admin/overview")
        page.wait_for_timeout(1200)
        assert page.locator("svg:visible").count() > 0
        assert "Admin" in page.locator("body").inner_text() or "quản" in page.locator("body").inner_text().lower()
        page.screenshot(path=str(evidence / "admin.png"), full_page=True)
        results.append("TC-P0-WEB-03: real login and admin SVG render")
        await_result = page.evaluate("""async () => {
          const {tryonApi} = await import('/src/api/tryonApi.ts');
          localStorage.removeItem('vfit_auth_token');
          localStorage.removeItem('vfit_auth_user');
          try { await tryonApi.analyze(new Blob(['invalid']), 170); return false; }
          catch (error) { return error instanceof Error; }
        }""")
        assert await_result is True
        results.append("TC-P0-WEB-04: unauthorized legacy try-on does not return mock success")
        assert errors == [], errors
        browser.close()
    output = {"passed": len(results), "failed": 0, "checks": results}
    (evidence / "results.json").write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(output))


if __name__ == "__main__":
    main()
