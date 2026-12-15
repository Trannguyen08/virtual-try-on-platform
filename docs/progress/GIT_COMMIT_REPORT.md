# Báo cáo chia local commits — 14/12/2026

## 1. Phạm vi và baseline

- Branch trước/sau: `feature/phase-1-ecommerce-core`.
- HEAD ban đầu: `c42a06e653334aea1f4915c3e21d966f0ba0ad64`.
- Index ban đầu rỗng; 33 file modified, 93 file untracked, không có deleted. Các thay đổi phù hợp lịch sử nhiệm vụ Phase 2–5C trong active memory; không xác định thay đổi source độc lập chưa rõ nguồn gốc.
- Snapshot trạng thái, diff stat, HEAD/branch, staged ban đầu và SHA-256 từng file lưu tại `.git/phase5c-local-commit-snapshot/baseline.json`, không chứa nội dung source hay credential. Snapshot này chỉ ở máy local.
- Chỉ stage explicit paths; trước từng commit kiểm tra index, nội dung staged, secret patterns, hash với snapshot và `git diff --cached --check`. Không reset/clean/stash/restore/amend; không bypass hooks. Không sửa source để chia commit.

## 2. Commits và danh sách file

| Order | SHA | Message | Files |
| --- | --- | --- | --- |
| 1 | `073c36308166b4b201a300c0d685a39829bc2faa` | chore(git): ignore generated log and XML output | 1 |
| 2 | `8cb013bf6dc027d8227e460fd0e494f8f99cd294` | feat(database): add commerce lifecycle schema and safe migration fixtures | 14 |
| 3 | `1cb220a1388502141143aa021d542ec1e89e6476` | feat(auth): enforce admin permissions and protect final administrator | 7 |
| 4 | `07af34678ca3b9d4ef80e8c25fb595ee92d4d747` | feat(refunds): add reserved workflow and independent manual evidence | 1 |
| 5 | `ce39e328d831060903692341839563a2d357d235` | feat(commerce): bind voucher checkout and refund APIs to server state | 4 |
| 6 | `b593df20d698c9493acdd46d84ef41cd860bce80` | feat(shipping): add manual tracking and COD reconciliation | 2 |
| 7 | `331917ef9e58a6e971ae4373ebea4a8c8065b8c0` | feat(returns): add item inspection and register lifecycle routes | 3 |
| 8 | `67db969105c4923826d45fccccab30f3df1b1de8` | feat(frontend): add lifecycle API clients and persistent refund intents | 5 |
| 9 | `7af08a05e4542d6aa9a2afb53c874c30d2c1d06d` | feat(frontend): add manual shipment tracking | 2 |
| 10 | `5fcfe4b62e83e388678b04e4f19387fc0fd1bbe1` | feat(frontend): add return request and item inspection UI | 2 |
| 11 | `23c617a568123c1bfae8bd352a9b1b790ffa6b52` | feat(refunds): add customer tracking and permission-aware admin actions | 4 |
| 12 | `2316a553cbf972b1eb92da0f4f9a1ab8f70676c9` | feat(admin): connect commerce lifecycle UI and financial dashboard | 10 |
| 13 | `13766d28c611e177399b8a08420fc3bf509aa028` | test(commerce): cover lifecycle authorization concurrency and browser COD | 10 |
| 14 | `eea2ab05940830039deef0d581fef68bb8b2c149` | fix(test): seed historical money schema without HEAD ORM | 1 |
| 15 | `080ca3b942d228002f16abcdaef57947c9af57bf` | fix(garment): import Any for mesh annotations | 1 |
| 16 | `d9c81025e129324f85a94004f370c44fc9a8962c` | docs(commerce): preserve reviewed audit and acceptance evidence | 25 |
| 17 | See file history / final HEAD | docs(commerce): document architecture policies acceptance and local commits | Architecture, phase reports, policy, commit plan/report |

Commit cuối chứa tài liệu này nên SHA của chính nó không nhúng vào nội dung file. Xác định bằng `git log -1 --format=%H -- docs/progress/GIT_COMMIT_REPORT.md`; tại thời điểm kết thúc nhiệm vụ đây là HEAD sau cùng. Đối chiếu danh sách file đầy đủ theo từng nhóm trong [GIT_COMMIT_PLAN.md](GIT_COMMIT_PLAN.md).

## 3. Dependency và migration order

- `0014 → 0015 vouchers → 0016 shipments → 0017 returns → 0018 inspection → 0019 refund workflow → 0020 evidence`. Giữ nguyên revision/down_revision/depends_on; không chạy migration trên DB chính.
- Models chung và toàn bộ migration chain nằm cùng commit với fixture lịch sử/downgrade isolation để tránh schema/metadata lệch nhau.
- Permission policy và admin guard đi trước guarded API. Refund service đi trước API orders; voucher/order services đi trước shipping/return API. `main.py` mount toàn bộ router sau khi module đã tồn tại.
- Frontend clients đi trước panels; trang admin/customer đi sau tất cả panels. Giữ nguyên các file dùng chung nhiều tính năng như `orders.py`, `AdminPayments.tsx`, `AdminPage.tsx` để tránh chia hunk giả tạo gây thiếu dependency.
- Commit trung gian thêm router chưa mount là bước bổ sung module, không tuyên bố đã hoàn thành luồng UI tại từng commit. Validation đầy đủ áp dụng cho cây source cuối.

## 4. Kiểm thử

| Lệnh / phạm vi mới chạy | Kết quả | Ghi chú |
| --- | --- | --- |
| `npm test -- --run` trong frontend | **50 PASS / 11 files** | Lượt chạy mới, không phải historical |
| `npm run build` trong frontend | **PASS** | TypeScript + Vite; cảnh báo chunk lớn |
| `.venv/Scripts/python.exe -m ruff check . --select=E9,F63,F7,F82` | **PASS** | Không sửa source |
| `pytest tests` qua runner local, lượt SQLite | **551 PASS / 1 FAIL / 10 SKIP** | Runner ép OAuth memory mode khiến test production JWT bị chặn; concurrency cần PostgreSQL bị skip |
| `pytest tests/security/test_phase0.py::test_jwt_fail_fast_tc_p0_04` sau sửa runner Redis | **4 PASS** | Không sửa test hoặc app |
| `pytest tests` với PostgreSQL/Redis cô lập | **559 PASS / 3 FAIL / 0 SKIP** | Runner gọi pytest hai lần trong cùng process, Alembic giữ stdout của lượt trước đã đóng: `I/O operation on closed file` |
| Process mới: `pytest tests/security/test_phase0_migrations.py tests/unit/backend/test_commerce.py::test_legacy_backfill_tc_com_02 tests/redis_money_migration_test.py` | **5 PASS / 0 FAIL / 0 SKIP** | Ba case lỗi stdout chạy lại PASS; thêm drift guard và standalone money migration |

Đối chiếu bằng classname + test name: cả **562 regression case IDs** có kết quả PASS sau targeted rerun; đủ **144/144 case IDs** của suite commerce/migration Phase 5C cũng có kết quả PASS trong các lượt mới, không có case bị thiếu. Đây là coverage tổng hợp qua nhiều lượt, **không phải một full run 562 PASS liên tục**; không cộng các lượt trùng case thành số test duy nhất. Không đổi assertion hoặc skip để đạt PASS. Các lỗi mới trên thuộc runner `.git/`, không phải bản sửa source ứng dụng.

Runner tạo riêng PostgreSQL 16 và Redis 7, chỉ bind loopback, không mount volume thật; schema test dùng database `phase3_local_commit_20261214`. Garment3D dùng mock và SQLite/output tạm riêng; không đọc provider secret từ root env cho module này. Các container test do lượt chạy tạo đã được gỡ sau từng lượt. Không migrate DB chính.

Tóm tắt có thể review trong [summary.json](../../report/local-commit-verification-20261214/summary.json). Log/XML đầy đủ giữ local tại `.git/phase5c-local-commit-snapshot/`, không đưa vào commit; runner không phải một harness CI chính thức.

Evidence Phase 5C là **historical verification**: 562 backend, 144 PostgreSQL/migration, 50 Vitest, build PASS và 16 scenario kết hợp browser/API/DB. Không gọi cả 16 là browser E2E. Không chạy lại browser, Google OAuth live hoặc provider trong nhiệm vụ Git này. Harness A–P chưa được lưu đầy đủ trong repo, nên chưa kết luận CI tái lập được toàn bộ E2E.

## 5. Source integrity và final Git verification

- Các commit 1–16 được đối chiếu `git diff-tree`: file thực tế khớp đúng từng nhóm trong audit staging. Không bỏ sót application source, migration hoặc test thuộc snapshot ban đầu.
- Nội dung source/migration/test không thay đổi do thao tác Git. Cả 509 file trong Phase 5C post-manifest vẫn khớp fingerprint `1a72011000f04e07fd3bc1355088101ecdfcb8fdf7b1ca4b9fb0233ff436d9e8`.
- Ngoại lệ định dạng tài liệu: cached whitespace check phát hiện 9 hard break Markdown dùng hai dấu cách cuối dòng trong `bao-cao-hien-trang-thuong-mai-dien-tu.md`, `PHASE_0_BASELINE.md`, `PHASE_1_COMMERCE.md`, `PHASE_2_ADMIN_RBAC.md`. Chỉ chuyển chúng sang cú pháp backslash tương đương, giữ nội dung hiển thị. Hash trước/sau lưu local trong `formatted-docs.json`; không bỏ qua whitespace check hoặc thay cấu hình Git để né lỗi.
- Commit 17 là documentation/reporting cuối, bao gồm summary mới; SHA chính xác lấy từ file history như mục 2. Không nhúng SHA của chính commit vào file thuộc commit đó.
- Kiểm tra cuối: `git log --oneline -15` (và toàn chuỗi 17 commit), `git status --short`, `git diff --check`; index phải rỗng và tracked working tree sạch. Còn 15 snapshot TXT untracked đã liệt kê, nên toàn working tree không sạch hoàn toàn. Không dùng clean/reset/ignore mới để che chúng.

## 6. Secret/artifact audit và nội dung cố ý không commit

- Không stage `.env`, `.venv`, `node_modules`, DB/dump, model weights, binary outputs hoặc browser recordings. Không force-add file ignored. Không phát hiện ignored source `.py/.ts/.tsx/.sql` cần bổ sung trong backend/frontend/src/tests đã kiểm tra.
- Scan toàn bộ candidate text và staged blobs: private keys, JWT literals, Google API key, credential URL và credential assignment. Không có credential-pattern mới so với HEAD nền. Pattern trong config/example đã tồn tại ở baseline, không phải secret mới được thêm. Scan này có giới hạn, không phải cam kết phát hiện mọi loại secret.
- Các fixture/browser evidence đã chọn dùng dữ liệu synthetic. Không đưa credential/token thật vào backup hay báo cáo; snapshot chỉ lưu path/hash/status.
- `*.log`/`*.xml` là thay đổi ignore đã có theo yêu cầu trước. Có 266 file log/XML đã track từ trước; giữ nguyên, không gỡ khỏi index/lịch sử trong nhiệm vụ này.
- 15 file untracked `report/**/git-status*.txt` và `git-diff-stat*.txt` được giữ trên đĩa, không commit vì là snapshot trạng thái máy. Không tự thêm ignore hoặc xóa chúng. Danh sách chính xác bên dưới.
- `.agents/memory/ACTIVE_CONTEXT.md` cập nhật nhưng vẫn ignored theo quy ước repo. Các log/XML mới và runner/snapshot dưới `.git/` chỉ ở máy local; evidence JSON/Markdown đã review được version control.

- `report/ecommerce-critical-fixes-20261214/git-diff-stat-after.txt`
- `report/ecommerce-critical-fixes-20261214/git-diff-stat-before.txt`
- `report/ecommerce-critical-fixes-20261214/git-status-after.txt`
- `report/ecommerce-critical-fixes-20261214/git-status-before.txt`
- `report/full-workflow-audit-20261214/git-diff-stat.txt`
- `report/full-workflow-audit-20261214/git-status.txt`
- `report/phase5a-return-management/git-status-before.txt`
- `report/phase5b3-refund-acceptance/git-diff-stat-after.txt`
- `report/phase5b3-refund-acceptance/git-diff-stat-before.txt`
- `report/phase5b3-refund-acceptance/git-status-after.txt`
- `report/phase5b3-refund-acceptance/git-status-before.txt`
- `report/phase5c-demo-acceptance/git-diff-stat-after.txt`
- `report/phase5c-demo-acceptance/git-diff-stat-before.txt`
- `report/phase5c-demo-acceptance/git-status-after.txt`
- `report/phase5c-demo-acceptance/git-status-before.txt`

## 7. Trạng thái sẵn sàng push và quyết định

- Local commits lưu toàn bộ source/migration/test và docs thuộc phạm vi; không push, merge, deploy hoặc migrate DB chính.
- Local packaging hoàn thành để review. Trước khi gọi release gate là xanh hoàn toàn, nên chạy full regression một process mới duy nhất bằng runner/CLI được lưu ổn định; kết quả mới ở trên là full run có lỗi harness rồi targeted rerun PASS. Không tự sửa source hoặc tuyên bố có một full run xanh mới. Không yêu cầu xóa/commit snapshot máy để làm sạch working tree. Chưa fetch remote, nên không kết luận remote không có xung đột.
- Cần user ra lệnh riêng trước khi push. Production/financial settlement vẫn NO-GO; completed refund và xác minh giao dịch thật vẫn BLOCKED, không thay đổi bởi việc chia commit.
- Các việc ngoài phạm vi cần quyết định riêng: có quản lý lại 266 log/XML lịch sử hay không, có archive 15 snapshot máy hay không, và lưu harness E2E tái lập trước CI. Không tự thực hiện các việc này.
