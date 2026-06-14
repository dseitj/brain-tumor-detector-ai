from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional

from database import get_db
from auth import hash_password, verify_password, create_access_token
import models

router = APIRouter(tags=["Auth"])


class RegisterRequest(BaseModel):
    full_name: str
    email: str
    password: str
    role: str = "doctor"


def save_log(db: Session, user_id: int, action: str, details: str = ""):
    log = models.Log(user_id=user_id, action=action, details=details)
    db.add(log)
    db.commit()


@router.post("/register")
def register(body: RegisterRequest, db: Session = Depends(get_db)):
    if db.query(models.User).filter(models.User.email == body.email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    user = models.User(
        full_name=body.full_name,
        email=body.email,
        hashed_password=hash_password(body.password),
        role=body.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    save_log(db, user.id, "register", f"{user.email} registered")
    return {"message": "User registered successfully", "user_id": user.id}


@router.post("/login")
def login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db)
):
    user = db.query(models.User).filter(models.User.email == form_data.username).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = create_access_token({"sub": user.email, "role": user.role})
    save_log(db, user.id, "login", f"{user.email} logged in")
    return {"access_token": token, "token_type": "bearer", "role": user.role}