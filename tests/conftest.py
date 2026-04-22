import pytest
import app as app_module


@pytest.fixture
def client(tmp_path, monkeypatch):
    db = tmp_path / "test.db"
    monkeypatch.setattr(app_module, "DB_PATH", db)
    app_module.init_db()
    app_module.app.config["TESTING"] = True
    app_module.app.config["SECRET_KEY"] = "test-secret"
    with app_module.app.test_client() as c:
        yield c


@pytest.fixture
def admin_client(client):
    with client.session_transaction() as sess:
        sess["user_id"] = "test-admin-id"
        sess["user_role"] = "admin"
        sess["user_email"] = "admin@test.com"
    return client


@pytest.fixture
def idea_id(admin_client):
    resp = admin_client.post("/api/ideas", data={
        "submitter_name": "Test User",
        "title": "Test Idea", "category": "Test", "status": "submitted",
        "effort": "Low", "priority": "Medium", "summary": "A test idea",
    })
    return resp.get_json()["idea"]["id"]
