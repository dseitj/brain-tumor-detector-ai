import os
import time
import httpx
from fastapi import APIRouter, HTTPException
from auth import get_current_user
from fastapi import Depends
import models

router = APIRouter(tags=["News"])

PUBMED_API_KEY = os.getenv("PUBMED_API_KEY", "")
PUBMED_SEARCH  = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
PUBMED_SUMMARY = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"
PUBMED_FETCH   = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"

SEARCH_QUERY = (
    "brain tumor OR glioma OR meningioma OR brain MRI "
    "OR brain cancer OR neural imaging OR tumor segmentation"
)

# Simple in-memory cache - refreshes every hour
_cache = {"data": None, "fetched_at": 0}
CACHE_TTL = 3600  # seconds


async def fetch_articles():
    async with httpx.AsyncClient(timeout=15) as client:

        # Step 1 - search for article IDs
        search_resp = await client.get(PUBMED_SEARCH, params={
            "db":      "pubmed",
            "term":    SEARCH_QUERY,
            "retmax":  12,
            "sort":    "date",
            "format":  "json",
            "api_key": PUBMED_API_KEY,
        })
        search_resp.raise_for_status()
        id_list = search_resp.json().get("esearchresult", {}).get("idlist", [])

        if not id_list:
            return []

        # Step 2 - fetch summaries for those IDs
        summary_resp = await client.get(PUBMED_SUMMARY, params={
            "db":      "pubmed",
            "id":      ",".join(id_list),
            "format":  "json",
            "api_key": PUBMED_API_KEY,
        })
        summary_resp.raise_for_status()
        result = summary_resp.json().get("result", {})

        # Step 3 - fetch abstracts for those IDs
        fetch_resp = await client.get(PUBMED_FETCH, params={
            "db":        "pubmed",
            "id":        ",".join(id_list),
            "rettype":   "abstract",
            "retmode":   "json",
            "api_key":   PUBMED_API_KEY,
        })

        articles = []
        for pmid in id_list:
            item = result.get(pmid)
            if not item or item.get("uid") == "":
                continue

            # Extract authors - take first 3
            authors = [
                a.get("name", "")
                for a in item.get("authors", [])[:3]
            ]

            # Publication date - use sortpubdate or pubdate
            pub_date = (
                item.get("sortpubdate") or
                item.get("pubdate") or
                "Unknown date"
            )
            # Clean up date format - PubMed returns "2026/04/15 00:00"
            pub_date = pub_date.split(" ")[0].replace("/", "-")

            # Source / journal
            journal = item.get("fulljournalname") or item.get("source") or "Unknown journal"

            # Title
            title = item.get("title", "No title").rstrip(".")

            articles.append({
                "pmid":      pmid,
                "title":     title,
                "authors":   authors,
                "journal":   journal,
                "published": pub_date,
                "url":       f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
            })

        return articles


@router.get("/news")
async def get_news(
    current_user: models.User = Depends(get_current_user)
):

    global _cache

    # Return cached data if still fresh
    if _cache["data"] is not None and (time.time() - _cache["fetched_at"]) < CACHE_TTL:
        return _cache["data"]

    try:
        articles = await fetch_articles()
        _cache["data"]       = articles
        _cache["fetched_at"] = time.time()
        return articles
    except httpx.HTTPError as e:
        # If fetch fails but we have stale cache, return it rather than erroring
        if _cache["data"] is not None:
            return _cache["data"]
        raise HTTPException(status_code=503, detail=f"PubMed API unavailable: {str(e)}")