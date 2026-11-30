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
