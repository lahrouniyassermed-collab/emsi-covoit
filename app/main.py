import os
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from . import admin, compte, trajets
from .db import initialiser

app = FastAPI(title="EMSI Covoit", docs_url="/api/docs", openapi_url="/api/openapi.json")


@app.middleware("http")
async def preparer(request: Request, call_next):
    if request.url.path.startswith("/api"):
        try:
            initialiser()
        except Exception:
            return JSONResponse({"detail": "Base de donnees indisponible"}, 503)
    return await call_next(request)


for module in (compte, trajets, admin):
    app.include_router(module.r)

# En local, FastAPI sert aussi l'interface (sur Vercel c'est le CDN qui s'en charge).
public = os.path.join(os.path.dirname(os.path.dirname(__file__)), "public")
if os.path.isdir(public):
    app.mount("/", StaticFiles(directory=public, html=True))
