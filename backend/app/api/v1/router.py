from fastapi import APIRouter

from app.api.v1.routes import (
    attendance,
    batches,
    cms,
    consent,
    curriculum,
    health,
    learn,
    organizations,
    parents,
    users,
)

router = APIRouter()
router.include_router(health.router, tags=["health"])
router.include_router(users.router, tags=["users"])
router.include_router(parents.router, tags=["parents"])
router.include_router(consent.router, tags=["consent"])
router.include_router(curriculum.router, tags=["curriculum"])
router.include_router(learn.router, tags=["learn"])
router.include_router(cms.router, tags=["cms"])
# Legacy attendance domain (PostgREST). Kept working; out of MVP scope.
router.include_router(organizations.router, tags=["organizations"])
router.include_router(batches.router, tags=["batches"])
router.include_router(attendance.router, tags=["attendance"])
