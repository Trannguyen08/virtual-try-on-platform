"""SQLAlchemy metadata. Binary assets live on disk; rows store safe references."""

from datetime import date, datetime, timezone

from sqlalchemy import (
    Boolean,
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class CartRecord(Base):
    __tablename__ = "carts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (
        CheckConstraint("status IN ('active', 'closed')", name="ck_cart_status"),
        Index("uq_cart_active_user", "user_id", unique=True, postgresql_where=text("status = 'active'"), sqlite_where=text("status = 'active'")),
    )


class CartItemRecord(Base):
    __tablename__ = "cart_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    cart_id: Mapped[str] = mapped_column(ForeignKey("carts.id"), nullable=False, index=True)
    variant_id: Mapped[str] = mapped_column(ForeignKey("product_variants.id"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    added_unit_price: Mapped[int] = mapped_column(BigInteger, nullable=False)
    observed_stock_quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (
        UniqueConstraint("cart_id", "variant_id", name="uq_cart_variant"),
        CheckConstraint("quantity > 0", name="ck_cart_quantity"),
        CheckConstraint("added_unit_price >= 0", name="ck_cart_price"),
    )


class UserAddressRecord(Base):
    __tablename__ = "user_addresses"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    recipient_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(16), nullable=False)
    province: Mapped[str] = mapped_column(String(120), nullable=False)
    district: Mapped[str] = mapped_column(String(120), nullable=False)
    ward: Mapped[str] = mapped_column(String(120), nullable=False)
    address_detail: Mapped[str] = mapped_column(String(500), nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (Index("uq_address_default_user", "user_id", unique=True, postgresql_where=text("is_default"), sqlite_where=text("is_default")),)


class ProductVariantRecord(Base):
    __tablename__ = "product_variants"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"), nullable=False, index=True)
    sku: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    size: Mapped[str] = mapped_column(String(32), nullable=False)
    color: Mapped[str] = mapped_column(String(120), nullable=False)
    price_override: Mapped[int | None] = mapped_column(BigInteger)
    cost_price: Mapped[int | None] = mapped_column(BigInteger)
    stock_quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    __table_args__ = (
        UniqueConstraint("product_id", "size", "color", name="uq_variant_options"),
        CheckConstraint("stock_quantity >= 0", name="ck_variant_stock"),
        CheckConstraint("price_override IS NULL OR price_override >= 0", name="ck_variant_price"),
    )


class InventoryMovementRecord(Base):
    __tablename__ = "inventory_movements"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    variant_id: Mapped[str] = mapped_column(ForeignKey("product_variants.id"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    balance_after: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    receipt_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    __table_args__ = (
        CheckConstraint("quantity != 0", name="ck_movement_quantity"),
        CheckConstraint("balance_after >= 0", name="ck_movement_balance"),
    )


class ResourceOwnerRecord(Base):
    """Durable ownership for body, image, Blender and standalone garment jobs.

    Absence of a row means inaccessible legacy data, never public ownership.
    """
    __tablename__ = "resource_owners"
    resource_type: Mapped[str] = mapped_column(String(32), primary_key=True)
    resource_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)


class BodyRecord(Base):
    __tablename__ = "bodies"
    body_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False)
    method: Mapped[str] = mapped_column(String(100), nullable=False)
    schema_json: Mapped[dict | None] = mapped_column(JSON)
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    error_code: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    __table_args__ = (
        CheckConstraint("kind IN ('mock_analyzed', 'mpfb')", name="ck_bodies_kind"),
        CheckConstraint("status IN ('processing', 'ready', 'failed')", name="ck_bodies_status"),
        Index("ix_bodies_kind_status", "kind", "status"),
    )


class JobRecord(Base):
    __tablename__ = "tryon_jobs"
    job_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    body_id: Mapped[str] = mapped_column(ForeignKey("bodies.body_id"), nullable=False)
    garment_id: Mapped[str] = mapped_column(String(100), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False)
    method: Mapped[str] = mapped_column(String(100), nullable=False)
    notes_json: Mapped[list] = mapped_column(JSON, nullable=False)
    request_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    result_json: Mapped[dict | None] = mapped_column(JSON)
    error_json: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'running', 'completed', 'failed')", name="ck_tryon_jobs_status"),
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="ck_tryon_jobs_duration"),
        Index("ix_tryon_jobs_body_status", "body_id", "status"),
        Index("ix_tryon_jobs_created_at", "created_at"),
    )


class ImageTryOnRecord(Base):
    """A durable queue entry for image-derived garment try-on."""

    __tablename__ = "image_tryon_jobs"
    job_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    body_id: Mapped[str] = mapped_column(ForeignKey("bodies.body_id"), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    request_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    result_json: Mapped[dict | None] = mapped_column(JSON)
    error_json: Mapped[dict | None] = mapped_column(JSON)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    leased_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'running', 'completed', 'failed')", name="ck_image_tryon_jobs_status"),
        CheckConstraint("attempt_count >= 0", name="ck_image_tryon_jobs_attempts"),
        Index("ix_image_tryon_jobs_status_created", "status", "created_at"),
    )


class AssetRecord(Base):
    __tablename__ = "assets"
    asset_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    storage_scope: Mapped[str] = mapped_column(String(16), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(255), nullable=False)
    public_name: Mapped[str | None] = mapped_column(String(128), unique=True)
    media_type: Mapped[str] = mapped_column(String(100), nullable=False)
    byte_size: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    body_id: Mapped[str | None] = mapped_column(ForeignKey("bodies.body_id"))
    job_id: Mapped[str | None] = mapped_column(ForeignKey("tryon_jobs.job_id"))
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    __table_args__ = (
        CheckConstraint("kind IN ('original_image', 'foreground_image', 'mesh', 'texture', 'glb')", name="ck_assets_kind"),
        CheckConstraint("status IN ('available', 'missing', 'failed')", name="ck_assets_status"),
        CheckConstraint("storage_scope IN ('fixture', 'managed')", name="ck_assets_scope"),
        CheckConstraint("byte_size >= 0", name="ck_assets_byte_size"),
        Index("ix_assets_body_kind", "body_id", "kind"),
        Index("ix_assets_job_kind", "job_id", "kind"),
    )


class JobStepRecord(Base):
    __tablename__ = "job_steps"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[str] = mapped_column(ForeignKey("tryon_jobs.job_id", ondelete="CASCADE"), nullable=False)
    step: Mapped[str] = mapped_column(String(100), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    error_code: Mapped[str | None] = mapped_column(String(100))
    message: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'running', 'completed', 'failed')", name="ck_job_steps_status"),
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="ck_job_steps_duration"),
        Index("ix_job_steps_job_started", "job_id", "started_at"),
    )


class ProductRecord(Base):
    """Bảng sản phẩm thời trang thương mại (E-Commerce Products).

    Lưu trữ thông tin bán lẻ, bảng size chart chuẩn theo từng thương hiệu thời trang,
    hệ số co giãn vải (stretch_factor) và liên kết với 3D template (nếu có).
    """

    __tablename__ = "products"

    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    brand: Mapped[str] = mapped_column(String(100), nullable=False, default="Generic")
    category: Mapped[str] = mapped_column(String(50), nullable=False)  # 't_shirt', 'shirt', 'pants', 'jacket', 'dress'
    gender: Mapped[str] = mapped_column(String(32), nullable=False, default="unisex")  # 'menswear', 'womenswear', 'unisex'
    price: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    original_price: Mapped[int | None] = mapped_column(BigInteger)
    material: Mapped[str] = mapped_column(String(255), nullable=False, default="Cotton")
    stretch_factor: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    size_chart: Mapped[dict] = mapped_column(JSON, nullable=False)
    available_sizes: Mapped[list] = mapped_column(JSON, nullable=False)
    colors: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    image_url: Mapped[str] = mapped_column(String(500), nullable=False)
    asset_3d_id: Mapped[str | None] = mapped_column(String(100))
    fitting_mode: Mapped[str] = mapped_column(String(50), nullable=False, default="body_refit")
    description: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    __table_args__ = (
        Index("ix_products_category_brand", "category", "brand"),
        Index("ix_products_gender", "gender"),
    )


class FitAssessmentRecord(Base):
    """Immutable inputs and outputs for one fit assessment."""

    __tablename__ = "fit_assessments"

    assessment_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    body_id: Mapped[str] = mapped_column(ForeignKey("bodies.body_id"), nullable=False)
    method: Mapped[str] = mapped_column(String(64), nullable=False)
    algorithm_version: Mapped[str] = mapped_column(String(64), nullable=False)
    input_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    result_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    __table_args__ = (Index("ix_fit_assessments_body_created", "body_id", "created_at"),)

class UserRecord(Base):
    """Registered platform user with local bcrypt or Google OAuth identity."""

    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str | None] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="user")
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="local")
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True)
    avatar_url: Mapped[str | None] = mapped_column(String(512))
    body_profile_json: Mapped[dict | None] = mapped_column(JSON)
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    failed_login_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    lockout_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    __table_args__ = (
        CheckConstraint("role IN ('user', 'admin')", name="ck_users_role"),
        CheckConstraint("provider IN ('local', 'google')", name="ck_users_provider"),
        CheckConstraint("failed_login_attempts >= 0", name="ck_users_failed_attempts"),
        CheckConstraint("lockout_count >= 0", name="ck_users_lockout_count"),
        Index("ix_users_role_active", "role", "is_active"),
    )


class OtpCodeRecord(Base):
    """Hashed one-time verification code for email verification and password reset."""

    __tablename__ = "otp_codes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    purpose: Mapped[str] = mapped_column(String(32), nullable=False)
    code_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    salt: Mapped[str] = mapped_column(String(64), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    __table_args__ = (
        CheckConstraint("purpose IN ('register', 'reset_password')", name="ck_otp_codes_purpose"),
        CheckConstraint("attempts >= 0", name="ck_otp_codes_attempts"),
        Index("ix_otp_codes_email_purpose_created", "email", "purpose", "created_at"),
    )


class RefreshTokenRecord(Base):
    """Stateful refresh token store supporting token rotation and reuse detection."""

    __tablename__ = "refresh_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    jti: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    family_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    replaced_by_jti: Mapped[str | None] = mapped_column(String(64))
    ip_address: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    __table_args__ = (
        Index("ix_refresh_tokens_user_revoked", "user_id", "revoked_at"),
    )


class RevokedAccessTokenRecord(Base):
    """Denylist of explicitly logged-out access token JTIs until their expiry."""

    __tablename__ = "revoked_access_tokens"

    jti: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class AuthAuditLogRecord(Base):
    """Security audit log for authentication and authorization events."""

    __tablename__ = "auth_audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(String(36), index=True)
    email: Mapped[str | None] = mapped_column(String(255), index=True)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    ip_address: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(255))
    success: Mapped[bool] = mapped_column(Boolean, nullable=False)
    detail: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    __table_args__ = (
        Index("ix_auth_audit_logs_event_created", "event_type", "created_at"),
    )


class OrderRecord(Base):
    __tablename__ = "orders"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    order_number: Mapped[str] = mapped_column(String(40), nullable=False, unique=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    subtotal: Mapped[int] = mapped_column(BigInteger, nullable=False)
    shipping_fee: Mapped[int] = mapped_column(BigInteger, nullable=False)
    discount_amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    total_amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    order_status: Mapped[str] = mapped_column(String(16), nullable=False)
    payment_status: Mapped[str] = mapped_column(String(16), nullable=False)
    payment_method: Mapped[str | None] = mapped_column(String(16))
    payment_deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    promotion_snapshot: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    shipping_address_snapshot: Mapped[dict] = mapped_column(JSON, nullable=False)
    customer_note: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (UniqueConstraint("user_id", "idempotency_key", name="uq_order_idempotency"),
        CheckConstraint("subtotal >= 0 AND shipping_fee >= 0 AND discount_amount >= 0 AND total_amount >= 0 AND total_amount = subtotal + shipping_fee - discount_amount", name="ck_order_amounts"),
        CheckConstraint("order_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')", name="ck_order_status"),
        CheckConstraint("payment_status IN ('unpaid','pending','paid')", name="ck_order_payment_status"),
        CheckConstraint("payment_method IS NULL OR payment_method IN ('cod','online')", name="ck_order_payment_method"))


class ShipmentRecord(Base):
    __tablename__ = "shipments"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), nullable=False, unique=True)
    carrier: Mapped[str] = mapped_column(String(120), nullable=False)
    tracking_number: Mapped[str] = mapped_column(String(120), nullable=False)
    shipping_fee: Mapped[int] = mapped_column(BigInteger, nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="created")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (UniqueConstraint("carrier", "tracking_number", name="uq_shipment_carrier_tracking"),
        CheckConstraint("shipping_fee >= 0", name="ck_shipment_fee"),
        CheckConstraint("status IN ('created','in_transit','delivery_failed','delivered','returning','returned','voided')", name="ck_shipment_status"))


class ShipmentEventRecord(Base):
    __tablename__ = "shipment_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    shipment_id: Mapped[str] = mapped_column(ForeignKey("shipments.id"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    note: Mapped[str | None] = mapped_column(String(255))
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class CarrierCODReconciliationRecord(Base):
    __tablename__ = "carrier_cod_reconciliations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    shipment_id: Mapped[str] = mapped_column(ForeignKey("shipments.id"), nullable=False, unique=True)
    payment_id: Mapped[str] = mapped_column(ForeignKey("payments.id"), nullable=False, unique=True)
    reference: Mapped[str] = mapped_column(String(120), nullable=False, unique=True)
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (CheckConstraint("amount >= 0", name="ck_carrier_cod_amount"),)


class VoucherRecord(Base):
    __tablename__ = "vouchers"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    value: Mapped[int] = mapped_column(BigInteger, nullable=False)
    minimum_subtotal: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    maximum_discount: Mapped[int | None] = mapped_column(BigInteger)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    usage_limit: Mapped[int] = mapped_column(Integer, nullable=False)
    usage_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    new_user_only: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    applicable_product_ids: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    __table_args__ = (
        CheckConstraint("kind IN ('fixed','percent') AND value > 0 AND (kind != 'percent' OR value <= 100)", name="ck_voucher_kind_value"),
        CheckConstraint("minimum_subtotal >= 0 AND (maximum_discount IS NULL OR maximum_discount >= 0)", name="ck_voucher_amounts"),
        CheckConstraint("usage_limit > 0 AND usage_count >= 0 AND usage_count <= usage_limit", name="ck_voucher_usage"),
        CheckConstraint("ends_at > starts_at", name="ck_voucher_dates"),
    )


class VoucherRedemptionRecord(Base):
    __tablename__ = "voucher_redemptions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    voucher_id: Mapped[str] = mapped_column(ForeignKey("vouchers.id"), nullable=False)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), nullable=False, index=True)
    discount_amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (
        UniqueConstraint("voucher_id", "user_id", name="uq_voucher_redemption_user"),
        UniqueConstraint("voucher_id", "order_id", name="uq_voucher_redemption_order"),
        CheckConstraint("discount_amount >= 0", name="ck_voucher_redemption_amount"),
    )


class OrderItemRecord(Base):
    __tablename__ = "order_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), nullable=False, index=True)
    variant_id: Mapped[str] = mapped_column(ForeignKey("product_variants.id"), nullable=False)
    product_name_snapshot: Mapped[str] = mapped_column(String(255), nullable=False)
    sku_snapshot: Mapped[str] = mapped_column(String(100), nullable=False)
    size_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    color_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)
    unit_price: Mapped[int] = mapped_column(BigInteger, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    subtotal: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (UniqueConstraint("order_id", "variant_id", name="uq_order_item_variant"), CheckConstraint("unit_price >= 0 AND quantity > 0 AND subtotal = unit_price * quantity", name="ck_order_item_amounts"),)


class ReturnRequestRecord(Base):
    __tablename__ = "return_requests"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    policy_snapshot: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="requested")
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    decision_reason: Mapped[str | None] = mapped_column(String(255))
    tracking_carrier: Mapped[str | None] = mapped_column(String(120))
    tracking_number: Mapped[str | None] = mapped_column(String(120))
    evidence_images: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    refund_bank_name: Mapped[str | None] = mapped_column(String(120))
    refund_account_number: Mapped[str | None] = mapped_column(String(64))
    refund_account_holder: Mapped[str | None] = mapped_column(String(120))
    refund_qr_image: Mapped[str | None] = mapped_column(String(500))
    refund_confirm_token: Mapped[str | None] = mapped_column(String(128), index=True)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    customer_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    refund_id: Mapped[str | None] = mapped_column(ForeignKey("payment_refunds.id"), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (UniqueConstraint("user_id", "idempotency_key", name="uq_return_user_key"),
        CheckConstraint("status IN ('requested','approved','rejected','cancelled','received','inspected','refund_requested','refunded','completed')", name="ck_return_status"))


class ReturnItemRecord(Base):
    __tablename__ = "return_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    return_id: Mapped[str] = mapped_column(ForeignKey("return_requests.id"), nullable=False, index=True)
    order_item_id: Mapped[str] = mapped_column(ForeignKey("order_items.id"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    refund_amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    restocked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sellable_quantity: Mapped[int | None] = mapped_column(Integer)
    damaged_quantity: Mapped[int | None] = mapped_column(Integer)
    rejected_quantity: Mapped[int | None] = mapped_column(Integer)
    inspected_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    inspected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    inspection_note: Mapped[str | None] = mapped_column(String(255))
    inspection_source: Mapped[str | None] = mapped_column(String(24))
    __table_args__ = (UniqueConstraint("return_id", "order_item_id", name="uq_return_order_item"),
        CheckConstraint("quantity > 0 AND refund_amount >= 0", name="ck_return_item_amount"),
        CheckConstraint("(inspection_source IS NULL AND sellable_quantity IS NULL AND damaged_quantity IS NULL AND rejected_quantity IS NULL) OR (inspection_source IS NOT NULL AND inspection_source IN ('manual','legacy_restock') AND sellable_quantity IS NOT NULL AND damaged_quantity IS NOT NULL AND rejected_quantity IS NOT NULL AND sellable_quantity >= 0 AND damaged_quantity >= 0 AND rejected_quantity >= 0 AND sellable_quantity + damaged_quantity + rejected_quantity = quantity AND (inspection_source = 'legacy_restock' OR (inspected_by IS NOT NULL AND inspected_at IS NOT NULL)))", name="ck_return_item_inspection"))


class OrderHistoryRecord(Base):
    __tablename__ = "order_status_history"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), nullable=False, index=True)
    old_status: Mapped[str | None] = mapped_column(String(16))
    new_status: Mapped[str] = mapped_column(String(16), nullable=False)
    changed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    note: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (CheckConstraint("(old_status IS NULL OR old_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')) AND new_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')", name="ck_order_history_status"),)


class PaymentRecord(Base):
    __tablename__ = "payments"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), nullable=False)
    payment_method: Mapped[str] = mapped_column(String(16), nullable=False)
    provider: Mapped[str | None] = mapped_column(String(32))
    transaction_reference: Mapped[str | None] = mapped_column(String(64), unique=True)
    provider_transaction_id: Mapped[str | None] = mapped_column(String(128), unique=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128))
    request_hash: Mapped[str | None] = mapped_column(String(64))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (CheckConstraint("amount >= 0", name="ck_payment_amount"),
        CheckConstraint("currency = 'VND' AND ((payment_method = 'cod' AND status IN ('unpaid','paid','cancelled') AND transaction_reference IS NULL AND idempotency_key IS NULL AND request_hash IS NULL) OR (payment_method = 'online' AND status IN ('created','pending','succeeded','failed','expired','cancelled','requires_reconciliation','late_success_exception') AND transaction_reference IS NOT NULL AND idempotency_key IS NOT NULL AND request_hash IS NOT NULL))", name="ck_payment_method_state"),
        UniqueConstraint("order_id", "idempotency_key", name="uq_payment_order_idempotency"),
        Index("uq_payment_one_accepted", "order_id", unique=True, postgresql_where=text("status IN ('paid','succeeded')"), sqlite_where=text("status IN ('paid','succeeded')")),
        Index("uq_payment_one_active", "order_id", unique=True, postgresql_where=text("status IN ('unpaid','created','pending','requires_reconciliation')"), sqlite_where=text("status IN ('unpaid','created','pending','requires_reconciliation')")))


class PaymentEventRecord(Base):
    __tablename__ = "payment_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    payment_id: Mapped[str] = mapped_column(ForeignKey("payments.id"), nullable=False, index=True)
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    old_status: Mapped[str] = mapped_column(String(32), nullable=False)
    new_status: Mapped[str] = mapped_column(String(32), nullable=False)
    event_key: Mapped[str | None] = mapped_column(String(128), unique=True)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class PaymentRefundRecord(Base):
    __tablename__ = "payment_refunds"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    payment_id: Mapped[str] = mapped_column(ForeignKey("payments.id"), nullable=False, index=True)
    refund_reference: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    requested_by: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (
        UniqueConstraint("payment_id", "idempotency_key", name="uq_refund_payment_key"),
        CheckConstraint("amount > 0 AND currency = 'VND'", name="ck_refund_amount_currency"),
        CheckConstraint("status IN ('pending_external','approved','rejected','processing','requires_reconciliation','failed')", name="ck_refund_status"),
    )


class RefundWorkflowEventRecord(Base):
    __tablename__ = 'refund_workflow_events'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    refund_id: Mapped[str] = mapped_column(ForeignKey('payment_refunds.id'), nullable=False, index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'), nullable=False)
    operation_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    old_status: Mapped[str] = mapped_column(String(32), nullable=False)
    new_status: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (UniqueConstraint('refund_id', 'operation_key', name='uq_refund_workflow_operation'),)


class RefundEvidenceRecord(Base):
    __tablename__ = 'refund_evidence'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    refund_id: Mapped[str] = mapped_column(ForeignKey('payment_refunds.id'), nullable=False, unique=True)
    recorded_by: Mapped[str] = mapped_column(ForeignKey('users.id'), nullable=False)
    reference_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    transfer_recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    operation_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)


class UserFavoriteRecord(Base):
    __tablename__ = "user_favorites"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (
        UniqueConstraint("user_id", "product_id", name="uq_user_favorite_product"),
    )


class ProductReviewRecord(Base):
    __tablename__ = "product_reviews"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_hidden: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (
        UniqueConstraint("user_id", "product_id", "order_id", name="uq_user_product_order_review"),
        CheckConstraint("rating >= 1 AND rating <= 5", name="ck_product_review_rating"),
    )


class StoreSettingsRecord(Base):
    __tablename__ = "store_settings"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default="default")
    shipping_fee_vnd: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    return_window_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    enable_cod: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    enable_payos: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    banner_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    banner_text: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class WarehouseReceiptRecord(Base):
    __tablename__ = "warehouse_receipts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    receipt_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    supplier_name: Mapped[str] = mapped_column(String(200), nullable=False)
    recipient_phone: Mapped[str | None] = mapped_column(String(32))
    recipient_email: Mapped[str | None] = mapped_column(String(255))
    recipient_address: Mapped[str | None] = mapped_column(String(500))
    linked_order_id: Mapped[str | None] = mapped_column(ForeignKey("orders.id"), nullable=True)
    batch_code: Mapped[str | None] = mapped_column(String(100))
    receipt_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    total_quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    total_cost: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    payment_status: Mapped[str] = mapped_column(String(16), nullable=False, default="paid")
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(String(500))
    created_by: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    __table_args__ = (
        CheckConstraint("kind IN ('import', 'export')", name="ck_warehouse_receipt_kind"),
        CheckConstraint("payment_status IN ('paid', 'unpaid')", name="ck_warehouse_receipt_payment"),
        CheckConstraint("total_quantity > 0 AND total_cost >= 0", name="ck_warehouse_receipt_totals"),
    )


class WarehouseReceiptItemRecord(Base):
    __tablename__ = "warehouse_receipt_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    receipt_id: Mapped[str] = mapped_column(ForeignKey("warehouse_receipts.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_id: Mapped[str] = mapped_column(ForeignKey("product_variants.id"), nullable=False, index=True)
    sku_snapshot: Mapped[str] = mapped_column(String(100), nullable=False)
    product_name_snapshot: Mapped[str] = mapped_column(String(255), nullable=False)
    size_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    color_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    subtotal: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    __table_args__ = (
        CheckConstraint("quantity > 0 AND unit_cost >= 0 AND subtotal = quantity * unit_cost", name="ck_warehouse_item_amounts"),
    )
