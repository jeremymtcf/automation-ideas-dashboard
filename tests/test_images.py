import io
import app as app_module


def test_upload_requires_auth(client):
    resp = client.post(
        "/api/ideas/1/images",
        data={"image": (io.BytesIO(b"x"), "a.png")},
        content_type="multipart/form-data",
    )
    assert resp.status_code in (401, 403)


def test_upload_invalid_type(admin_client, idea_id):
    resp = admin_client.post(
        f"/api/ideas/{idea_id}/images",
        data={"image": (io.BytesIO(b"x"), "a.txt")},
        content_type="multipart/form-data",
    )
    assert resp.status_code == 400


def test_upload_success(admin_client, idea_id, tmp_path, monkeypatch):
    monkeypatch.setattr(app_module, "UPLOAD_DIR", tmp_path)
    resp = admin_client.post(
        f"/api/ideas/{idea_id}/images",
        data={"image": (io.BytesIO(b"\x89PNG"), "photo.png")},
        content_type="multipart/form-data",
    )
    assert resp.status_code == 201
    body = resp.get_json()
    assert "url" in body and body["url"].endswith(".png")
