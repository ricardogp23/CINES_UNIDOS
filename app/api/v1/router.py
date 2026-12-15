from fastapi import APIRouter

from app.api.v1.endpoints.salas import router as salas_router

api_v1_router = APIRouter()
api_v1_router.include_router(salas_router)
