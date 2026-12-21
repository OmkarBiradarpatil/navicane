import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from app.api.v1.router import router as v1_router
from app.core.config import get_settings
from app.core.logging import RequestCorrelationMiddleware, configure_logging


class RequestSizeLimitMiddleware(BaseHTTPMiddleware):
    """Rejects request payloads exceeding max_bytes (default 1MB) with HTTP 413."""

    def __init__(self, app, max_bytes: int = 1_048_576):
        super().__init__(app)
        self.max_bytes = max_bytes

    async def dispatch(self, request: Request, call_next):
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                if int(content_length) > self.max_bytes:
                    return JSONResponse(
                        status_code=413,
                        content={"detail": "Request entity too large (max 1MB)."},
                    )
            except ValueError:
                pass
        return await call_next(request)


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        openapi_url=f"{settings.api_v1_prefix}/openapi.json",
        docs_url="/docs",
    )
    origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ]
    extra_origin = os.getenv("FRONTEND_ORIGIN", "").strip()
    if extra_origin:
        origins.append(extra_origin)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-Request-ID"],
    )
    app.add_middleware(RequestCorrelationMiddleware)
    app.add_middleware(RequestSizeLimitMiddleware)
    app.include_router(v1_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
