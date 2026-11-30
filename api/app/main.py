"""Sahayak complaints service (prototype backend for the voice agent).

    POST /complaints  {category, ward?, since?, scope?, text?, pincode, phone}
    POST /status      {ref_id}
    GET  /complaints  operator list (phone masked)
    GET  /health

Always answers HTTP 200 with a ``status`` the agent can act on. Departments
come from a fixed table; the model never chooses one. Statuses are MOCK data.
"""
from __future__ import annotations

import hmac
import os
import re
import secrets
import sqlite3
import threading
import time

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

API_KEY = os.environ.get("SAHAYAK_API_KEY", "")
DB_PATH = os.environ.get("SAHAYAK_DB", "/data/sahayak.db")

DEPARTMENTS = {
    "water": ("Water Supply Department", "जल आपूर्ति विभाग"),
    "road": ("Public Works Department", "लोक निर्माण विभाग"),
    "electricity": ("Electricity Department", "बिजली विभाग"),
    "garbage": ("Municipal Sanitation", "नगर स्वच्छता विभाग"),
}
ALIASES = {
    "paani": "water", "pani": "water", "पानी": "water", "जल": "water",
    "sadak": "road", "सड़क": "road",
    "bijli": "electricity", "बिजली": "electricity", "light": "electricity",
    "kachra": "garbage", "कचरा": "garbage", "safai": "garbage", "सफाई": "garbage",
}
STATUSES = [("Registered", "दर्ज हुई"), ("Assigned to department", "विभाग को सौंपी गई"),
            ("In progress", "कार्रवाई जारी है")]

_lock = threading.Lock()
_db: sqlite3.Connection | None = None


def db() -> sqlite3.Connection:
    global _db
    if _db is None:
        _db = sqlite3.connect(DB_PATH, check_same_thread=False)
        _db.execute("""CREATE TABLE IF NOT EXISTS complaints (
            ref_id TEXT PRIMARY KEY, created REAL, category TEXT, ward TEXT, since TEXT,
            scope TEXT, text TEXT, pincode TEXT, phone TEXT)""")
        _db.commit()
    return _db


def fnv1a(s: str) -> int:  # same hash as the browser prototype
    h = 2166136261
    for ch in s:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def spoken(ref: str) -> str:
    return ", ".join(ref)


def normalise_category(raw: str | None) -> str | None:
    c = (raw or "").strip().lower()
    if c in DEPARTMENTS:
        return c
    return ALIASES.get(c)


class ComplaintIn(BaseModel):
    category: str | None = None
    ward: str | None = None
    since: str | None = None
    scope: str | None = None
    text: str | None = None
    pincode: str | None = None
    phone: str | None = None


class StatusIn(BaseModel):
    ref_id: str | None = None


app = FastAPI(title="Sahayak", docs_url=None, redoc_url=None, openapi_url=None,
              redirect_slashes=False)


def _auth(key: str | None) -> None:
    if not API_KEY or not key or not hmac.compare_digest(key.encode(), API_KEY.encode()):
        raise HTTPException(status_code=401, detail="invalid api key")


@app.get("/health")
def health():
    with _lock:
        n = db().execute("SELECT COUNT(*) FROM complaints").fetchone()[0]
    return {"status": "ok", "complaints": n}


@app.post("/complaints")
@app.post("/complaints/", include_in_schema=False)
def file_complaint(body: ComplaintIn, x_api_key: str | None = Header(default=None)):
    _auth(x_api_key)
    cat = normalise_category(body.category)
    if cat is None:
        return {"status": "invalid_category", "allowed": list(DEPARTMENTS),
                "message": "Category must be water, road, electricity or garbage. Ask the "
                           "caller which of the four it is. Do not guess a department."}
    pin = re.sub(r"\D", "", body.pincode or "")
    phone = re.sub(r"\D", "", body.phone or "")
    if len(phone) == 12 and phone.startswith("91"):
        phone = phone[2:]
    if len(pin) != 6:
        return {"status": "invalid_pincode",
                "message": "The pincode must be exactly 6 digits. Ask the caller to say it "
                           "again slowly, read it back digit by digit, and call again."}
    if len(phone) != 10:
        return {"status": "invalid_phone",
                "message": "The phone number must be exactly 10 digits. Ask the caller to say "
                           "it again slowly, read it back digit by digit, and call again."}
    text = (body.text or "").strip()[:500]
    with _lock:
        conn = db()
        # A retried tool call (same caller, same complaint, last 5 minutes) returns
        # the first reference number instead of filing a duplicate.
        dup = conn.execute(
            "SELECT ref_id FROM complaints WHERE phone=? AND category=? AND text=? AND created>?",
            (phone, cat, text, time.time() - 300)).fetchone()
        if dup:
            ref = dup[0]
        else:
            while True:
                ref = str(100000 + secrets.randbelow(900000))
                if not conn.execute("SELECT 1 FROM complaints WHERE ref_id=?", (ref,)).fetchone():
                    break
            conn.execute("INSERT INTO complaints VALUES (?,?,?,?,?,?,?,?,?)",
                         (ref, time.time(), cat, body.ward, body.since, body.scope, text, pin, phone))
            conn.commit()
    en, hi = DEPARTMENTS[cat]
    return {"status": "filed", "ref_id": ref, "ref_spoken": spoken(ref),
            "category": cat, "department": en, "department_hi": hi,
            "message": f"Complaint filed. Say the reference number digit by digit: "
                       f"{spoken(ref)}. Then say it once more. Department: {hi}. "
                       f"This is a prototype; nothing is sent to a government system."}


@app.post("/status")
@app.post("/status/", include_in_schema=False)
def get_status(body: StatusIn, x_api_key: str | None = Header(default=None)):
    _auth(x_api_key)
    ref = re.sub(r"\D", "", body.ref_id or "")
    row = None
    if len(ref) == 6:
        with _lock:
            row = db().execute("SELECT category FROM complaints WHERE ref_id=?", (ref,)).fetchone()
    if not row:
        return {"status": "not_found",
                "message": "No complaint with that number. Ask the caller to read the 6 digits "
                           "again. Never invent a status."}
    en, hi = STATUSES[fnv1a(ref) % len(STATUSES)]
    dept_en, dept_hi = DEPARTMENTS[row[0]]
    return {"status": "found", "ref_id": ref, "ref_spoken": spoken(ref),
            "complaint_status": en, "complaint_status_hi": hi,
            "department": dept_en, "department_hi": dept_hi,
            "message": f"Status is {hi}, with {dept_hi}. This status is demo data."}


@app.get("/complaints")
def list_complaints(x_api_key: str | None = Header(default=None)):
    _auth(x_api_key)
    with _lock:
        rows = db().execute("SELECT ref_id, created, category, ward, since, scope, text, phone "
                            "FROM complaints ORDER BY created DESC LIMIT 100").fetchall()
    return {"complaints": [
        {"ref_id": r[0], "created": r[1], "category": r[2], "department": DEPARTMENTS[r[2]][0],
         "ward": r[3], "since": r[4], "scope": r[5], "text": r[6], "phone": "XXXXXX" + r[7][-4:]}
        for r in rows]}
