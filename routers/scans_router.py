from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional
import os
import shutil
import datetime
import json

from database import get_db
from auth import get_current_user
import models
from predictions import predict_scan

router = APIRouter(tags=["Scans"])


class NotesRequest(BaseModel):
    notes: str

class AssignPatientRequest(BaseModel):
    patient_id: Optional[int] = None


def save_log(db: Session, user_id: int, action: str, details: str = ""):
    log = models.Log(user_id=user_id, action=action, details=details)
    db.add(log)
    db.commit()


@router.post("/upload-scan")
async def upload_scan(
    t1:    UploadFile = File(...),
    t2:    UploadFile = File(...),
    flair: UploadFile = File(None),
    t1ce:  UploadFile = File(None),
    db:    Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    timestamp = datetime.datetime.utcnow().strftime("%Y%m%d%H%M%S")
    scan_dir = os.path.join("uploads", f"user_{current_user.id}_{timestamp}")
    os.makedirs(scan_dir, exist_ok=True)

    def _nii_ext(upload: UploadFile) -> str:
        name = upload.filename or ""
        return ".nii.gz" if name.endswith(".nii.gz") else ".nii"

    t1_path = os.path.join(scan_dir, f"t1{_nii_ext(t1)}")
    with open(t1_path, "wb") as f:
        shutil.copyfileobj(t1.file, f)

    t2_path = os.path.join(scan_dir, f"t2{_nii_ext(t2)}")
    with open(t2_path, "wb") as f:
        shutil.copyfileobj(t2.file, f)

    flair_path = None
    if flair and flair.filename:
        flair_path = os.path.join(scan_dir, f"flair{_nii_ext(flair)}")
        with open(flair_path, "wb") as f:
            shutil.copyfileobj(flair.file, f)

    t1ce_path = None
    if t1ce and t1ce.filename:
        t1ce_path = os.path.join(scan_dir, f"t1ce{_nii_ext(t1ce)}")
        with open(t1ce_path, "wb") as f:
            shutil.copyfileobj(t1ce.file, f)

    # Validate that uploaded files are readable NIfTI files
    def _validate_nii(path: str, label: str):
        if not path or not os.path.exists(path):
            return
        if os.path.getsize(path) < 348:  # NIfTI header is at least 348 bytes
            raise HTTPException(
                status_code=400,
                detail=f"File '{label}' is too small to be a valid NIfTI file. Please upload a .nii or .nii.gz file."
            )
        # Check NIfTI magic bytes
        with open(path, "rb") as fh:
            header = fh.read(4)
        # NIfTI-1: first 4 bytes are sizeof_hdr = 348 (little-endian: \x5c\x01\x00\x00)
        # NIfTI-2: first 4 bytes = 540 (\x1c\x02\x00\x00)
        # gzip: first 2 bytes = \x1f\x8b
        valid = (
            header[:2] == b'\x1f\x8b' or          # .nii.gz (gzip)
            header[:4] == b'\x5c\x01\x00\x00' or  # NIfTI-1 little-endian
            header[:4] == b'\x00\x00\x01\x5c' or  # NIfTI-1 big-endian
            header[:4] == b'\x1c\x02\x00\x00'     # NIfTI-2
        )
        if not valid:
            raise HTTPException(
                status_code=400,
                detail=f"File '{label}' does not appear to be a valid NIfTI file (.nii or .nii.gz). Got file with header: {header.hex()}"
            )

    _validate_nii(t1_path, "T1")
    _validate_nii(t2_path, "T2")
    if flair_path:
        _validate_nii(flair_path, "FLAIR")
    if t1ce_path:
        _validate_nii(t1ce_path, "T1CE")

    scan = models.Scan(
        filename=scan_dir,
        filepath=scan_dir,
        status="pending",
        user_id=current_user.id,
    )
    db.add(scan)
    db.commit()
    db.refresh(scan)
    save_log(db, current_user.id, "upload_scan", f"Scan {scan.id} uploaded")

    try:
        pred = predict_scan([t1_path, t2_path, flair_path, t1ce_path], scan_dir)

        scan.result           = pred["result"]
        scan.tumor_percentage = pred["tumor_percentage"]
        scan.confidence       = pred["confidence"]
        scan.location_map     = pred["location_map"]
        scan.prediction_nii   = pred["prediction_nii"]
        scan.tumor_type       = pred["tumor_type"]
        scan.tumor_type_probs = json.dumps(pred["tumor_type_probs"])
        scan.gradcam_nii      = pred.get("gradcam_nii")
        scan.status           = "done"

        prediction_record = models.Prediction(
            scan_id          = scan.id,
            result           = pred["result"],
            tumor_type       = pred["tumor_type"],
            tumor_type_probs = json.dumps(pred["tumor_type_probs"]),
            tumor_voxels     = pred["tumor_voxels"],
            tumor_percentage = pred["tumor_percentage"],
            confidence       = pred["confidence"],
            location_map     = pred["location_map"],
            prediction_nii   = pred["prediction_nii"],
            gradcam_nii      = pred.get("gradcam_nii"),
        )
        db.add(prediction_record)
        db.commit()

        save_log(db, current_user.id, "prediction_done",
                 f"Scan {scan.id}: {pred['result']} — {pred['tumor_type']} ({pred['tumor_percentage']}%)")

        return {
            "message":          "Scan uploaded and analyzed successfully",
            "scan_id":          scan.id,
            "result":           pred["result"],
            "tumor_type":       pred["tumor_type"],
            "tumor_type_probs": pred["tumor_type_probs"],
            "tumor_percentage": pred["tumor_percentage"],
            "confidence":       pred["confidence"],
            "location_map":     pred["location_map"],
            "prediction_nii":   pred["prediction_nii"],
        }

    except Exception as e:
        scan.status = "failed"
        db.commit()
        save_log(db, current_user.id, "prediction_failed", str(e))
        raise HTTPException(status_code=500, detail=f"Prediction failed: {str(e)}")


@router.get("/my-scans")
def get_my_scans(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    scans = (
        db.query(models.Scan)
        .filter(models.Scan.user_id == current_user.id)
        .order_by(models.Scan.uploaded_at.desc())
        .all()
    )
    return [
        {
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
        for s in scans
    ]


@router.get("/scans/{scan_id}")
def get_scan_detail(
    scan_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    scan = (
        db.query(models.Scan)
        .filter(
            models.Scan.id == scan_id,
            models.Scan.user_id == current_user.id,
        )
        .first()
    )
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")

    prediction = None
    if scan.prediction:
        p = scan.prediction
        prediction = {
            "result":           p.result,
            "tumor_type":       p.tumor_type,
            "tumor_type_probs": json.loads(p.tumor_type_probs) if p.tumor_type_probs else None,
            "tumor_voxels":     p.tumor_voxels,
            "tumor_percentage": p.tumor_percentage,
            "confidence":       p.confidence,
            "location_map":     p.location_map,
            "prediction_nii":   p.prediction_nii,
            "gradcam_nii":      p.gradcam_nii,
            "explanation":      p.explanation,
            "notes":            p.notes,
            "created_at":       p.created_at,
        }

    return {
        "scan_id":          scan.id,
        "status":           scan.status,
        "result":           scan.result,
        "tumor_type":       scan.tumor_type,
        "tumor_type_probs": json.loads(scan.tumor_type_probs) if scan.tumor_type_probs else None,
        "tumor_percentage": scan.tumor_percentage,
        "confidence":       scan.confidence,
        "location_map":     scan.location_map,
        "prediction_nii":   scan.prediction_nii,
        "gradcam_nii":      scan.gradcam_nii,
        "uploaded_at":      scan.uploaded_at,
        "filepath":         scan.filepath,
        "patient_id":       scan.patient_id,
        "prediction":       prediction,
    }


@router.delete("/scans/{scan_id}")
def delete_scan(
    scan_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    scan = (
        db.query(models.Scan)
        .filter(
            models.Scan.id == scan_id,
            models.Scan.user_id == current_user.id,
        )
        .first()
    )
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")

    if scan.filepath and os.path.exists(scan.filepath):
        shutil.rmtree(scan.filepath, ignore_errors=True)

    db.delete(scan)
    db.commit()
    save_log(db, current_user.id, "delete_scan", f"Scan {scan_id} deleted")
    return {"message": f"Scan {scan_id} deleted successfully"}


@router.patch("/scans/{scan_id}/notes")
def update_scan_notes(
    scan_id: int,
    body: NotesRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    scan = (
        db.query(models.Scan)
        .filter(models.Scan.id == scan_id, models.Scan.user_id == current_user.id)
        .first()
    )
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    if not scan.prediction:
        raise HTTPException(status_code=400, detail="Scan has no prediction record yet")
    scan.prediction.notes = body.notes
    db.commit()
    return {"notes": scan.prediction.notes}


@router.patch("/scans/{scan_id}/assign-patient")
def assign_patient(
    scan_id: int,
    body: AssignPatientRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    scan = (
        db.query(models.Scan)
        .filter(models.Scan.id == scan_id, models.Scan.user_id == current_user.id)
        .first()
    )
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")

    if body.patient_id is not None:
        patient = (
            db.query(models.Patient)
            .filter(models.Patient.id == body.patient_id, models.Patient.user_id == current_user.id)
            .first()
        )
        if not patient:
            raise HTTPException(status_code=404, detail="Patient not found")

    scan.patient_id = body.patient_id
    db.commit()
    return {"patient_id": scan.patient_id}