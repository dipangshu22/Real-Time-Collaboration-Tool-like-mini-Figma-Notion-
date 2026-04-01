import os
import uuid
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv


# Rooms API: create room and fetch persisted room snapshot
load_dotenv(Path("/app/frontend/.env"))
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")


@pytest.fixture(scope="session")
def api_root():
    if not BASE_URL:
        pytest.skip("REACT_APP_BACKEND_URL is not set")
    return f"{BASE_URL.rstrip('/')}/api"


@pytest.fixture
def api_client():
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session


def test_create_room_returns_share_path(api_client, api_root):
    response = api_client.post(f"{api_root}/rooms", json={})
    assert response.status_code == 200

    data = response.json()
    assert isinstance(data.get("room_id"), str) and len(data["room_id"]) > 0
    assert data["share_path"] == f"/room/{data['room_id']}"
    assert "collaborating" in data["message"].lower()


def test_create_room_with_custom_id_and_get_snapshot(api_client, api_root):
    custom_room_id = f"TEST_{uuid.uuid4().hex[:10]}"
    create_response = api_client.post(f"{api_root}/rooms", json={"room_id": custom_room_id})
    assert create_response.status_code == 200

    created = create_response.json()
    assert created["room_id"] == custom_room_id

    get_response = api_client.get(f"{api_root}/rooms/{custom_room_id}")
    assert get_response.status_code == 200

    snapshot = get_response.json()
    assert snapshot["room_id"] == custom_room_id
    assert isinstance(snapshot["notes"], list)
    assert isinstance(snapshot["shapes"], list)
    assert isinstance(snapshot["participant_count"], int)
    assert "updated_at" in snapshot and isinstance(snapshot["updated_at"], str)


def test_get_room_bootstraps_missing_room(api_client, api_root):
    room_id = f"TEST_BOOTSTRAP_{uuid.uuid4().hex[:8]}"
    response = api_client.get(f"{api_root}/rooms/{room_id}")
    assert response.status_code == 200

    snapshot = response.json()
    assert snapshot["room_id"] == room_id
    assert snapshot["notes"] == []
    assert snapshot["shapes"] == []
    assert snapshot["participant_count"] == 0


def test_create_room_with_whitespace_id_generates_non_empty_id(api_client, api_root):
    response = api_client.post(f"{api_root}/rooms", json={"room_id": "   "})
    assert response.status_code == 200

    data = response.json()
    assert isinstance(data.get("room_id"), str)
    assert data["room_id"].strip() != ""
