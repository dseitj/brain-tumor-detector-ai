import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
import json

from database import get_db
from auth import get_current_user
import models
import os

router = APIRouter(tags=["AI Explanation"])

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_URL     = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    "gemini-2.0-flash:generateContent"
)


def build_prompt(scan: models.Scan) -> str:
    probs = ""
    if scan.tumor_type_probs:
        parsed = json.loads(scan.tumor_type_probs)
        probs = ", ".join([f"{k}: {round(v*100, 1)}%" for k, v in parsed.items()])

    return f"""You are a medical AI assistant helping doctors interpret brain MRI scan analysis results.
A 3D U-Net deep learning model has analyzed a brain MRI scan and produced the following results:

- Result: {scan.result}
- Tumor Type: {scan.tumor_type}
- Tumor Volume: {scan.tumor_percentage}% of analyzed brain volume
- Segmentation Confidence: {round((scan.confidence or 0) * 100, 1)}%
- Type Classification Probabilities: {probs}

Write a clear, professional medical explanation of these results for a doctor.
Your explanation must:
1. Summarize what was found in plain but professional medical language
2. Briefly describe what this tumor type means clinically (1-2 sentences)
3. Comment on the confidence level and what it implies
4. Suggest logical next clinical steps
5. End with a disclaimer that this is an AI-assisted analysis and should be interpreted alongside clinical findings

Keep the total response to 4-5 sentences. Do not use bullet points. Write in paragraph form."""


@router.get("/scans/{scan_id}/explanation")
async def get_explanation(
    scan_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    # Get the scan - must belong to current user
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

    if scan.status != "done":
        raise HTTPException(status_code=400, detail="Scan has no completed prediction yet")

    # Return cached explanation if already generated
    if scan.prediction and scan.prediction.explanation:
        return {
            "scan_id":     scan_id,
            "explanation": scan.prediction.explanation,
            "cached":      True,
        }

    prompt = build_prompt(scan)

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            resp = await client.post(
                GEMINI_URL,
                params={"key": GEMINI_API_KEY},
                json={
                    "contents": [
                        {
                            "parts": [{"text": prompt}]
                        }
                    ],
                    "generationConfig": {
                        "temperature":     0.3,
                        "maxOutputTokens": 400,
                    }
                }
            )
            resp.raise_for_status()
            data = resp.json()

        explanation = (
            data["candidates"][0]["content"]["parts"][0]["text"]
            .strip()
        )

    except httpx.HTTPError as e:
        raise HTTPException(status_code=503, detail=f"Gemini API unavailable: {str(e)}")
    except (KeyError, IndexError):
        raise HTTPException(status_code=500, detail="Unexpected response from Gemini API")

    # Cache explanation in Prediction record
    if scan.prediction:
        scan.prediction.explanation = explanation
        db.commit()

    return {
        "scan_id":     scan_id,
        "explanation": explanation,
        "cached":      False,
    }