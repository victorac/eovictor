from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.agent import Agent
from app.models.asset import Asset, AssetType
from app.models.user import User
from app.services.average_price import get_position_history

router = APIRouter(prefix="/assets", tags=["assets"])


class AssetIn(BaseModel):
    ticker: str
    name: str | None = None
    asset_type: AssetType


class AssetOut(BaseModel):
    id: int
    ticker: str
    name: str | None
    asset_type: AssetType
    model_config = {"from_attributes": True}


@router.get("/", response_model=list[AssetOut])
def list_assets(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    return db.query(Asset).order_by(Asset.ticker).all()


@router.get("/{ticker}/history")
def get_asset_history(
    ticker: str,
    request: Request,
    agent_id: int | None = None,
    db: Session = Depends(get_db),
):
    asset = db.query(Asset).filter(Asset.ticker == ticker.upper()).first()
    if not asset:
        raise HTTPException(404, "Asset not found")

    if agent_id is not None:
        agent = db.query(Agent).filter(Agent.id == agent_id).first()
        if not agent:
            raise HTTPException(404, "Agent not found")
        user_id = agent.virtual_user_id
    else:
        # Require auth for own portfolio history
        from app.auth import get_current_user as _get_current_user
        try:
            current_user = _get_current_user(request, db)
            user_id = current_user.id
        except Exception:
            raise HTTPException(401, "Not authenticated")

    final_pos, steps = get_position_history(db, user_id, ticker)
    return {
        "asset": {"ticker": asset.ticker, "name": asset.name, "asset_type": asset.asset_type.value},
        "current": final_pos.snapshot(),
        "steps": steps,
    }


@router.post("/", response_model=AssetOut, status_code=201)
def create_asset(
    body: AssetIn,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    if db.query(Asset).filter(Asset.ticker == body.ticker.upper()).first():
        raise HTTPException(400, f"Asset {body.ticker} already exists")
    asset = Asset(ticker=body.ticker.upper(), name=body.name, asset_type=body.asset_type)
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset


@router.patch("/{asset_id}", response_model=AssetOut)
def update_asset(
    asset_id: int,
    body: AssetIn,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(404, "Asset not found")
    asset.name = body.name
    asset.asset_type = body.asset_type
    db.commit()
    db.refresh(asset)
    return asset
