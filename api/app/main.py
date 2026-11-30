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
        # Reference numbers handed to the voice agent before a call starts.
        # A reservation becomes a complaint only when the post-call webhook
        # delivers a complete, confirmed complaint for it.
        _db.execute("CREATE TABLE IF NOT EXISTS reserved (ref_id TEXT PRIMARY KEY, created REAL)")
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


def _auth(key: str | None, authorization: str | None = None) -> None:
    """X-API-Key, or an Authorization header (raw key or 'Bearer <key>').

    The platform's webhook and pre-call credentials may arrive either way.
    """
    candidates = [key]
    if authorization:
        a = authorization.strip()
        candidates.append(a.split(" ", 1)[1].strip() if a.lower().startswith(("bearer ", "apikey ")) else a)
    if not API_KEY or not any(c and hmac.compare_digest(c.encode(), API_KEY.encode())
                              for c in candidates):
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


def _new_ref(conn: sqlite3.Connection) -> str:
    while True:
        ref = str(100000 + secrets.randbelow(900000))
        if not conn.execute("SELECT 1 FROM complaints WHERE ref_id=?", (ref,)).fetchone() and \
                not conn.execute("SELECT 1 FROM reserved WHERE ref_id=?", (ref,)).fetchone():
            return ref


def _clean(v) -> str:
    """Webhook values arrive as strings; an empty extraction can be '', 'null' or 'None'."""
    s = "" if v is None else str(v).strip()
    return "" if s.lower() in {"null", "none", "n/a", "undefined"} else s


@app.post("/precall")
@app.post("/precall/", include_in_schema=False)
def pre_call(x_api_key: str | None = Header(default=None),
             authorization: str | None = Header(default=None)):
    """Pre-call data fetch: reserve a reference number for this call.

    The voice agent only reads this number out; it cannot invent one. It
    becomes a real complaint only if the post-call webhook files it.
    """
    _auth(x_api_key, authorization)
    with _lock:
        conn = db()
        ref = _new_ref(conn)
        conn.execute("INSERT INTO reserved VALUES (?,?)", (ref, time.time()))
        conn.commit()
    return {"initial_context": {"ref_id": ref, "ref_spoken": spoken(ref)}}


class WebhookIn(BaseModel):
    call_id: str | None = None
    ref_id: str | None = None
    category: str | None = None
    ward: str | None = None
    since: str | None = None
    scope: str | None = None
    text: str | None = None
    pincode: str | None = None
    phone: str | None = None


@app.post("/webhook/complaint")
@app.post("/webhook/complaint/", include_in_schema=False)
def webhook_complaint(body: WebhookIn, x_api_key: str | None = Header(default=None),
                      authorization: str | None = Header(default=None)):
    """Post-call webhook: file the confirmed complaint under the reserved number.

    Idempotent per reference number. Anything incomplete is rejected, never
    guessed: the agent's spoken number then simply has no complaint behind it.
    """
    _auth(x_api_key, authorization)
    ref = re.sub(r"\D", "", _clean(body.ref_id))
    cat = normalise_category(_clean(body.category))
    pin = re.sub(r"\D", "", _clean(body.pincode))
    phone = re.sub(r"\D", "", _clean(body.phone))
    if len(phone) == 12 and phone.startswith("91"):
        phone = phone[2:]
    if cat is None:
        return {"status": "rejected", "reason": "invalid_category"}
    if len(pin) != 6:
        return {"status": "rejected", "reason": "invalid_pincode"}
    if len(phone) != 10:
        return {"status": "rejected", "reason": "invalid_phone"}
    text = _clean(body.text)[:500]
    with _lock:
        conn = db()
        if len(ref) == 6 and conn.execute("SELECT 1 FROM complaints WHERE ref_id=?", (ref,)).fetchone():
            return {"status": "already_filed", "ref_id": ref}
        reserved = len(ref) == 6 and conn.execute(
            "SELECT 1 FROM reserved WHERE ref_id=?", (ref,)).fetchone()
        if not reserved:
            # No reservation (the pre-call fetch failed): file under a fresh number.
            ref = _new_ref(conn)
        conn.execute("INSERT INTO complaints VALUES (?,?,?,?,?,?,?,?,?)",
                     (ref, time.time(), cat, _clean(body.ward) or None, _clean(body.since) or None,
                      _clean(body.scope) or None, text, pin, phone))
        conn.execute("DELETE FROM reserved WHERE ref_id=?", (ref,))
        conn.commit()
    return {"status": "filed", "ref_id": ref, "department": DEPARTMENTS[cat][0],
            "reserved": bool(reserved)}
