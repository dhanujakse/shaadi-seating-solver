"""The web API. Run locally with: uvicorn app.main:app --port 8000"""
from __future__ import annotations

import logging
import os
import uuid

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .access import friendly
from .db import Conflict
from .repo import repo
from .routes import accounts, guests, seating, weddings

logging.basicConfig(level=logging.INFO)
logging.getLogger().setLevel(logging.INFO)  # AWS Lambda installs its own handler first
log = logging.getLogger("api")

app = FastAPI(title="Shaadi Seating Solver", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)
for module in (accounts, weddings, guests, seating):
    app.include_router(module.router)


@app.middleware("http")
async def _never_remembered(request: Request, call_next):
    """Browsers may keep a 410 answer forever, so a reopened invitation would still look closed."""
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


def _error(status: int, message: str, code: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"detail": message, "code": code})


@app.exception_handler(HTTPException)
def _known_error(_: Request, err: HTTPException) -> JSONResponse:
    d = err.detail
    return _error(err.status_code, d["message"], d["code"]) if isinstance(d, dict) else _error(err.status_code, str(d), f"HTTP_{err.status_code}")


@app.exception_handler(RequestValidationError)
def _bad_input(_: Request, err: RequestValidationError) -> JSONResponse:
    return _error(422, friendly(err), "INVALID")


@app.exception_handler(Conflict)
def _too_busy(_: Request, __: Conflict) -> JSONResponse:
    return _error(409, "Somebody else changed this at the same moment. Please try again.", "STALE")


@app.exception_handler(Exception)
def _unexpected(request: Request, err: Exception) -> JSONResponse:
    ref = uuid.uuid4().hex[:8]  # the log keeps the route pattern, never the address, which may hold a secret link
    route = getattr(request.scope.get("route"), "path", "?")
    log.error("ref=%s %s %s", ref, request.method, route, exc_info=err)
    return _error(500, f"Something went wrong on our side. Please try again. (Reference {ref})", "SERVER")


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "storage": repo.table.name, "demo": accounts.demo_is_on()}


def handler(event, context):  # AWS Lambda entry point
    from mangum import Mangum

    return Mangum(app, lifespan="off")(event, context)
