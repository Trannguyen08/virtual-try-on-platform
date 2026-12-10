# Phase 0 — báo cáo sửa lỗi và nghiệm thu

Ngày thực hiện: **2026-12-10 (Asia/Bangkok)**. Trạng thái: **PARTIALLY COMPLETED**.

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
