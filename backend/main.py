import logging
from contextlib import asynccontextmanager
from time import perf_counter

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from backend.api import (
    ai,
    ar_vton,
    fit,
    fit_v2,
    assets,
    auth,
    body_builder,
    garments,
    health,
    image_tryon,
    jobs,
    products,
    tryon,
)
from backend.api import admin_dashboard, commerce, shopping, orders, vouchers, shipping, returns, favorites, reviews, payos, warehouse
from backend.core.config import Settings
from backend.core.errors import register_error_handlers
from backend.core.oauth_logging import configure_oauth_access_log_redaction
from backend.core.rate_limit import RateLimiter
from backend.db.repository import AssetRepository, BodyRepository, ImageTryOnRepository, JobRepository
from backend.db.session import make_engine, make_session_factory
from backend.garment3d.app import create_app as create_garment3d_app
from backend.garment3d.settings import Garment3DSettings
from backend.schemas.common import ErrorResponse
from backend.services.auth_service import AuthService, GoogleTokenVerifier
from backend.services.cache_service import CacheService
from backend.services.email_service import EmailService
from backend.services.mock_provider import MockProvider
from backend.services.blender_body import BlenderBodyJobs
from backend.services.image_tryon import ImageTryOnService
from backend.services.orchestrator import TryOnOrchestrator, TryOnProvider
from backend.services.storage import StorageService


startup_logger = logging.getLogger("uvicorn.error")


def create_app(
    settings: Settings | None = None,
    provider: TryOnProvider | None = None,
    garment3d_settings: Garment3DSettings | None = None,
    email_service: EmailService | None = None,
    google_verifier: GoogleTokenVerifier | None = None,
    cache_service: CacheService | None = None,
) -> FastAPI:
    configure_oauth_access_log_redaction()
    settings = settings or Settings()
    engine = make_engine(settings.database_url)
    sessions = make_session_factory(engine)
    storage = StorageService(settings, BodyRepository(sessions), AssetRepository(sessions))
    jobs_repo = JobRepository(sessions)
    garment_app = create_garment3d_app(
        garment3d_settings, route_prefix="", use_cors=False
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        try:
            from backend.db.schema import require_current_schema

            step_started = perf_counter()
            startup_logger.info("Startup: checking database schema")
            require_current_schema(engine)
            startup_logger.info("Startup: database schema ready in %.2fs", perf_counter() - step_started)

            step_started = perf_counter()
            startup_logger.info("Startup: registering fixture assets")
            storage.seed_fixtures()
            startup_logger.info("Startup: fixture assets ready in %.2fs", perf_counter() - step_started)

            step_started = perf_counter()
            startup_logger.info("Startup: seeding real brand products into PostgreSQL")
            from backend.db.seed_products import seed_products
            with sessions() as session:
                seed_stats = seed_products(session)
            inserted_count = seed_stats["inserted"] if isinstance(seed_stats, dict) else int(seed_stats)
            startup_logger.info("Startup: seeded %d products in %.2fs", inserted_count, perf_counter() - step_started)

            step_started = perf_counter()
            startup_logger.info("Startup: initializing Garment 3D")
            async with garment_app.router.lifespan_context(garment_app):
                startup_logger.info("Startup: Garment 3D ready in %.2fs", perf_counter() - step_started)
                yield
        finally:
            engine.dispose()

    app = FastAPI(
        title="Virtual Try-On Platform API", version="0.1.0",
        description=(
            "Legacy fit routes use mock data. Image try-on reconstructs garment "
            "geometry locally and composes a static MPFB scene in Blender."
        ),
        responses={status: {"model": ErrorResponse} for status in (400, 404, 413, 415, 422, 500)},
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.storage = storage
    app.state.sessions = sessions
    app.state.rate_limiter = RateLimiter()
    app.state.email_service = email_service or EmailService(settings)
    app.state.cache_service = cache_service or CacheService(
        settings.redis_url,
        default_ttl_seconds=settings.redis_cache_ttl_seconds,
    )
    app.state.auth_service = AuthService(
        settings,
        sessions,
        app.state.email_service,
        google_verifier=google_verifier,
        cache_service=app.state.cache_service,
    )
    app.state.body_jobs = BlenderBodyJobs(storage)
    app.state.image_tryon = ImageTryOnService(
        settings, storage, ImageTryOnRepository(sessions),
    )
    app.state.orchestrator = TryOnOrchestrator(
        settings, provider or MockProvider(settings.asset_dir), storage, jobs_repo,
    )

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.url.path.startswith("/api/auth"):
            response.headers.setdefault("Cache-Control", "no-store")
            response.headers.setdefault("Pragma", "no-cache")
        if any(part in request.url.path for part in ("/body-builder/", "/image-jobs", "/garment3d/", "/api/v1/cart", "/api/v1/addresses", "/api/v1/orders", "/api/v1/checkout", "/api/v1/admin/")):
            response.headers["Cache-Control"] = "private, no-store"
        return response

    app.add_middleware(
        CORSMiddleware, allow_origins=list(settings.cors_origins), allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "Idempotency-Key"],
        expose_headers=["Retry-After"],
    )
    register_error_handlers(app)
    app.include_router(health.router)
    for router in (fit.router, fit_v2.router, auth.router, ai.router, ar_vton.router, products.router, garments.router, tryon.router, image_tryon.router,
                   jobs.router, assets.router, body_builder.router):
        app.include_router(router, prefix="/api")
    app.include_router(ai.router, prefix="/api/v1")
    app.include_router(products.router, prefix="/api/v1")
    for router in (
        admin_dashboard.router,
        commerce.router,
        shopping.router,
        orders.router,
        vouchers.router,
        shipping.router,
        returns.router,
        favorites.router,
        reviews.router,
        payos.router,
        warehouse.router,
    ):
        app.include_router(router, prefix="/api/v1")
    garment_app.state.settings = settings
    garment_app.state.sessions = sessions
    garment_app.state.rate_limiter = app.state.rate_limiter
    register_error_handlers(garment_app)
    app.mount("/garment3d", garment_app)
    return app


app = create_app()
