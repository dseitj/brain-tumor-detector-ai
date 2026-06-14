import io
import json
import os
import datetime

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from database import get_db
from auth import get_current_user
import models

from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import cm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    HRFlowable, KeepTogether
)
from reportlab.platypus import Image as RLImage
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT

router = APIRouter(tags=["Reports"])

TEAL    = colors.HexColor("#14b8a6")
DARK    = colors.HexColor("#0f172a")
MUTED   = colors.HexColor("#64748b")
DANGER  = colors.HexColor("#ef4444")
WARN    = colors.HexColor("#f59e0b")
SUCCESS = colors.HexColor("#22c55e")
LIGHT   = colors.HexColor("#f1f5f9")
WHITE   = colors.white


def _risk_color(level: str):
    return {
        "High":     DANGER,
        "Moderate": WARN,
        "Low":      TEAL,
        "None":     MUTED,
    }.get(level, MUTED)


def _build_styles():
    base = getSampleStyleSheet()
    styles = {}

    styles["title"] = ParagraphStyle(
        "title", parent=base["Normal"],
        fontSize=22, textColor=TEAL, fontName="Helvetica-Bold",
        spaceAfter=2,
    )
    styles["subtitle"] = ParagraphStyle(
        "subtitle", parent=base["Normal"],
        fontSize=10, textColor=MUTED, fontName="Helvetica",
        spaceAfter=8,
    )
    styles["section"] = ParagraphStyle(
        "section", parent=base["Normal"],
        fontSize=9, textColor=TEAL, fontName="Helvetica-Bold",
        textTransform="uppercase", spaceBefore=14, spaceAfter=4,
    )
    styles["body"] = ParagraphStyle(
        "body", parent=base["Normal"],
        fontSize=10, textColor=DARK, fontName="Helvetica",
        leading=15, spaceAfter=4,
    )
    styles["small"] = ParagraphStyle(
        "small", parent=base["Normal"],
        fontSize=8, textColor=MUTED, fontName="Helvetica",
        leading=12,
    )
    styles["bold"] = ParagraphStyle(
        "bold", parent=base["Normal"],
        fontSize=10, textColor=DARK, fontName="Helvetica-Bold",
    )
    styles["bullet"] = ParagraphStyle(
        "bullet", parent=base["Normal"],
        fontSize=10, textColor=DARK, fontName="Helvetica",
        leading=15, leftIndent=12, spaceAfter=3,
    )
    return styles


def _metric_table(rows: list[tuple[str, str]], highlight_col: int | None = None):
    data = [[Paragraph(k, ParagraphStyle("k", fontSize=9, textColor=MUTED, fontName="Helvetica")),
             Paragraph(v, ParagraphStyle("v", fontSize=11, textColor=DARK, fontName="Helvetica-Bold"))]
            for k, v in rows]
    t = Table(data, colWidths=[5 * cm, 9 * cm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), LIGHT),
        ("ROWBACKGROUNDS", (0, 0), (-1, -1), [LIGHT, WHITE]),
        ("GRID",       (0, 0), (-1, -1), 0.25, colors.HexColor("#e2e8f0")),
        ("TOPPADDING",    (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING",   (0, 0), (-1, -1), 8),
    ]))
    return t


@router.get("/scans/{scan_id}/report")
def download_report(
    scan_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Generate and download a clinical PDF report for a completed scan."""
    scan = (
        db.query(models.Scan)
        .filter(models.Scan.id == scan_id, models.Scan.user_id == current_user.id)
        .first()
    )
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    if scan.status != "done":
        raise HTTPException(status_code=400, detail="Report only available for completed scans")

    styles = _build_styles()
    buf = io.BytesIO()

    doc = SimpleDocTemplate(
        buf, pagesize=A4,
        leftMargin=2 * cm, rightMargin=2 * cm,
        topMargin=2 * cm, bottomMargin=2 * cm,
        title=f"NeuraScan Report — Scan #{scan_id}",
        author="NeuraScan AI",
    )

    story = []

    # Header
    generated_at = datetime.datetime.utcnow().strftime("%d %b %Y, %H:%M UTC")
    scan_date = scan.uploaded_at.strftime("%d %b %Y, %H:%M") if scan.uploaded_at else "—"

    header_data = [[
        Paragraph("NeuraScan", styles["title"]),
        Paragraph(f"Generated: {generated_at}", ParagraphStyle(
            "rr", fontSize=9, textColor=MUTED, fontName="Helvetica", alignment=TA_RIGHT
        )),
    ]]
    header_tbl = Table(header_data, colWidths=[10 * cm, 7 * cm])
    header_tbl.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "BOTTOM")]))
    story.append(header_tbl)
    story.append(Paragraph("Clinical Radiology AI Report", styles["subtitle"]))
    story.append(HRFlowable(width="100%", thickness=1.5, color=TEAL, spaceAfter=10))

    # Scan metadata
    story.append(Paragraph("Scan Information", styles["section"]))

    meta_rows = [
        ("Scan ID",       f"#{scan_id}"),
        ("Analysis Date", scan_date),
        ("Status",        scan.status.upper()),
        ("Ordering Physician", current_user.full_name),
    ]
    if scan.patient:
        p = scan.patient
        meta_rows.insert(2, ("Patient Name", p.full_name))
        if p.patient_id:
            meta_rows.insert(3, ("Patient Record ID", p.patient_id))
        if p.date_of_birth:
            meta_rows.insert(4, ("Date of Birth", p.date_of_birth))
        if p.gender:
            meta_rows.insert(5, ("Gender", p.gender))
    story.append(_metric_table(meta_rows))
    story.append(Spacer(1, 10))

    # Result banner 
    has_tumor = bool(scan.result and "Tumor" in scan.result)
    banner_color = DANGER if has_tumor else SUCCESS
    result_text  = scan.result or "Unknown"

    banner_data = [[
        Paragraph(result_text, ParagraphStyle(
            "banner", fontSize=14, textColor=WHITE, fontName="Helvetica-Bold"
        ))
    ]]
    banner_tbl = Table(banner_data, colWidths=[17 * cm])
    banner_tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0, 0), (-1, -1), banner_color),
        ("TOPPADDING",    (0, 0), (-1, -1), 9),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
        ("LEFTPADDING",   (0, 0), (-1, -1), 14),
        ("ROUNDEDCORNERS", [4]),
    ]))
    story.append(banner_tbl)
    story.append(Spacer(1, 10))

    # Key metrics
    story.append(Paragraph("Quantitative Metrics", styles["section"]))

    tumor_vol = f"{scan.tumor_percentage:.2f}%" if scan.tumor_percentage is not None else "N/A"
    conf_val  = f"{(scan.confidence * 100):.1f}%" if scan.confidence is not None else "N/A"
    tumor_tp  = (scan.tumor_type or "N/A").title()

    metric_rows = [
        ("Tumor Type",    tumor_tp),
        ("Tumor Volume",  tumor_vol),
        ("Model Confidence", conf_val),
    ]
    story.append(_metric_table(metric_rows))
    story.append(Spacer(1, 8))

    # Probability distribution 
    probs_raw = scan.tumor_type_probs
    if probs_raw:
        try:
            probs = json.loads(probs_raw) if isinstance(probs_raw, str) else probs_raw
            sorted_probs = sorted(probs.items(), key=lambda x: -x[1])

            story.append(Paragraph("Classification Probabilities", styles["section"]))
            prob_data = [
                [Paragraph("Tumor Type", ParagraphStyle("ph", fontSize=9, textColor=MUTED, fontName="Helvetica-Bold")),
                 Paragraph("Probability", ParagraphStyle("ph", fontSize=9, textColor=MUTED, fontName="Helvetica-Bold"))],
            ]
            for k, v in sorted_probs:
                prob_data.append([
                    Paragraph(k.title(), styles["body"]),
                    Paragraph(f"{v * 100:.1f}%", styles["bold"]),
                ])
            pt = Table(prob_data, colWidths=[10 * cm, 7 * cm])
            pt.setStyle(TableStyle([
                ("BACKGROUND",    (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [LIGHT, WHITE]),
                ("GRID",          (0, 0), (-1, -1), 0.25, colors.HexColor("#e2e8f0")),
                ("TOPPADDING",    (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING",   (0, 0), (-1, -1), 8),
            ]))
            story.append(pt)
            story.append(Spacer(1, 8))
        except Exception:
            pass

    # Location map image 
    if scan.location_map and os.path.exists(scan.location_map):
        try:
            story.append(Paragraph("Tumor Location Map", styles["section"]))
            img = RLImage(scan.location_map, width=10 * cm, height=10 * cm, kind="proportional")
            story.append(img)
            story.append(Spacer(1, 8))
        except Exception:
            pass

    # AI Explanation 
    pred = scan.prediction
    if pred and pred.explanation:
        story.append(Paragraph("AI Clinical Interpretation", styles["section"]))
        try:
            exp = json.loads(pred.explanation)
            risk_color = _risk_color(exp.get("risk_level", "None"))

            # Risk badge row
            risk_data = [[
                Paragraph(f"Risk Level: {exp.get('risk_level', 'Unknown')}", ParagraphStyle(
                    "risk", fontSize=11, textColor=WHITE, fontName="Helvetica-Bold"
                ))
            ]]
            risk_tbl = Table(risk_data, colWidths=[17 * cm])
            risk_tbl.setStyle(TableStyle([
                ("BACKGROUND",    (0, 0), (-1, -1), risk_color),
                ("TOPPADDING",    (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING",   (0, 0), (-1, -1), 12),
            ]))
            story.append(risk_tbl)
            story.append(Spacer(1, 6))

            if exp.get("summary"):
                story.append(Paragraph("<b>Clinical Summary</b>", styles["body"]))
                story.append(Paragraph(exp["summary"], styles["body"]))
                story.append(Spacer(1, 4))

            if exp.get("tumor_profile"):
                story.append(Paragraph("<b>Tumor Profile</b>", styles["body"]))
                story.append(Paragraph(exp["tumor_profile"], styles["body"]))
                story.append(Spacer(1, 4))

            if exp.get("key_findings"):
                story.append(Paragraph("<b>Key Findings</b>", styles["body"]))
                for f in exp["key_findings"]:
                    story.append(Paragraph(f"• {f}", styles["bullet"]))
                story.append(Spacer(1, 4))

            if exp.get("next_steps"):
                story.append(Paragraph("<b>Recommended Next Steps</b>", styles["body"]))
                for i, s in enumerate(exp["next_steps"], 1):
                    story.append(Paragraph(f"{i}. {s}", styles["bullet"]))
                story.append(Spacer(1, 4))

            if exp.get("confidence_note"):
                story.append(Paragraph("<b>Model Confidence Note</b>", styles["body"]))
                story.append(Paragraph(exp["confidence_note"], styles["body"]))
                story.append(Spacer(1, 4))

        except (json.JSONDecodeError, AttributeError):
            # Legacy plain text
            story.append(Paragraph(pred.explanation, styles["body"]))

    # Clinical Notes 
    if pred and pred.notes:
        story.append(Paragraph("Clinical Notes", styles["section"]))
        story.append(Paragraph(pred.notes, styles["body"]))
        story.append(Spacer(1, 8))

    # Disclaimer 
    story.append(Spacer(1, 16))
    story.append(HRFlowable(width="100%", thickness=0.5, color=MUTED, spaceAfter=6))
    disclaimer = (
        "This report was generated by NeuraScan AI and is intended to assist qualified medical "
        "professionals in clinical decision-making. It does not constitute a definitive medical "
        "diagnosis. All findings should be reviewed and confirmed by a licensed physician or "
        "radiologist. NeuraScan AI assumes no liability for clinical decisions made based solely "
        "on this report."
    )
    story.append(Paragraph(disclaimer, styles["small"]))

    # Build PDF 
    doc.build(story)
    buf.seek(0)

    filename = f"scan_{scan_id}_report.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )