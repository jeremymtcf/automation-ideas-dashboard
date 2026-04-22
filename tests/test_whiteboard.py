import app as app_module


def test_whiteboard_table_exists(tmp_path, monkeypatch):
    db = tmp_path / "test.db"
    monkeypatch.setattr(app_module, "DB_PATH", db)
    app_module.init_db()
    conn = app_module.get_conn()
    tables = {r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    ).fetchall()}
    assert "whiteboard_state" in tables


def test_get_whiteboard_no_state(client, idea_id):
    resp = client.get(f"/api/whiteboard/{idea_id}")
    assert resp.status_code == 200
    assert resp.get_json()["state"] is None


def test_get_whiteboard_idea_not_found(client):
    resp = client.get("/api/whiteboard/999999")
    assert resp.status_code == 404


def test_post_whiteboard_requires_auth(client):
    resp = client.post("/api/whiteboard/1", json={})
    assert resp.status_code in (401, 403)


def test_post_and_get_whiteboard_state(admin_client, idea_id):
    payload = {
        "tile_data": '[{"type":"note","id":1,"x":80,"y":80}]',
        "connections": '[{"id":1,"fromTileId":"note-1","toTileId":"subtask-2"}]',
        "excalidraw": '{"elements":[],"appState":{}}',
    }
    assert admin_client.post(f"/api/whiteboard/{idea_id}", json=payload).status_code == 200
    state = admin_client.get(f"/api/whiteboard/{idea_id}").get_json()["state"]
    assert state["tile_data"] == payload["tile_data"]
    assert state["connections"] == payload["connections"]


def test_whiteboard_page_not_found(client):
    resp = client.get("/whiteboard/999999")
    assert resp.status_code == 404


def test_whiteboard_page_renders(client, idea_id):
    resp = client.get(f"/whiteboard/{idea_id}")
    assert resp.status_code == 200
