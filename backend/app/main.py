from fastapi import FastAPI
from app.api.v1.router import router as v1_router
from app.core.config import get_settings
from app.core.logging import RequestCorrelationMiddleware, configure_logging


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        openapi_url=f"{settings.api_v1_prefix}/openapi.json",
        docs_url="/docs",
    )
    app.add_middleware(RequestCorrelationMiddleware)
    app.include_router(v1_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
