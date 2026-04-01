import os
import uuid
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv


# Canvas/File API: upload/download plus room snapshot arrays verification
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
    return session


def test_room_snapshot_has_drawings_and_files_arrays(api_client, api_root):
    room_id = f"TEST_DRAWINGS_{uuid.uuid4().hex[:8]}"
    create_response = api_client.post(f"{api_root}/rooms", json={"room_id": room_id})
    assert create_response.status_code == 200

    snapshot_response = api_client.get(f"{api_root}/rooms/{room_id}")
    assert snapshot_response.status_code == 200

    snapshot = snapshot_response.json()
    assert isinstance(snapshot.get("drawings"), list)
    assert isinstance(snapshot.get("files"), list)


def test_upload_any_file_type_and_get_metadata(api_client, api_root):
    room_id = f"TEST_UPLOAD_META_{uuid.uuid4().hex[:8]}"
    api_client.post(f"{api_root}/rooms", json={"room_id": room_id})

    file_name = "artifact.custombin"
    file_bytes = b"TEST_BINARY_PAYLOAD_12345"
    files = {"upload": (file_name, file_bytes, "application/x-custom-binary")}

    upload_response = api_client.post(f"{api_root}/rooms/{room_id}/files", files=files)
    assert upload_response.status_code == 200

    payload = upload_response.json()
    assert payload["name"] == file_name
    assert payload["mime_type"] == "application/x-custom-binary"
    assert payload["size"] == len(file_bytes)
    assert payload["url"].startswith(f"/api/uploads/{room_id}/")
    assert isinstance(payload["id"], str) and payload["id"].strip() != ""
    assert isinstance(payload["stored_name"], str) and payload["stored_name"].strip() != ""


def test_uploaded_file_download_returns_same_content(api_client, api_root):
    room_id = f"TEST_UPLOAD_GET_{uuid.uuid4().hex[:8]}"
    api_client.post(f"{api_root}/rooms", json={"room_id": room_id})

    file_name = "notes.txt"
    file_bytes = b"Hello shared whiteboard file!"
    files = {"upload": (file_name, file_bytes, "text/plain")}

    upload_response = api_client.post(f"{api_root}/rooms/{room_id}/files", files=files)
    assert upload_response.status_code == 200
    uploaded = upload_response.json()

    download_response = api_client.get(f"{BASE_URL.rstrip('/')}{uploaded['url']}")
    assert download_response.status_code == 200
    assert download_response.content == file_bytes
    assert "attachment" in download_response.headers.get("content-disposition", "").lower()


def test_room_snapshot_includes_uploaded_file_card(api_client, api_root):
    room_id = f"TEST_UPLOAD_SNAPSHOT_{uuid.uuid4().hex[:8]}"
    api_client.post(f"{api_root}/rooms", json={"room_id": room_id})

    file_name = "diagram.svg"
    file_bytes = b"<svg><circle cx='5' cy='5' r='5'/></svg>"
    files = {"upload": (file_name, file_bytes, "image/svg+xml")}

    upload_response = api_client.post(f"{api_root}/rooms/{room_id}/files", files=files)
    assert upload_response.status_code == 200
    uploaded = upload_response.json()

    snapshot_response = api_client.get(f"{api_root}/rooms/{room_id}")
    assert snapshot_response.status_code == 200

    snapshot = snapshot_response.json()
    matching_cards = [card for card in snapshot["files"] if card.get("id") == uploaded["id"]]
    assert len(matching_cards) == 1

    card = matching_cards[0]
    assert card["name"] == file_name
    assert card["stored_name"] == uploaded["stored_name"]
    assert card["url"] == uploaded["url"]
    assert isinstance(card.get("x"), (int, float))
    assert isinstance(card.get("y"), (int, float))
