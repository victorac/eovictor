import json
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.user import User
from app.models.user_profile import UserProfile

router = APIRouter(prefix="/settings", tags=["settings"])


class ProfileIn(BaseModel):
    full_name: str = ""
    cpf: str = ""
    account: str = ""
    address: str = ""
    extra: list[str] = []


def _to_out(p: UserProfile | None) -> ProfileIn:
    if not p:
        return ProfileIn()
    return ProfileIn(
        full_name=p.full_name or "",
        cpf=p.cpf or "",
        account=p.account or "",
        address=p.address or "",
        extra=json.loads(p.extra) if p.extra else [],
    )


@router.get("/profile", response_model=ProfileIn)
def get_profile(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    return _to_out(current_user.profile)


@router.put("/profile", response_model=ProfileIn)
def update_profile(
    body: ProfileIn,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    p = current_user.profile
    if not p:
        p = UserProfile(user_id=current_user.id)
        db.add(p)
    p.full_name = body.full_name or None
    p.cpf = body.cpf or None
    p.account = body.account or None
    p.address = body.address or None
    p.extra = json.dumps(body.extra) if body.extra else None
    db.commit()
    db.refresh(p)
    return _to_out(p)
