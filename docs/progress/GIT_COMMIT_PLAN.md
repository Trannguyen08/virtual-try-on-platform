# Local commit plan - Phase 2 through Phase 5C

Baseline: `feature/phase-1-ecommerce-core` at `c42a06e653334aea1f4915c3e21d966f0ba0ad64`. Initial index empty. Snapshot and SHA-256 manifest stored locally in `.git/phase5c-local-commit-snapshot/baseline.json` (not committed).

No reset/clean/stash/amend/push/merge/deploy. No business source rewrite or live migration. Existing working-tree changes match recorded task phases; no separately staged or unexplained source edits identified.

## Dependency and grouping decisions

All shared SQLAlchemy models and revisions 0015-0020 stay together with migration fixtures. This preserves metadata/schema alignment. RBAC precedes guarded APIs. Refund service precedes orders API. Voucher/shipping/return routers precede main registration. API clients precede components; pages follow all panels. Shared multi-feature files are committed whole because reconstructing historical hunks would risk incorrect atomic boundaries. Intermediate additive routers become reachable in commit 7.

| Order | Conventional Commit | Dependencies | Validation | Risk |
| --- | --- | --- | --- | --- |
| 1 | `chore(git): ignore generated log and XML output` | baseline | git diff --check | Existing tracked artifacts remain tracked |
| 2 | `feat(database): add commerce lifecycle schema and safe migration fixtures` | 1; linear migrations 0014 -> 0015 -> 0016 -> 0017 -> 0018 -> 0019 -> 0020 | migration smoke; historical PG suite | Shared metadata and migration chain kept atomic; no live migration |
| 3 | `feat(auth): enforce admin permissions and protect final administrator` | 2 | admin permission tests; analytics regression | Shared dashboard includes sanitized refund aggregates backed by schema in 2 |
| 4 | `feat(refunds): add reserved workflow and independent manual evidence` | 2-3 | refund workflow regression | No completed or provider transfer; legacy pending_external retained |
| 5 | `feat(commerce): bind voucher checkout and refund APIs to server state` | 2-4 | orders/vouchers/refunds/shipping guards | orders API combines checkout and refunds; keep whole reviewed file to avoid artificial split |
| 6 | `feat(shipping): add manual tracking and COD reconciliation` | 2-3,5 | shipping integration | Router registered in 7; manual carrier only |
| 7 | `feat(returns): add item inspection and register lifecycle routes` | 2-6 | returns and return management integration | Main wiring mounts vouchers/shipping/returns together; no extra business rewrite |
| 8 | `feat(frontend): add lifecycle API clients and persistent refund intents` | 3-7 | Vitest clients and money contract | Clients added before consuming components |
| 9 | `feat(frontend): add manual shipment tracking` | 8 | Vitest ShipmentPanel | Components wired into pages in 12 |
| 10 | `feat(frontend): add return request and item inspection UI` | 8 | Vitest ReturnPanel | Components wired into pages in 12 |
| 11 | `feat(refunds): add customer tracking and permission-aware admin actions` | 8 | Vitest refund components | No completed action; retry preserves intent |
| 12 | `feat(admin): connect commerce lifecycle UI and financial dashboard` | 8-11 | Full frontend Vitest; tsc and Vite build | AdminPayments and CommercePage share multiple panels; kept atomic |
| 13 | `test(commerce): cover lifecycle authorization concurrency and browser COD` | 2-7 | Targeted backend tests; historical PG and browser evidence | New tests require fully mounted routes |
| 14 | `fix(test): seed historical money schema without HEAD ORM` | 2 | Historical migration test in Phase 5C PG suite | No assertion removed; historical DDL-compatible raw SQL |
| 15 | `fix(garment): import Any for mesh annotations` | baseline | CI Ruff selection | Import only; no mesh logic changed |
| 16 | `docs(commerce): preserve reviewed audit and acceptance evidence` | 2-15 | Evidence XML/hash cross-check | Only reviewed Markdown and JSON; no log/XML or machine status/stat text |
| 17 | `docs(commerce): document architecture policies acceptance and local commits` | all previous commits | git diff --check; source manifest comparison | Documentation includes historical results and explicit financial NO-GO |

## 1. chore(git): ignore generated log and XML output

- `.gitignore`

## 2. feat(database): add commerce lifecycle schema and safe migration fixtures

- `backend/db/models.py`
- `backend/db/migrations/versions/20261213_0015_vouchers.py`
- `backend/db/migrations/versions/20261213_0016_shipments.py`
- `backend/db/migrations/versions/20261213_0017_returns.py`
- `backend/db/migrations/versions/20261214_0018_return_inspection.py`
- `backend/db/migrations/versions/20261214_0019_refund_workflow.py`
- `backend/db/migrations/versions/20261214_0020_refund_evidence.py`
- `.env.example`
- `backend/core/config.py`
- `tests/security/test_phase0_migrations.py`
- `tests/migration_helpers.py`
- `tests/integration/test_orders.py`
- `tests/integration/test_payment_attempts.py`
- `tests/conftest.py`

## 3. feat(auth): enforce admin permissions and protect final administrator

- `backend/core/permissions.py`
- `backend/api/dependencies.py`
- `backend/api/auth.py`
- `backend/services/admin_guard.py`
- `backend/services/auth_service.py`
- `backend/api/admin_dashboard.py`
- `backend/api/commerce.py`

## 4. feat(refunds): add reserved workflow and independent manual evidence

- `backend/services/refunds.py`

## 5. feat(commerce): bind voucher checkout and refund APIs to server state

- `backend/services/vouchers.py`
- `backend/api/vouchers.py`
- `backend/services/orders.py`
- `backend/api/orders.py`

## 6. feat(shipping): add manual tracking and COD reconciliation

- `backend/services/shipping.py`
- `backend/api/shipping.py`

## 7. feat(returns): add item inspection and register lifecycle routes

- `backend/services/returns.py`
- `backend/api/returns.py`
- `backend/main.py`

## 8. feat(frontend): add lifecycle API clients and persistent refund intents

- `frontend/src/api/adminApi.ts`
- `frontend/src/api/ordersApi.ts`
- `frontend/src/api/paymentsApi.ts`
- `frontend/src/api/commerceClients.test.ts`
- `frontend/src/services/adminRefundIntent.ts`

## 9. feat(frontend): add manual shipment tracking

- `frontend/src/components/commerce/ShipmentPanel.tsx`
- `frontend/src/components/commerce/ShipmentPanel.test.tsx`

## 10. feat(frontend): add return request and item inspection UI

- `frontend/src/components/commerce/ReturnPanel.tsx`
- `frontend/src/components/commerce/ReturnPanel.test.tsx`

## 11. feat(refunds): add customer tracking and permission-aware admin actions

- `frontend/src/components/commerce/AdminRefundActions.test.tsx`
- `frontend/src/components/commerce/AdminRefundActions.tsx`
- `frontend/src/components/commerce/CustomerRefunds.test.tsx`
- `frontend/src/components/commerce/CustomerRefunds.tsx`

## 12. feat(admin): connect commerce lifecycle UI and financial dashboard

- `frontend/src/pages/admin/AdminInventory.tsx`
- `frontend/src/pages/admin/AdminJobs.tsx`
- `frontend/src/pages/admin/AdminPage.tsx`
- `frontend/src/pages/admin/AdminPayments.test.tsx`
- `frontend/src/pages/admin/AdminPayments.tsx`
- `frontend/src/pages/admin/AdminProducts.tsx`
- `frontend/src/pages/commerce/CommercePage.test.tsx`
- `frontend/src/pages/commerce/CommercePage.tsx`
- `frontend/src/pages/admin/adminPermissions.test.ts`
- `frontend/src/pages/admin/adminPermissions.ts`

## 13. test(commerce): cover lifecycle authorization concurrency and browser COD

- `tests/integration/test_order_hardening.py`
- `tests/integration/test_refund_requests.py`
- `tests/e2e/phase1_commerce_browser.py`
- `tests/integration/test_admin_rbac_concurrency.py`
- `tests/integration/test_refund_workflow.py`
- `tests/integration/test_return_management.py`
- `tests/integration/test_returns.py`
- `tests/integration/test_shipping.py`
- `tests/integration/test_vouchers.py`
- `tests/unit/backend/test_admin_permissions.py`

## 14. fix(test): seed historical money schema without HEAD ORM

- `tests/redis_money_migration_test.py`

## 15. fix(garment): import Any for mesh annotations

- `garment/mesh/mesh_generator.py`

## 16. docs(commerce): preserve reviewed audit and acceptance evidence

- `report/ecommerce-critical-fixes-20261214/baseline-manifest.json`
- `report/ecommerce-critical-fixes-20261214/browser-e2e.md`
- `report/ecommerce-critical-fixes-20261214/browser-voucher.md`
- `report/ecommerce-critical-fixes-20261214/source-manifest.json`
- `report/ecommerce-critical-fixes-20261214/source-verification.json`
- `report/full-workflow-audit-20261214/api-inventory.json`
- `report/full-workflow-audit-20261214/browser-e2e.md`
- `report/full-workflow-audit-20261214/browser-voucher.md`
- `report/full-workflow-audit-20261214/reproductions.json`
- `report/full-workflow-audit-20261214/return-scenarios.json`
- `report/full-workflow-audit-20261214/source-manifest.json`
- `report/full-workflow-audit-20261214/source-verification.json`
- `report/phase0-baseline/browser-ui.md`
- `report/phase1-commerce/browser-e2e-attempt1.md`
- `report/phase1-commerce/browser-e2e.md`
- `report/phase2-admin-rbac/browser-cod-final.md`
- `report/phase2-admin-rbac/browser-cod.md`
- `report/phase5a-return-management/baseline-manifest.json`
- `report/phase5b3-refund-acceptance/baseline-source-manifest.json`
- `report/phase5b3-refund-acceptance/part5-browser-e2e-evidence.json`
- `report/phase5b3-refund-acceptance/source-verification.json`
- `report/phase5c-demo-acceptance/baseline-manifest.json`
- `report/phase5c-demo-acceptance/part4-full-commerce-e2e.json`
- `report/phase5c-demo-acceptance/post-manifest.json`
- `report/phase5c-demo-acceptance/source-verification.json`

## 17. docs(commerce): document architecture policies acceptance and local commits

- `docs/AI_PROJECT_CONTEXT.md`
- `docs/PROJECT_COMPREHENSIVE_SUMMARY.md`
- `docs/audit/ECOMMERCE_FULL_WORKFLOW_AUDIT.md`
- `docs/bao-cao-hien-trang-thuong-mai-dien-tu.md`
- `docs/policy/DEMO_COMMERCE_RETURN_REFUND_POLICY.md`
- `docs/progress/ECOMMERCE_CRITICAL_FIXES.md`
- `docs/progress/PHASE_0_BASELINE.md`
- `docs/progress/PHASE_1_COMMERCE.md`
- `docs/progress/PHASE_1_FINAL_REVIEW.md`
- `docs/progress/PHASE_2_ADMIN_RBAC.md`
- `docs/progress/PHASE_3_CUSTOMER.md`
- `docs/progress/PHASE_4A_SHIPPING.md`
- `docs/progress/PHASE_4B_RETURNS.md`
- `docs/progress/PHASE_5A_RETURN_MANAGEMENT.md`
- `docs/progress/PHASE_5B_1_REFUND_EVIDENCE.md`
- `docs/progress/PHASE_5B_2_REFUND_UI.md`
- `docs/progress/PHASE_5B_3_REFUND_ACCEPTANCE.md`
- `docs/progress/PHASE_5B_REFUND_MANAGEMENT.md`
- `docs/progress/PHASE_5C_DEMO_ACCEPTANCE.md`
- `docs/progress/GIT_COMMIT_PLAN.md`
- `docs/progress/GIT_COMMIT_REPORT.md`

## Exclusions and audit

- Ignored .env, virtualenv, node_modules, weights, DBs, local agent memory and generated log/XML remain local. No force-add. Existing tracked log/XML are preserved, not removed retroactively.
- Untracked report git-status/git-diff-stat text is machine snapshot material; preserved locally and intentionally excluded. JSON SHA-256 manifests and synthetic browser summaries are included.
- Credential-pattern hits in existing config/example defaults are unchanged from baseline HEAD; no new credential literals detected in changed files. Automated scans are not a guarantee of absence.
- Phase 5C evidence is historical verification: backend 562, PG/migrations 144, Vitest 50; browser/API/DB scenarios 16. New test runs are reported separately.

## Final verification evidence

- Final documentation commit also includes `report/local-commit-verification-20261214/summary.json`: sanitized results from this task.
- Initial backend run exposed a runner configuration mismatch (OAuth memory store versus the production configuration test). Fix only the local runner and validate the configuration test before repeating regression with isolated PostgreSQL/Redis. Preserve both results; do not classify this as an application source fix.
