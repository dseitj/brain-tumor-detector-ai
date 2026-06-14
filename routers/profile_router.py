from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional

from database import get_db
from auth import get_current_user
import models

router = APIRouter(tags=["Profile"])


class UpdateProfileRequest(BaseModel):
    full_name: Optional[str] = None
    specialty: Optional[str] = None
    phone: Optional[str] = None


def save_log(db: Session, user_id: int, action: str, details: str = ""):
    log = models.Log(user_id=user_id, action=action, details=details)
    db.add(log)
    db.commit()


@router.get("/me")
def get_me(current_user: models.User = Depends(get_current_user)):
    return {
        "id":         current_user.id,
        "full_name":  current_user.full_name,
        "email":      current_user.email,
        "role":       current_user.role,
        "created_at": current_user.created_at,
    }


@router.patch("/me")
def update_me(
    body: UpdateProfileRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if body.full_name is not None:
        current_user.full_name = body.full_name
    if body.specialty is not None:
        current_user.specialty = body.specialty
    if body.phone is not None:
        current_user.phone = body.phone
    db.commit()
    db.refresh(current_user)
    save_log(db, current_user.id, "update_profile", f"{current_user.email} updated profile")
    return {
        "id":         current_user.id,
        "full_name":  current_user.full_name,
        "email":      current_user.email,
        "role":       current_user.role,
        "created_at": current_user.created_at,
    }