import os
import tempfile

os.environ["SAHAYAK_API_KEY"] = "k"
os.environ["SAHAYAK_DB"] = os.path.join(tempfile.mkdtemp(), "t.db")

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

c = TestClient(app)
H = {"x-api-key": "k"}
OK = {"category": "road", "ward": "Gandhi Nagar", "since": "3 days", "scope": "street",
      "text": "sadak par paani", "pincode": "110001", "phone": "9000000009"}


def test_auth_required():
    assert c.post("/complaints", json=OK).status_code == 401
    assert c.post("/complaints", json=OK, headers={"x-api-key": "bad"}).status_code == 401


def test_files_and_department_from_table():
    r = c.post("/complaints", json=OK, headers=H).json()
    assert r["status"] == "filed" and len(r["ref_id"]) == 6
    assert r["department"] == "Public Works Department"
    assert r["ref_spoken"].replace(", ", "") == r["ref_id"]


def test_retry_returns_same_ref():
    a = c.post("/complaints", json={**OK, "text": "retry"}, headers=H).json()
    b = c.post("/complaints", json={**OK, "text": "retry"}, headers=H).json()
    assert a["ref_id"] == b["ref_id"]


def test_bad_category_never_guessed():
    r = c.post("/complaints", json={**OK, "category": "tax"}, headers=H).json()
    assert r["status"] == "invalid_category"


def test_bad_digits_rejected():
    assert c.post("/complaints", json={**OK, "pincode": "1100"}, headers=H).json()["status"] == "invalid_pincode"
    assert c.post("/complaints", json={**OK, "phone": "12345"}, headers=H).json()["status"] == "invalid_phone"
    ok = c.post("/complaints", json={**OK, "phone": "+91 90000 00009", "text": "p"}, headers=H).json()
    assert ok["status"] == "filed"


def test_status_found_and_not_found():
    ref = c.post("/complaints", json={**OK, "text": "s"}, headers=H).json()["ref_id"]
    assert c.post("/status", json={"ref_id": ref}, headers=H).json()["status"] == "found"
    assert c.post("/status", json={"ref_id": "999999x"}, headers=H).json()["status"] == "not_found"
    assert c.post("/status", json={}, headers=H).json()["status"] == "not_found"


def test_operator_list_masks_phone():
    rows = c.get("/complaints", headers=H).json()["complaints"]
    assert rows and all(r["phone"].startswith("XXXXXX") for r in rows)


def test_precall_reserves_a_six_digit_number():
    r = c.post("/precall", json={"event": "call_inbound"}, headers=H).json()
    ctx = r["initial_context"]
    assert len(ctx["ref_id"]) == 6 and ctx["ref_spoken"].replace(", ", "") == ctx["ref_id"]
    assert c.post("/precall", json={}, headers=H).json()["initial_context"]["ref_id"] != ctx["ref_id"]


def test_precall_accepts_authorization_header():
    assert c.post("/precall", json={}, headers={"authorization": "Bearer k"}).status_code == 200
    assert c.post("/precall", json={}, headers={"authorization": "k"}).status_code == 200
    assert c.post("/precall", json={}, headers={"authorization": "Bearer nope"}).status_code == 401


def test_webhook_files_under_the_reserved_number():
    ref = c.post("/precall", json={}, headers=H).json()["initial_context"]["ref_id"]
    body = {"call_id": "1", "ref_id": ref, "category": "garbage", "ward": "Ghagwal", "since": "3 days",
            "scope": "one house", "text": "kooda", "pincode": "184141", "phone": "9018737669"}
    r = c.post("/webhook/complaint", json=body, headers=H).json()
    assert r["status"] == "filed" and r["ref_id"] == ref and r["department"] == "Municipal Sanitation"
    assert c.post("/status", json={"ref_id": ref}, headers=H).json()["status"] == "found"
    # a second delivery of the same webhook does not file twice
    assert c.post("/webhook/complaint", json=body, headers=H).json()["status"] == "already_filed"


def test_webhook_rejects_incomplete_and_never_guesses():
    ref = c.post("/precall", json={}, headers=H).json()["initial_context"]["ref_id"]
    base = {"ref_id": ref, "category": "road", "text": "x", "pincode": "110001", "phone": "9000000009"}
    assert c.post("/webhook/complaint", json={**base, "category": "null"}, headers=H).json()["reason"] == "invalid_category"
    assert c.post("/webhook/complaint", json={**base, "pincode": ""}, headers=H).json()["reason"] == "invalid_pincode"
    assert c.post("/webhook/complaint", json={**base, "phone": "123"}, headers=H).json()["reason"] == "invalid_phone"
    # nothing was filed for that number
    assert c.post("/status", json={"ref_id": ref}, headers=H).json()["status"] == "not_found"


def test_webhook_without_reservation_files_under_a_fresh_number():
    body = {"ref_id": "", "category": "water", "text": "t", "pincode": "110001", "phone": "+91 90000 00009"}
    r = c.post("/webhook/complaint", json=body, headers=H).json()
    assert r["status"] == "filed" and len(r["ref_id"]) == 6 and r["reserved"] is False
