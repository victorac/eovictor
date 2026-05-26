from fastapi import APIRouter
from app.api import agents, assets, auth, notes, operations, operations_files, portfolio, prices, settings, tax

router = APIRouter(prefix="/api")
router.include_router(auth.router)
router.include_router(settings.router)
router.include_router(assets.router)
router.include_router(notes.router)
router.include_router(operations.router)
router.include_router(operations_files.router)
router.include_router(tax.router)
router.include_router(portfolio.router)
router.include_router(agents.router)
router.include_router(prices.router)
