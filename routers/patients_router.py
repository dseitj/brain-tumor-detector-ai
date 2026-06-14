import json
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional

from database import get_db
from auth import get_current_user
import models

router = APIRouter(prefix="/patients", tags=["Patients"])


class PatientCreate(BaseModel):
    full_name: str
    patient_id: Optional[str] = None
    date_of_birth: Optional[str] = None
    gender: Optional[str] = None
    notes: Optional[str] = None


class PatientUpdate(BaseModel):
    full_name: Optional[str] = None
    patient_id: Optional[str] = None
    date_of_birth: Optional[str] = None
    gender: Optional[str] = None
    notes: Optional[str] = None


def _patient_row(p: models.Patient, scan_count: int) -> dict:
    return {
        "id":            p.id,
        "full_name":     p.full_name,
        "patient_id":    p.patient_id,
        "date_of_birth": p.date_of_birth,
        "gender":        p.gender,
        "notes":         p.notes,
        "scan_count":    scan_count,
        "created_at":    p.created_at,
    }


def _scan_summary(s: models.Scan) -> dict:
    return {
        "scan_id":          s.id,
        "status":           s.status,
        "result":           s.result,
        "tumor_type":       s.tumor_type,
        "tumor_type_probs": json.loads(s.tumor_type_probs) if s.tumor_type_probs else None,
        "tumor_percentage": s.tumor_percentage,
        "confidence":       s.confidence,
        "location_map":     s.location_map,
        "prediction_nii":   s.prediction_nii,
        "uploaded_at":      s.uploaded_at,
    }


@router.post("")
def create_patient(
    body: PatientCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    patient = models.Patient(
        full_name=body.full_name,
        patient_id=body.patient_id,
        date_of_birth=body.date_of_birth,
        gender=body.gender,
        notes=body.notes,
        user_id=current_user.id,
    )
    db.add(patient)
    db.commit()
    db.refresh(patient)
    return _patient_row(patient, 0)


@router.get("")
def list_patients(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    patients = (
        db.query(models.Patient)
        .filter(models.Patient.user_id == current_user.id)
        .order_by(models.Patient.created_at.desc())
        .all()
    )
    return [_patient_row(p, len(p.scans)) for p in patients]


@router.get("/{patient_id}")
def get_patient(
    patient_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    patient = (
        db.query(models.Patient)
        .filter(models.Patient.id == patient_id, models.Patient.user_id == current_user.id)
        .first()
    )
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    result = _patient_row(patient, len(patient.scans))
    result["scans"] = [_scan_summary(s) for s in patient.scans]
    return result


@router.patch("/{patient_id}")
def update_patient(
    patient_id: int,
    body: PatientUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    patient = (
        db.query(models.Patient)
        .filter(models.Patient.id == patient_id, models.Patient.user_id == current_user.id)
        .first()
    )
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    if body.full_name     is not None: patient.full_name     = body.full_name
    if body.patient_id    is not None: patient.patient_id    = body.patient_id
    if body.date_of_birth is not None: patient.date_of_birth = body.date_of_birth
    if body.gender        is not None: patient.gender        = body.gender
    if body.notes         is not None: patient.notes         = body.notes

    db.commit()
    db.refresh(patient)
    return _patient_row(patient, len(patient.scans))


@router.delete("/{patient_id}")
def delete_patient(
    patient_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    patient = (
        db.query(models.Patient)
        .filter(models.Patient.id == patient_id, models.Patient.user_id == current_user.id)
        .first()
    )
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    # Unlink scans before deleting
    for scan in patient.scans:
        scan.patient_id = None
    db.commit()

    db.delete(patient)
    db.commit()
    return {"message": f"Patient {patient_id} deleted successfully"}
