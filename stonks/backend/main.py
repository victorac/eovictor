import asyncio
import logging
from contextlib import asynccontextmanager
from zoneinfo import ZoneInfo

import sentry_sdk
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration

from app.config import settings
from app.database import SessionLocal
from app.api.router import router
from app.models.agent import AgentStatus

if settings.sentry_dsn:
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.environment,
        integrations=[FastApiIntegration(), SqlalchemyIntegration()],
        traces_sample_rate=0.1,
        send_default_pii=False,
    )

_handler = logging.StreamHandler()
_handler.setFormatter(
    logging.Formatter(
        "%(asctime)s %(levelname)-8s %(name)s: %(message)s", datefmt="%Y-%m-%dT%H:%M:%S"
    )
)
logging.basicConfig(handlers=[_handler], level=logging.INFO, force=True)

for _name in ("uvicorn", "uvicorn.access", "uvicorn.error"):
    _uvlog = logging.getLogger(_name)
    _uvlog.handlers = [_handler]
    _uvlog.propagate = False

log = logging.getLogger(__name__)

_scheduler = AsyncIOScheduler(timezone=ZoneInfo("America/Sao_Paulo"))


async def _run_all_agents() -> None:
    from app.models.agent import Agent
    from app.services.agent_service import rebalance_agent_portfolio

    db = SessionLocal()
    try:
        agents = db.query(Agent).filter(Agent.status == AgentStatus.ACTIVE).all()
        for agent in agents:
            try:
                await asyncio.to_thread(rebalance_agent_portfolio, db, agent)
            except Exception:
                log.exception("Scheduled rebalance failed for agent %s", agent.id)
    finally:
        db.close()


async def _refresh_prices() -> None:
    from app.services.price_cache import refresh_recent

    db = SessionLocal()
    try:
        result = await asyncio.to_thread(refresh_recent, db)
        log.info("Scheduled price refresh complete: %s", result)
    except Exception:
        log.exception("Scheduled price refresh failed")
    finally:
        db.close()


_SAO_PAULO = ZoneInfo("America/Sao_Paulo")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Seed users and agents on every startup (idempotent)
    db = SessionLocal()
    try:
        from app.services.seed import seed_users, seed_agents

        seed_users(db)
        seed_agents(db)
    except Exception:
        log.exception("Seed failed")
    finally:
        db.close()

    _scheduler.add_job(
        _run_all_agents,
        CronTrigger(day_of_week="mon", hour=9, minute=0, timezone=_SAO_PAULO),
    )
    # Refresh prices every :30 during B3 market hours, Mon–Fri 10:30–17:30 São Paulo
    _scheduler.add_job(
        _refresh_prices,
        CronTrigger(day_of_week="mon-fri", hour="10-17", minute=30, timezone=_SAO_PAULO),
    )
    _scheduler.start()
    yield
    _scheduler.shutdown()


app = FastAPI(title="Stock Portfolio", version="0.2.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)


@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/sentry-debug")
async def trigger_error():
    division_by_zero = 1 / 0