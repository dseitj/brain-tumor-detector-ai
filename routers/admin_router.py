from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from auth import get_current_user
import models

router = APIRouter(prefix="/admin", tags=["Admin"])


@router.get("/users")
def get_all_users(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admins only")
    users = db.query(models.User).order_by(models.User.created_at.desc()).all()
    return [
        {
            "id":         u.id,
            "full_name":  u.full_name,
            "email":      u.email,
            "role":       u.role,
            "specialty":  u.specialty,
            "phone":      u.phone,
            "created_at": u.created_at,
            "scan_count": len(u.scans),
        }
        for u in users
    ]


@router.get("/logs")
def get_all_logs(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admins only")
    logs = db.query(models.Log).order_by(models.Log.timestamp.desc()).all()
    return [
        {
            "id":        l.id,
            "action":    l.action,
            "details":   l.details,
            "timestamp": l.timestamp,
            "user_id":   l.user_id,
        }
        for l in logs
    ]