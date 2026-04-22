def test_delete_note_requires_auth(client):
    resp = client.delete("/api/notes/999")
    assert resp.status_code == 403


def test_delete_note_not_found(admin_client, idea_id):
    resp = admin_client.delete("/api/notes/999999")
    assert resp.status_code == 404


def test_delete_note_success(admin_client, idea_id):
    create = admin_client.post(f"/api/ideas/{idea_id}/notes", json={"content": "hello"})
    note_id = create.get_json()["note"]["id"]
    resp = admin_client.delete(f"/api/notes/{note_id}")
    assert resp.status_code == 200
    notes = admin_client.get(f"/api/ideas/{idea_id}/notes").get_json()["notes"]
    assert not any(n["id"] == note_id for n in notes)
