from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.database import init_db
from app.routers import auth, dashboard, gmail, orbit
from app.models import utc_now_iso


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db()
    yield


app = FastAPI(
    title="Orbit API",
    version="0.1.0",
    description="Personal Life Management API (Goals, Finances, Opportunities, Thoughts)",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.app_url, "http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    if isinstance(exc.detail, dict):
        error = exc.detail
    else:
        error = {"code": "HTTP_ERROR", "message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content={"ok": False, "error": error})


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else None
    if first:
        field = ".".join(str(x) for x in first.get("loc", []) if x != "body")
        msg = f"{field}: {first.get('msg', 'Invalid value')}" if field else first.get("msg", "Invalid input.")
    else:
        msg = "Invalid request payload."
    return JSONResponse(
        status_code=422,
        content={"ok": False, "error": {"code": "VALIDATION_ERROR", "message": msg}},
    )


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "data": {
            "service": "orbit-fastapi",
            "environment": settings.environment,
            "timestamp": utc_now_iso(),
        },
    }


app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(orbit.router)
app.include_router(gmail.router)
