# NeuraScan — AI-Powered Brain Tumor Detection System

NeuraScan is a full-stack medical web application for AI-assisted brain tumor detection and classification from multi-modal MRI scans. 

## Application Interface

![Application Screenshot](assets/interface.png)

## Example Output

![Tumor Detection Result](assets/output.png)

## 3D Grad-CAM Viewer

![Multiplanar View](assets/gradcam_multiplanar.png)

![3D Render View](assets/gradcam_3d.png)

---

## What it does

- Accepts multi-modal MRI brain scans in NIfTI format (`.nii` / `.nii.gz`)
- Runs a 3D Attention U-Net model to detect tumor presence and classify tumor type
- Produces a three-panel location map (brain scan, tumor overlay, Grad-CAM attention), prediction NIfTI mask, and an interactive 3D HTML viewer
- Generates AI-written clinical interpretations via GPT-4o
- Exports polished PDF clinical reports (ReportLab)
- Surfaces recent brain-tumor research articles from PubMed
- Manages a patient registry with scan history per patient
- Provides role-based access for **doctors** and **hospital administrators**
- Logs all user activity for audit purposes

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.11+, FastAPI |
| Database | PostgreSQL + SQLAlchemy |
| Authentication | JWT (HS256, 8-hour tokens), bcrypt |
| AI Model | 3D Attention U-Net (PyTorch) |
| Explainability | Grad-CAM (3D) |
| Medical Imaging | NiBabel, SimpleITK |
| 3D Visualization | Plotly, scikit-image (marching cubes) |
| PDF Reports | ReportLab |
| AI Explanations | OpenAI GPT-4o |
| Medical News | NCBI PubMed E-utilities API |
| Frontend | React (served as SPA from `frontend/dist/`) |

---

## System Architecture

![Architecture](assets/architecture.png)


---

## AI Model

The detection model is a **3D Attention U-Net** trained on merged BraTS 2023 datasets (glioma, meningioma, metastasis, and healthy controls).

### Architecture

- **Encoder**: 5 levels of `DoubleConv` blocks with `MaxPool3d` downsampling (16 → 32 → 64 → 128 → 256 channels)
- **Decoder**: 4 upsampling stages with `ConvTranspose3d` + attention gates that suppress irrelevant activations from skip connections
- **Dual-head output**:
  - *Segmentation head* — single-channel sigmoid output producing a voxel-wise tumor probability map
  - *Classification head* — multi-class softmax over tumor types (healthy / glioma / meningioma / metastasis), fusing bottleneck features, mid-level features, modality statistics, and a stats projection branch
- **Modality embedding** — learnable per-modality bias allows the model to down-weight missing input channels at inference

### Preprocessing

1. Resample to 1 mm isotropic spacing (SimpleITK)
2. Center-crop or zero-pad to 128 × 128 × 128
3. Percentile (1st–99th) clipping + z-score normalization per modality

### Inference outputs per scan

| File | Description |
|---|---|
| `prediction.nii.gz` | Binary segmentation mask (NIfTI) |
| `gradcam.nii.gz` | 3D Grad-CAM activation volume (NIfTI) |
| `t1_viewer.nii.gz` | Preprocessed T1 in 128³/1 mm space for 3D viewer alignment |
| `composite_3d.nii.gz` | Single NIfTI encoding brain tissue (0.10–0.45) and top-15% Grad-CAM activation (0.65–1.00) |
| `brain_surface.obj` | Smooth brain surface mesh (marching cubes) |
| `activation_surface.obj` | Grad-CAM activation blob mesh |
| `viewer_3d.html` | Self-contained interactive Plotly 3D point-cloud viewer |
| `location_map.png` | Three-panel 2D overview (FLAIR slice / tumor overlay / Grad-CAM heatmap) |

### Numerical outputs

- `result` — `"Tumor detected"` or `"No tumor detected"`
- `tumor_type` — predicted class: `healthy`, `glioma`, `meningioma`, or `metastasis`
- `tumor_type_probs` — softmax probability for each class
- `tumor_voxels` — number of voxels classified as tumor
- `tumor_percentage` — tumor volume as % of the 128³ analysis space
- `confidence` — mean sigmoid probability inside the tumor mask

> **Model file**: `epoch_048.pt` is not included in this repository due to size. Set the `MODEL_PATH` environment variable to its location. Contact the author for access.

---

## API Reference

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/register` | Register a new user (`role`: `"doctor"` or `"admin"`) |
| POST | `/login` | OAuth2 password flow — returns a Bearer token |

### Profile

| Method | Endpoint | Description |
|---|---|---|
| GET | `/me` | Get current user profile |
| PATCH | `/me` | Update full name, specialty, phone |
| PATCH | `/me/password` | Change password |

### Scans

| Method | Endpoint | Description |
|---|---|---|
| POST | `/upload-scan` | Upload T1, T2, FLAIR, T1ce NIfTI files and run inference |
| GET | `/my-scans` | List all scans for the current user |
| GET | `/scans/{id}` | Detailed scan result including prediction record |
| DELETE | `/scans/{id}` | Delete scan and uploaded files |
| PATCH | `/scans/{id}/notes` | Add or update clinical notes on a prediction |
| PATCH | `/scans/{id}/assign-patient` | Link a scan to a patient record |
| GET | `/scans/{id}/report` | Download a PDF clinical report |
| GET | `/scans/{id}/explanation` | Get or generate a GPT-4o clinical interpretation |

### Patients

| Method | Endpoint | Description |
|---|---|---|
| POST | `/patients` | Create a patient record |
| GET | `/patients` | List all patients for the current user |
| GET | `/patients/{id}` | Patient detail with linked scans |
| PATCH | `/patients/{id}` | Update patient demographics |
| DELETE | `/patients/{id}` | Delete patient (scans are unlinked, not deleted) |

### Admin (admin role required)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/admin/users` | List all registered users |
| GET | `/admin/logs` | Full activity log |
| GET | `/admin/stats` | Aggregate statistics (users, scans, detection rate) |
| PATCH | `/admin/users/{id}/role` | Promote or demote a user's role |
| DELETE | `/admin/users/{id}` | Delete a user account |

### Other

| Method | Endpoint | Description |
|---|---|---|
| GET | `/news` | Recent PubMed articles on brain tumors (1-hour cache) |

---

## Project Structure

```
brain-tumor-api-last/
├── main.py               # FastAPI app, router registration, SPA fallback
├── auth.py               # JWT creation and verification, bcrypt
├── database.py           # SQLAlchemy engine, session factory
├── models.py             # ORM models: User, Scan, Prediction, Log, Patient
├── predictions.py        # Model architecture, preprocessing, inference, visualization
├── routers/
│   ├── auth_router.py
│   ├── profile_router.py
│   ├── scans_router.py
│   ├── admin_router.py
│   ├── patients_router.py
│   ├── report_router.py
│   ├── news_router.py
│   └── explanation_router.py
├── frontend/dist/        # Built React SPA (served by FastAPI)
├── .env.example
└── assets/               # README screenshots
```

---

## Setup

### Prerequisites

- Python 3.11+
- PostgreSQL running locally (or set `DATABASE_URL` to a remote instance)
- Model checkpoint file (`epoch_048.pt` by default)

### Installation

```bash
pip install -r requirements.txt
```

### Environment variables

Copy `.env.example` to `.env` and fill in the values:

```env
SECRET_KEY=your-secret-key
DATABASE_URL=postgresql://postgres:password@localhost:5432/braintumor
MODEL_PATH=epoch_048.pt
OPENAI_API_KEY=sk-...          # required for AI clinical explanations
PUBMED_API_KEY=                # optional — increases PubMed rate limit
```

### Run

```bash
# Windows
.\start.ps1

# or directly
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

The API will be available at `http://localhost:8000`.  
Interactive docs: `http://localhost:8000/docs`

---

## Roles

| Role | Capabilities |
|---|---|
| `doctor` | Upload and view own scans, manage own patients, download reports, request AI explanations |
| `admin` | All doctor capabilities + view all users, all logs, system stats, change roles, delete accounts |


