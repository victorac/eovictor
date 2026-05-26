import hashlib
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi import Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import (
    create_access_token,
    create_refresh_token,
    clear_auth_cookies,
    get_current_user,
    hash_password,
    require_admin,
    set_auth_cookies,
    verify_password,
)
from app.database import get_db
from app.models.refresh_token import RefreshToken
from app.models.user import User

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginIn(BaseModel):
    email: str
    password: str


class RegisterIn(BaseModel):
    email: str
    password: str


def _user_out(user: User) -> dict:
    return {"id": user.id, "email": user.email, "is_admin": user.is_admin}


@router.get("/me")
def me(current_user: Annotated[User, Depends(get_current_user)]):
    return _user_out(current_user)


@router.post("/token")
def login(
    body: LoginIn,
    response: Response,
    db: Session = Depends(get_db),
):
    """Cookie-based login. Accepts JSON {email, password}."""
    user = db.query(User).filter(User.email == body.email.lower()).first()
    if not user or not verify_password(body.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciais inválidas",
        )

    access_token = create_access_token(user)
    refresh_value = create_refresh_token(user, db)
    db.commit()

    set_auth_cookies(response, access_token, refresh_value)
    return _user_out(user)


@router.post("/refresh")
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    token_value = request.cookies.get("refresh_token")
    if not token_value:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No refresh token")

    token_hash = hashlib.sha256(token_value.encode()).hexdigest()
    rt = (
        db.query(RefreshToken)
        .filter(
            RefreshToken.token_hash == token_hash,
            RefreshToken.revoked == False,  # noqa: E712
            RefreshToken.expires_at > datetime.now(timezone.utc),
        )
        .first()
    )
    if not rt:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired refresh token")

    rt.revoked = True
    user = db.get(User, rt.user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    access_token = create_access_token(user)
    new_refresh_value = create_refresh_token(user, db)
    db.commit()

    set_auth_cookies(response, access_token, new_refresh_value)
    return _user_out(user)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token_value = request.cookies.get("refresh_token")
    if token_value:
        token_hash = hashlib.sha256(token_value.encode()).hexdigest()
        rt = db.query(RefreshToken).filter(RefreshToken.token_hash == token_hash).first()
        if rt:
            rt.revoked = True
            db.commit()
    clear_auth_cookies(response)
    return {"status": "ok"}



@router.post("/register", status_code=201)
def register(
    body: RegisterIn,
    _admin: Annotated[User, Depends(require_admin)],
    db: Session = Depends(get_db),
):
    """Create a new user account. Admin only."""
    if db.query(User).filter(User.email == body.email.lower()).first():
        raise HTTPException(400, "Email already registered")
    user = User(email=body.email.lower(), hashed_password=hash_password(body.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return _user_out(user)
