from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, Text
from sqlalchemy.orm import relationship
from database import Base
import datetime

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String)
    email = Column(String, unique=True, index=True)
    hashed_password = Column(String)
    role = Column(String, default="doctor")  # "doctor" or "admin"
    specialty = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    scans = relationship("Scan", back_populates="owner")
    logs = relationship("Log", back_populates="user")
    patients = relationship("Patient", back_populates="owner")


class Scan(Base):
    __tablename__ = "scans"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String)
    filepath = Column(String)
    result = Column(String, nullable=True)       # "Tumor detected" or "No tumor"
    location_map = Column(String, nullable=True) # path to output image
    tumor_percentage = Column(Float,   nullable=True)
    confidence       = Column(Float,   nullable=True)
    prediction_nii   = Column(String,  nullable=True)
    tumor_type       = Column(String,  nullable=True)   # "glioma" / "meningioma" etc.
    tumor_type_probs = Column(Text,    nullable=True)   # stored as JSON string
    gradcam_nii = Column(String, nullable=True)
    status = Column(String, default="pending")   # pending / done / failed
    uploaded_at = Column(DateTime, default=datetime.datetime.utcnow)
    user_id = Column(Integer, ForeignKey("users.id"))
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=True)

    owner = relationship("User", back_populates="scans")
    patient = relationship("Patient", back_populates="scans")
    prediction = relationship("Prediction", back_populates="scan",
                          uselist=False, cascade="all, delete-orphan")
    
class Prediction(Base):
    __tablename__ = "predictions"

    id               = Column(Integer, primary_key=True, index=True)
    scan_id          = Column(Integer, ForeignKey("scans.id"), unique=True, nullable=False)
    result           = Column(String,  nullable=False)
    tumor_type       = Column(String,  nullable=True)
    tumor_type_probs = Column(Text,    nullable=True)   # JSON string
    tumor_voxels     = Column(Integer, nullable=True)
    tumor_percentage = Column(Float,   nullable=True)
    confidence       = Column(Float,   nullable=True)
    location_map     = Column(String,  nullable=True)
    prediction_nii   = Column(String,  nullable=True)
    explanation      = Column(Text,    nullable=True)
    gradcam_nii      = Column(String,  nullable=True)
    notes            = Column(Text,    nullable=True)
    created_at       = Column(DateTime, default=datetime.datetime.utcnow)

    scan = relationship("Scan", back_populates="prediction")


class Log(Base):
    __tablename__ = "logs"

    id = Column(Integer, primary_key=True, index=True)
    action = Column(String)        # e.g. "login", "upload_scan", "prediction_done"
    details = Column(Text)         # any extra info
    timestamp = Column(DateTime, default=datetime.datetime.utcnow)
    user_id = Column(Integer, ForeignKey("users.id"))

    user = relationship("User", back_populates="logs")


class Patient(Base):
    __tablename__ = "patients"

    id            = Column(Integer, primary_key=True, index=True)
    full_name     = Column(String,  nullable=False)
    patient_id    = Column(String,  nullable=True)   # hospital record ID
    date_of_birth = Column(String,  nullable=True)   # "YYYY-MM-DD"
    gender        = Column(String,  nullable=True)   # Male/Female/Other
    notes         = Column(Text,    nullable=True)
    created_at    = Column(DateTime, default=datetime.datetime.utcnow)
    user_id       = Column(Integer, ForeignKey("users.id"))

    owner = relationship("User", back_populates="patients")
    scans = relationship("Scan", back_populates="patient")