# Phase 0 — báo cáo sửa lỗi và nghiệm thu

Ngày thực hiện: **2026-12-10 (Asia/Bangkok)**. Trạng thái: **PARTIALLY COMPLETED**.

## Cập nhật hiện tại — Phase 0.1 (2026-12-10)

**330/330 test pytest đạt, 0 failed, 0 skipped.** Chín ca baseline từng lỗi tại `f63005d` đều đã đạt; thêm 26 ca kiểm tra mà không nới tolerance, bỏ assert hoặc skip. Frontend TypeScript/Vite build đạt. Trạng thái tổng vẫn **PARTIALLY COMPLETED** vì CatVTON thật, OAuth thật và căn khung/overlay AR đầy đủ chưa được nghiệm thu.

### 1. Backup đã được kiểm chứng

- Đã copy `/tmp/phase0-pre-upgrade-20261210.dump` ra host tại `C:\Users\DELL G\.codex\backups\virtual-try-on-platform\phase0-pre-upgrade-20261210.dump`, ngoài repository và container. ACL của file chỉ cấp quyền cho tài khoản Windows hiện tại và SYSTEM; không đưa dump vào Git.
- Dung lượng **43.490 byte**; SHA-256 cả bản container và bản host: `90f749e002cf65233d9d99652851474323d76b848d40b2894168da6f26dc7641`.
- `pg_restore --list` đọc được archive. Copy ngược **bản host** vào file container riêng rồi restore bằng `pg_restore --exit-on-error` vào **`phase01_backup_verify`**, không ghi đè database đang dùng.
- Restore đầy đủ 12 bảng: users=1, products=21, bodies=11, assets=36, image_tryon_jobs=11, refresh_tokens=2, auth_audit_logs=1; các bảng còn lại và revision cũ cũng hiện diện.
- Upgrade và `alembic check` được chạy có chủ đích trên bản restore và staging sạch. Digest toàn bộ row users/products trước–sau upgrade bản restore giữ nguyên, khớp database đang dùng. Database đang dùng chỉ kiểm tra đọc/schema, không chạy migration trong Phase 0.1, vẫn 1 user/21 products.
- [Evidence backup/DB](phase01-evidence/backup-database.json), [log Alembic/PostgreSQL](phase01-evidence/database-validation.log). Database restore/staging dùng một lần được dọn sau kiểm tra; file backup host được giữ.

### 2. Các sửa lỗi Phase 0.1

| Phần | Nguyên nhân được xác minh | Thay đổi và kết quả |
|---|---|---|
| MPFB archive | Validator cũ đã chặn backslash, nhưng fixture `ZipInfo` trên Windows đổi backslash sang slash ngay lúc tạo ZIP; chưa có giới hạn từng file hoặc chặn đầy đủ special entries | `garment/mpfb/setup.py` kiểm tra tên ZIP gốc trên cả hai hệ điều hành; chặn absolute/drive/UNC/traversal/backslash/ADS/reserved names/link/reparse/special/encrypted entry; tối đa 5.000 entry, 64 MiB/file, 256 MiB tổng; validate trước lọc asset; giải nén có giới hạn vào staging, kiểm CRC/conflict rồi mới publish, không ghi đè chỉnh sửa. `remote_pack.py` dùng cùng validator trước đọc selected entries. Fixture tạo raw ZIP name thật; thêm test attacks, special types, bomb limits, link, CRC và file hợp lệ |
| Chatbot | Mọi câu hỏi khi thiếu Gemini đều đi vào bộ quy tắc thời trang, kể cả câu hỏi giải toán không có context | `ai/chatbot/stylist_agent.py` trả `source=ai_unavailable` và thông báo tạm thời cho câu hỏi ngoài khả năng local; giữ rule_based_fallback cho context/câu hỏi thời trang. Test thiếu key và provider timeout đạt; không giả source AI thành công |
| Cổ áo/openings | Vùng cổ được tính theo pixel vai cao nhất nên nằm phía trên đường cổ thực trong mask | `garment/reconstruction/mesh_builder.py` lấy thêm đường bắt đầu silhouette ở cột giữa để xác định cổ; TC-GARMENT-01 có neck opening thật, không chỉ thêm nhãn metadata |
| Metadata segmentation | Secondary garments đã bị bước color pruning loại trước connected-components, nên bộ đếm sau cùng báo không có multi-entity | `segmentation.py` ghi nhận các component bị pruning đủ diện tích vào discarded count; TC-GARMENT-04/05/07 đạt; thêm negative case một garment không tự nhận multi-entity. Không thay format metadata |
| Landmark/back texture tests | Test còn đọc landmark như mảng cũ, trong khi contract và consumer dùng object `image_px`; test back texture thiếu cả `trimesh` lẫn `numpy` | `test_local_pipeline.py` dùng đúng trường `image_px`, bổ sung import; giữ nguyên assert về tọa độ, sleeve, chiều dài và variance texture. TC-GARMENT-08/13 đạt, không đổi dữ liệu output để chiều theo test |
| Eo quần | Tại 98% chiều cao, mặt cắt đi qua đoạn transition từ waist sang hip; không phải lỗi cm/m hoặc trục Y | `garment/mesh/pants_generator.py` tạo waistband 3 cm có chu vi ổn định và ring ở biên để triangle interpolation không làm nở cạp. Đo mới **79,8985 cm** so với mục tiêu 80 cm, sai lệch khoảng 0,1015 cm; tolerance cũ <=1 cm giữ nguyên. Thêm kiểm tra ring cho eo 68/80/100 cm bằng `pytest.approx` |
| Lỗi mới khi chạy PostgreSQL thật | Psycopg trả `rowcount=-1`, làm startup báo inserted=-21 dù dữ liệu vẫn đúng | `backend/db/seed_products.py` đếm ID trả về từ `INSERT ... DO NOTHING RETURNING id`; staging PostgreSQL seed lặp trả inserted=0/updated=0/total=21; insert-only semantics và dữ liệu giữ nguyên |
| Lỗi mới khi đo GLB Blender thật | MPFB đã tạo rig/bind transform cho human có scale, script lại copy scale/location của human lên rig cha | `body/estimation/blender_body.py` bỏ phép nhân transform trùng. Trước sửa GLB cao 1,781086 m với input 170 cm; probe bỏ thao tác trùng và API sau sửa đều xuất **1,70000005 m**. Không sửa macro/morph hoặc thuật toán dựng body. Script nghiệm thu thật có assert sai số <=0,5 cm |

File test thêm: `tests/unit/garment/test_phase01_archive.py`, `test_phase01_geometry.py`, test provider error trong `tests/unit/ai/test_chatbot.py`; script thực tế `tests/e2e/phase01_blender.py`, `phase01_ar.py`. Không sửa lại các nhóm Phase 0 khác khi không có lỗi mới.

### 3. Công nghệ thật trên staging

Staging sử dụng **PostgreSQL `phase01_staging` mới**, storage/job folders riêng trong `tmp/phase01-staging`, API port 8011 và frontend 5175; không dùng database/storage đang phục vụ dữ liệu người dùng.

| Luồng | Kết quả thực tế | Trạng thái |
|---|---|---|
| Blender/MPFB | Blender **5.2.1 LTS** + MPFB cài trên máy dựng body từ input synthetic 170 cm/65 kg; GLB **933.480 byte**, **26.756 tam giác**, cao 1,70000005 m. Owner tải được; anonymous 401, user khác 404. Restart backend mất RAM job rồi GET/tải lại thành công, SHA-256 không đổi | **PASS** cho dựng/export/height/asset/restart/auth đã thử; không suy rộng thành độ chính xác mọi số đo cơ thể |
| Camera + MediaPipe | Chrome dùng camera thật, không fake stream: **20 frames, 20 lần có đủ 33 landmarks**, model MediaPipe khởi tạo thật. Không lưu ảnh/video camera | **PASS** camera/tracker |
| AR controls/error | Đổi garment, chuyển chỉ áo/áo+quần và tắt camera đạt; nhánh `NotFoundError` được kiểm tra bằng mô phỏng rõ ràng. Trong probe UI, **alignment_locked=false** | **PARTIAL**: chưa chứng minh đã khóa khung và render overlay mặc đồ chuẩn trên người; cần người vận hành căn tư thế để nghiệm thu tiếp |
| CatVTON | `nvidia-smi` thấy RTX 3060 Laptop GPU 6.144 MiB; thiếu `torch`, `diffusers`, `accelerate`, source `external/CatVTON/model/pipeline.py` và chưa có pipeline weights khả dụng. Request có auth + ảnh PNG hợp lệ trả **503 / AI_VTON_NOT_READY** | **BLOCKED** inference/model init/kết quả thật; OOM/timeout/concurrency chỉ đạt các test fault injection và OS lock, không gọi là kiểm tra inference GPU thật |
| Google OAuth | Người dùng trả lời chưa thể đăng nhập tài khoản test thật, yêu cầu ghi BLOCKED. Không lấy mật khẩu/token hoặc tự thao tác tài khoản | **BLOCKED** callback thực tế; state/redirect/error tests giả lập trong regression vẫn đạt |

[Blender sau sửa](phase01-evidence/blender-real.json), [đo trước sửa rig](phase01-evidence/blender-before-rig-fix.json), [AR thật](phase01-evidence/ar-real.json), [CatVTON blocker](phase01-evidence/catvton.json). Các ID/checksum trong evidence là job synthetic staging, không chứa credentials hoặc dữ liệu người dùng. Không commit GLB, `.blend`, weights, camera frames hoặc backup.

### 4. Regression và lệnh đã chạy

| Nhóm pytest | Tổng | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Unit toàn dự án | 280 | 280 | 0 | 0 |
| Integration | 18 | 18 | 0 | 0 |
| Security | 28 | 28 | 0 | 0 |
| Migration tự động | 3 | 3 | 0 | 0 |
| HTTP mock E2E | 1 | 1 | 0 | 0 |
| **Tổng** | **330** | **330** | **0** | **0** |

- [Regression XML](phase01-evidence/regression.xml), [log](phase01-evidence/regression.log). So với Phase 0: 304 ca (295 pass/9 fail) → 330 ca (330 pass); không xóa/skip test. Đối chiếu baseline `f63005d` dùng [evidence trước đó](phase0-evidence/phase0-baseline.xml): đúng chín ca từng thất bại nay đạt.
- [Frontend build/TypeScript](phase01-evidence/frontend-build.log) đạt; còn warning bundle >500 kB và deprecation Starlette/httpx. Không có lint config hoặc Vitest unit suite mới; các kiểm tra browser thực tế được ghi riêng, không cộng vào pytest.
- Database migration tự động chạy trên DB tạm; PostgreSQL staging sạch và bản restore `upgrade/check` đạt, live `current/check` đạt, không đổi revision/data production trong đợt này.

Các lệnh chính (probe staging cần setup dùng một lần tương ứng; không đổi URL sang database thật):

```powershell
docker cp virtual-try-on-platform-postgres-1:/tmp/phase0-pre-upgrade-20261210.dump "C:\Users\DELL G\.codex\backups\virtual-try-on-platform\phase0-pre-upgrade-20261210.dump"
Get-FileHash -Algorithm SHA256 -LiteralPath "C:\Users\DELL G\.codex\backups\virtual-try-on-platform\phase0-pre-upgrade-20261210.dump"
docker exec virtual-try-on-platform-postgres-1 pg_restore --exit-on-error -U tryon -d phase01_backup_verify /tmp/phase01-host-verified.dump
.\.venv\Scripts\python.exe -m pytest tests/unit tests/integration tests/security tests/e2e -q --tb=short --junitxml=docs/report/phase01-evidence/regression.xml
npm --prefix frontend run build
.\.venv\Scripts\python.exe -m tests.e2e.phase01_blender
# Restart API staging, rồi:
.\.venv\Scripts\python.exe -m tests.e2e.phase01_blender --recover
.\.venv\Scripts\python.exe tests/e2e/phase01_ar.py
```

Ngoài ra đã chạy `pg_restore --list`, `createdb`, kiểm tra SHA-256 container/host, ACL file host, `nvidia-smi`, API CatVTON readiness/valid-image request, Blender probe có/không duplicate rig transforms, Alembic connection-scoped upgrade/check trên staging/restore, live read-only current/check và so sánh row digest. Không in token/URL database có mật khẩu vào evidence.

### 5. Tiêu chí Phase 0.1 hiện tại

| Tiêu chí | Nghiệm thu |
|---|---|
| Backup ra ngoài container + restore thật | **Đạt** |
| MPFB archive traversal Windows/Linux, links/bomb limits | **Đạt kiểm tra portable trên Windows**; chưa chạy một OS Linux riêng, validator kiểm cả hai quy ước đường dẫn |
| Chatbot fallback | **Đạt** |
| Garment reconstruction / contract / texture | **Đạt các ca đã yêu cầu** |
| Pants measurement đúng đơn vị/hình học | **Đạt**, không nới tolerance |
| Blender/MPFB thật | **Đạt phạm vi staging nêu trên** |
| CatVTON GPU thật | **BLOCKED** runtime/source/weights chưa sẵn sàng |
| Webcam AR thật | **PARTIAL**, camera/tracker/control đạt; alignment/overlay trên người chưa nghiệm thu |
| Google OAuth thật | **BLOCKED** theo phản hồi người dùng |
| Không regression mới | **Đạt 330/330 tests hiện có và mới** |
| DB/migration không mất dữ liệu | **Đạt** digest/count; không migration live ở Phase 0.1 |
| Frontend build | **Đạt** |

Để chuyển **COMPLETED**: chuẩn bị runtime/source/weights CatVTON phù hợp GPU và kiểm thử inference/OOM/timeout/concurrency thật; người vận hành căn khung AR để xác nhận overlay; người dùng đăng nhập Google test để nghiệm thu callback. Không thay ba phần này bằng mock hoặc tuyên bố thành công dựa trên unit tests.

---

## Hồ sơ Phase 0 trước Phase 0.1 — lưu để đối chiếu

Các số liệu và tồn đọng phía dưới phản ánh đợt trước; **trạng thái hiện tại lấy từ phần Phase 0.1 ở trên**.

Nhánh: `fix/phase-0-security-stability`. Commit lưu source trước sửa: **`f63005d`**. Không push hoặc merge. Thay đổi giao diện có sẵn được giữ nguyên trong mốc source; snapshot thêm tài liệu khảo sát chưa được theo dõi trước đó.

Commit triển khai: **`fd4f608`**. XML evidence chỉ chuẩn hóa khoảng trắng cuối dòng để qua kiểm tra whitespace; không thay kết quả, số test hoặc thông báo lỗi.

## A. Tổng quan

- **14 nhóm lỗi Phase 0 được xác nhận và sửa** trong bảng B; không còn nhóm lỗi triển khai chưa sửa trong bảng này.
- **1 nhận định cũ không còn đúng:** năm bảng auth đã có migration `20261207_0003`, không tạo lại migration trùng. `products` thực sự chưa được quản lý.
- **9 test ngoài phạm vi các task Phase 0 vẫn thất bại**, đều tái hiện tại `f63005d`; đây không phải 9 regression mới. Không xóa/skip hoặc sửa ngưỡng test để làm xanh suite.
- Chưa nghiệm thu inference CatVTON trên GPU thật, xuất body bằng Blender/MPFB thật, webcam và OAuth với tài khoản Google thật. Test lỗi/concurrency, integration HTTP và OAuth bằng verifier giả đã chạy.
- Quyết định tương thích: quyền sở hữu dùng bảng `resource_owners(resource_type, resource_id, user_id)` liên kết tài nguyên bằng loại và ID, thay vì sửa contract JSON hoặc thêm cột khác nhau vào hai database và job file. `user_id` có FK tới `users.id`, có index; việc xác minh nằm tại backend trước đọc/sửa/chạy tác vụ. Dữ liệu cũ không có registry không được tự nhận quyền.

## B. Chi tiết thay đổi

Mỗi dòng là một nhóm lỗi được tính trong tổng 14 nhóm ở trên.

| ID / task | Mức độ | Nguyên nhân xác nhận / file chính | Xử lý và kết quả | Luồng chịu ảnh hưởng |
|---|---|---|---|---|
| P0-01 / 0.1 | High | `ai/api/router.py`: slug ghép đường dẫn cache, request remote theo redirect, đọc không giới hạn trong async | Tách `ai/api/sprites.py`: allowlist slug/frame/domain; resolve và containment; DNS chỉ public; kết nối IP đã kiểm tra, TLS xác minh hostname; từ chối redirect; timeout/bounded bytes/PNG; chạy I/O qua thread. Không nhận URL tùy ý hoặc cache đường dẫn do client tạo | Mascot sprite, cả hai prefix AI |
| P0-02 / 0.2 | High | `backend/api/ar_vton.py`: không auth/rate/validate/concurrency | JWT; giới hạn rate; đọc tối đa limit+1; PIL kiểm tra nội dung, decode, byte/pixel/dimension; `gpu_guard.py` dùng khóa OS liên process, lỗi busy/OOM/timeout có mã. Request timeout giữ khóa đến khi thread kết thúc, không trả thành công giả | CatVTON, upload người/áo/mask |
| P0-03 / 0.3 | High | Body builder, image jobs, assets, Garment3D và legacy jobs thiếu kiểm tra chủ sở hữu | Registry bền vững, kiểm tra user trước lookup/modify/download; user khác/legacy không có chủ nhận 404; chưa đăng nhập nhận 401. Các asset fixture allowlist dùng chung vẫn public. Frontend gửi Bearer; asset GET hỗ trợ HttpOnly access cookie có expiry/revocation/user-active check, không dùng cookie để cấp quyền ghi. API lỗi quyền trong legacy try-on không biến thành mock thành công | Body, try-on, viewer, history, download, Garment3D |
| P0-04 / 0.4 | High | `backend/core/config.py`: production cho JWT dev/default | Production fail fast với default, placeholder `.env.example`, rỗng hoặc <32 ký tự; development giữ cấu hình riêng; không thay secret đang dùng | Startup/Auth |
| P0-05 / 0.5 | High | `rate_limit.py`: tin mọi `X-Forwarded-For` | Chỉ tin peer trong CIDR cấu hình; duyệt chain từ phải qua trái đến hop không tin cậy; IP header sai quay về peer | Auth và API nặng |
| P0-06 / 0.5 | Medium | Bucket limiter không được thu hồi nếu không truy cập lại | Dọn TTL mỗi lượt kiểm tra, giới hạn tối đa 10.000 bucket, bảo toàn thread lock/window/retry semantics | Auth, RAM backend |
| P0-07 / 0.6A | Medium | Hai `POST /evaluate-fit` trong router | Giữ implementation đầu mà FastAPI vốn dispatch; xóa implementation thứ hai bị che khuất. Implementation thứ hai còn dùng sai nesting `recommendation`; không đưa nó vào đường chạy. Size recommendation khác giữ nguyên | AI fit và size |
| P0-08 / 0.6B | Medium | `blender_body.py`: disk recovery trả `/jobs/{id}/asset` không tồn tại | Trả `/api/body-builder/assets/{id}.glb`; test khôi phục và tải binary qua endpoint có auth | Poll sau restart, viewer |
| P0-09 / 0.6C | Medium | `main.py`: `%d` nhận dict từ `seed_products()` | `%s` ghi đúng dict thống kê inserted/updated/total; startup dùng schema đã migrate | Startup |
| P0-10 / 0.7A | Medium | `CatalogPage.tsx`: radio male/female khác backend menswear/womenswear | Radio sử dụng đúng giá trị contract, không sửa dữ liệu sản phẩm | Filter Nam/Nữ |
| P0-11 / 0.7B | Medium | Catalog và `components/home/FeaturedProductsSection.tsx` thay giá bằng fittingMode | Luôn render giá `vi-VN` + ₫, độc lập chế độ thử đồ | Trang chủ/Catalog |
| P0-12 / 0.7C | Medium | `layout.css`: ẩn mọi SVG và nhiều class icon toàn cục | Bỏ các override ẩn; icon Header/Catalog/Admin được kiểm tra trong Chrome | UI các trang |
| P0-13 / 0.8 | High về vận hành | `products` thiếu migration; startup/seed auth CLI dùng create_all; auth tables hiện hữu nhưng revision còn 0002 | Migration 0005; kiểm tra schema lúc startup, không tự tạo bảng. Auth migrations tiếp nhận bảng cũ chỉ sau kiểm tra columns/type/length/nullability/PK/FK/unique/check/index; sai schema thì dừng. Bỏ unique email dư thừa so với ORM | Deploy, DB, Auth, catalog |
| P0-14 / 0.9 | High về dữ liệu | Seed cập nhật mọi trường và bật lại is_active | Atomic INSERT ON CONFLICT DO NOTHING theo PK cho PostgreSQL/SQLite; không ghi đè hoặc xóa sản phẩm hiện hữu; chạy lại/concurrent startup không tạo trùng | Admin product edits, startup |

Các file liên quan khác: `backend/api/ownership.py`, `backend/db/schema.py`, `backend/services/safe_image.py`, `backend/db/models.py`, `backend/api/auth.py`, `backend/api/dependencies.py`, `backend/garment3d/app.py`, các API clients/viewers frontend và các test được cập nhật theo contract auth mới. Không đổi đơn vị cm/m, hệ trục Y-up/+Z, thuật toán garment/cloth hoặc chế độ provider.

## C. Database

Migration mới: **`backend/db/migrations/versions/20261210_0005_phase0.py`** sau `20261207_0004`.

- Tạo hoặc tiếp nhận `products`, quản lý 2 index sản phẩm; tạo `resource_owners` và index/FK user.
- Năm bảng auth tiếp tục được quản lý qua revision 0003 hiện hữu; revision 0004 tiếp nhận cột body profile đã có sau kiểm tra kiểu/nullability.
- PostgreSQL sạch `phase0_clean_20261210`: upgrade/current/heads/check đạt; 0 user/0 product; downgrade về 0004 rồi upgrade lại đạt.
- PostgreSQL bản sao `phase0_existing_20261210`: cùng các kiểm tra đạt; giữ 1 user/21 products.
- Bản sao bổ sung `phase0_adoption_verify_20261210`: xác nhận lại kiểm tra adoption cuối cùng đạt; giữ 1 user/21 products.
- **Database đang dùng `tryon` đã nâng từ `20261018_0002` lên `20261210_0005 (head)`**; `alembic check`: `No new upgrade operations detected.` So sánh count và digest toàn bộ row users/products trước–sau trong cùng transaction: **giữ nguyên, 1 user/21 products**.
- Backup PostgreSQL custom-format trước nâng cấp giữ trong container `virtual-try-on-platform-postgres-1`: `/tmp/phase0-pre-upgrade-20261210.dump`; bản trước khảo sát `/tmp/phase0-before.dump`. Không commit dump có thông tin cá nhân/credentials.
- Downgrade 0005 chỉ bỏ ownership, **giữ products** để tránh xóa dữ liệu thương mại. Mất registry làm dữ liệu riêng tư không truy cập được; vì vậy không dùng downgrade để khôi phục quyền truy cập. Rollback ứng dụng và restore backup cần kế hoạch riêng; không chạy downgrade các auth migration trên dữ liệu đang dùng.
- Garment3D giữ SQLite riêng hiện hữu. Registry quyền nằm ở database auth chính, hoạt động cả khi mount và standalone; không gán chủ cho record Garment3D cũ.

## D. Kiểm thử và bằng chứng

Số liệu lấy từ XML/log thực tế, không tính test placeholder không có hàm kiểm thử. Chạy ngày 2026-12-10. Các hàng dưới tách nhóm, không cộng trùng test migration/security.

| Loại test | Tổng số | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Unit toàn dự án | 254 | 245 | 9 | 0 |
| Integration hiện có | 18 | 18 | 0 | 0 |
| Backend Security (auth + Phase 0) | 28 | 28 | 0 | 0 |
| HTTP E2E mock | 1 | 1 | 0 | 0 |
| Migration tự động (SQLite sạch/adoption/drift) | 3 | 3 | 0 | 0 |
| Frontend Chrome checks | 5 | 5 | 0 | 0 |
| Frontend build / TypeScript (một lệnh) | 1 | 1 | 0 | 0 |

- **Suite pytest toàn bộ: 304 tests, 295 passed, 9 failed, 0 skipped.** [XML](phase0-evidence/phase0-regression.xml), [log](phase0-evidence/phase0-regression.log).
- **Suite tập trung: 130/130 passed**, bao gồm backend unit/auth, security, migration, integration auth/Garment3D và HTTP mock E2E. Đây là tập con của suite trên. [XML](phase0-evidence/phase0-focused.xml), [log](phase0-evidence/phase0-focused.log).
- Sau chỉnh sửa cuối nhỏ, đã kiểm tra lại các ca liên quan: [GPU](phase0-evidence/phase0-gpu-final.xml), [seed lần đầu/lặp lại/admin edit/ẩn/custom](phase0-evidence/phase0-seed-final.xml), [asset cookie chỉ cho GET binary](phase0-evidence/phase0-cookie-final.xml), đều đạt. Không cộng các lượt chạy lặp vào tổng test.
- Baseline tại worktree detached `f63005d`: **37 tests, 28 passed, đúng 9 failed tương ứng**. [XML](phase0-evidence/phase0-baseline.xml), [log](phase0-evidence/phase0-baseline.log).
- [Chrome 5 checks](phase0-evidence/results.json), [trang chủ](phase0-evidence/home.png), [Catalog](phase0-evidence/catalog.png), [Admin](phase0-evidence/admin.png). Đã xem ảnh kết quả. Browser dùng API/database tạm với seed user/admin; không đăng nhập tài khoản thật.
- [Build log](phase0-evidence/phase0-build.log): TypeScript + Vite đạt; cảnh báo chunk >500 kB còn tồn tại. Không có lint script; Vitest có tên script nhưng chưa cài/cấu hình, **không tuyên bố có frontend unit tests Vitest**.
- Startup trên schema PostgreSQL vừa nâng cấp, `/health` và catalog đã kiểm tra bằng TestClient; startup seed không cần tạo thêm sản phẩm.
- [Log kiểm tra PostgreSQL cuối](phase0-evidence/postgresql-final.log) ghi head/check/count cho database sạch, các bản sao và database đang dùng. Các database thử nghiệm và server browser tạm được dọn sau khi thu thập evidence; giữ backup trong container.
- Bổ sung dependency kiểm thử trong `.venv`: pandas, scikit-learn, joblib và dependencies kèm theo; networkx/rtree phục vụ Trimesh; Playwright dùng Chrome đã cài. Không tải model weights, chạy Blender thật hoặc sửa manifest để che test lỗi.

Lệnh chạy chính:

```powershell
.\.venv\Scripts\python.exe -m pytest tests/unit tests/integration tests/security tests/e2e -q --tb=short --junitxml=phase0-regression.xml
.\.venv\Scripts\python.exe -m pytest tests/security/test_phase0.py tests/security/test_phase0_migrations.py tests/unit/backend tests/integration/auth tests/integration/garment_3d tests/unit/auth tests/security/test_auth_security.py tests/e2e/mock -q --tb=short --junitxml=phase0-focused.xml
cd frontend
npm run build
```

Browser script: `tests/e2e/phase0_browser.py`, yêu cầu deployment test riêng ở localhost:5174/8010 và user seed trong database dùng một lần; không chạy script với database production. Các kiểm tra PostgreSQL dùng Alembic connection được cấp rõ ràng, không in URL chứa mật khẩu.

## E. Tồn đọng và giới hạn nghiệm thu

**9 test cũ còn lỗi, không chỉnh trong đợt Phase 0:**

| Test / file | Hiện trạng, ảnh hưởng và hướng xử lý |
|---|---|
| `tests/unit/ai/test_chatbot.py::test_chatbot_reports_ai_unavailable_for_general_question` | Trả source rule_based_fallback thay ai_unavailable khi không có key. Cần owner chatbot sửa contract fallback; không phải route fit vừa sửa |
| `tests/unit/garment/reconstruction/test_local_pipeline.py`: TC-GARMENT-01, 04, 05, 07, 08 | Metadata opening/neck, tách áo-quần và cấu trúc landmark không khớp kỳ vọng; cần owner M2 sửa reconstruction và đối chiếu contract, không silent-fix thuật toán |
| Cùng file: TC-GARMENT-13 | Test thiếu import `trimesh`, NameError; cần sửa test và kiểm tra lại nội dung back texture |
| `tests/unit/garment/test_mpfb_setup.py`, TC-GAR-02 với `folder\\escape.obj` | Validator archive MPFB không reject backslash như test yêu cầu trên Windows; cần harden tiện ích import archive trước khi nhận archive không tin cậy. Không phải upload/API sprite được sửa trong 0.1 |
| `tests/unit/garment/test_pants.py`, TC-GAR-04 | Chu vi eo đo 83,23 cm thay 80 cm, lệch 3,23 cm >1 cm; cần sửa hình học M2, không nới tolerance |

Các giới hạn vận hành cần biết:

- GPU lock là liên process trên **một host/shared filesystem**, không phải distributed scheduler. Mọi container/worker dùng cùng GPU phải mount cùng `GPU_LOCK_DIR`. GPU không thể bị dừng cưỡng bức an toàn chỉ bằng hủy coroutine; timeout trả 504 nhưng giữ khóa đến khi thread thật sự kết thúc.
- Rate limiter hiện **theo process**, có cleanup và giới hạn RAM. Đã đánh giá Redis: chưa chuyển Auth sang một backend mới trong đợt này; triển khai một process hoặc bổ sung limiter Redis dùng chung khi scale. Concurrency GPU vẫn được khóa OS giữa process, độc lập limiter.
- Khi app tự xử lý `TRUSTED_PROXY_CIDRS`, chạy Uvicorn với `--no-proxy-headers`, chỉ expose app sau proxy đã xác định; tránh để server tự rewrite peer từ header trước lớp kiểm tra của app. Mặc định danh sách trusted CIDR rỗng.
- Tài nguyên cũ thiếu chủ bị chặn có chủ đích; tạo lại body/job sau khi đăng nhập. Nếu cần giữ chúng, phải có bằng chứng mapping chủ trước khi backfill registry, không cấp hàng loạt cho user hiện tại.
- Asset cookie dùng cho GET binary/viewer/download; API ghi vẫn cần Bearer. Dùng cùng site/origin topology đã cấu hình cho frontend/backend, HTTPS và secure cookies trong production; không truyền token qua URL.
- Chưa chạy real GPU/Blender/webcam và Google login với người dùng thật. Integration mock không chứng minh chất lượng model/mesh hoặc luồng thực tế này.

## F. Đối chiếu từng tiêu chí nghiệm thu

| Tiêu chí | Trạng thái | Bằng chứng / phần còn thiếu |
|---|---|---|
| Không còn Critical/High đã xác nhận trong phạm vi task Phase 0 | Đạt trong các đường đã sửa | P0-01..06,13,14 và security tests; không phải chứng nhận audit toàn hệ thống |
| API riêng tư có Authentication/Authorization | Đạt | A/B/anonymous/legacy body, job, asset, Garment3D; Bearer/revocation và registry |
| API GPU validate ảnh/rate/concurrency | Đạt kiểm tra tự động | Oversize, MIME giả, dimension, OOM, timeout giữ lease, khóa process; chưa GPU thật |
| Production không khởi động với JWT mặc định | Đạt | TC-P0-04, config fail fast |
| Không bypass limiter bằng X-Forwarded-For | Đạt với cấu hình server/proxy nêu trên | TC-P0-05 |
| evaluate-fit không trùng | Đạt | TC-P0-06 và AI API tests |
| Body asset phục hồi có URL hợp lệ | Đạt | TC-P0-06 khôi phục từ đĩa rồi tải binary |
| Không lỗi format log startup | Đạt | `%s` + startup trên live schema |
| Catalog lọc giới tính chính xác | Đạt | Chrome menswear và womenswear |
| Giá sản phẩm hiển thị chính xác | Đạt | Chrome home và grid Catalog; dữ liệu gốc giữ nguyên |
| SVG UI bình thường | Đạt các trang đã kiểm tra | Chrome home/Catalog/Admin + ảnh evidence |
| Sáu bảng được quản lý Alembic | Đạt | Năm auth qua 0003, products qua 0005; PostgreSQL/SQLite check sạch |
| Seed Products không ghi đè dữ liệu thật | Đạt | Insert-only atomic, seed tests, digest users/products khi migrate |
| Backend tests liên quan pass | Đạt | Focused 130/130; toàn dự án vẫn 9 ca lỗi cũ |
| Frontend build thành công | Đạt | npm run build, cảnh báo bundle lớn |
| Các chức năng quan trọng cũ không regression | **Chưa nghiệm thu toàn bộ** | 9 ca baseline còn lỗi; chưa real GPU/Blender/webcam/Google |

**Chưa kết luận Giai đoạn 0 hoàn tất toàn bộ.** Các thay đổi trong task đã triển khai, có branch, snapshot rollback, migration và bằng chứng kiểm thử; trạng thái cuối giữ **PARTIALLY COMPLETED** cho đến khi xử lý tồn đọng và nghiệm thu các luồng thật.
