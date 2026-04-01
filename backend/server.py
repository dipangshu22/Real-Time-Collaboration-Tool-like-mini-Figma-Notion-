from fastapi import (
    FastAPI,
    APIRouter,
    WebSocket,
    WebSocketDisconnect,
    Query,
    UploadFile,
    File,
    HTTPException,
)
from fastapi.responses import FileResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from contextlib import asynccontextmanager
from fastapi import FastAPI
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import Dict, List, Optional, Any
import uuid
from datetime import datetime, timezone
from collections import defaultdict
from contextlib import asynccontextmanager

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')
UPLOADS_ROOT = ROOT_DIR / "uploads"
UPLOADS_ROOT.mkdir(parents=True, exist_ok=True)

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Starting...")
    yield
    print("Stopping...")

app = FastAPI(lifespan=lifespan)

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


CURSOR_COLORS = ["#FF4D4D", "#3B82F6", "#A7F3D0", "#FF9B71", "#DDD6FE"]


class CRDTMeta(BaseModel):
    timestamp: int
    actor: str


class NoteBlock(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    content: str
    position: float
    deleted: bool = False
    meta: CRDTMeta


class CanvasShape(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    x: float
    y: float
    width: float = 140
    height: float = 96
    color: str = "#A7F3D0"
    text: str = ""
    shape_type: str = "sticky"
    deleted: bool = False
    meta: CRDTMeta


class DrawingElement(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    kind: str = "path"  # path | line | rectangle | circle
    points: List[List[float]] = Field(default_factory=list)
    x: float = 0
    y: float = 0
    width: float = 0
    height: float = 0
    stroke: str = "#111111"
    size: float = 3
    deleted: bool = False
    meta: CRDTMeta


class FileCard(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    name: str
    stored_name: str
    url: str
    mime_type: str = "application/octet-stream"
    size: int = 0
    x: float = 80
    y: float = 80
    width: float = 230
    height: float = 80
    deleted: bool = False
    meta: CRDTMeta


class RoomSnapshot(BaseModel):
    room_id: str
    notes: List[NoteBlock]
    shapes: List[CanvasShape]
    drawings: List[DrawingElement]
    files: List[FileCard]
    updated_at: str
    participant_count: int


class RoomCreateRequest(BaseModel):
    room_id: Optional[str] = None


class RoomCreateResponse(BaseModel):
    room_id: str
    share_path: str
    message: str


runtime_rooms: Dict[str, Dict[str, Any]] = defaultdict(
    lambda: {
        "loaded": False,
        "connections": [],
        "presence": {},
        "notes": {},
        "shapes": {},
        "drawings": {},
        "files": {},
    }
)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_meta_tuple(item: Optional[Dict[str, Any]]) -> tuple[int, str]:
    if not item:
        return (0, "")
    meta = item.get("meta", {})
    timestamp = int(meta.get("timestamp", 0))
    actor = str(meta.get("actor", ""))
    return (timestamp, actor)


def should_apply_incoming(incoming: Dict[str, Any], current: Optional[Dict[str, Any]]) -> bool:
    if current is None:
        return True
    return get_meta_tuple(incoming) >= get_meta_tuple(current)


def color_for_user(user_id: str) -> str:
    return CURSOR_COLORS[abs(hash(user_id)) % len(CURSOR_COLORS)]


def normalize_meta(meta: Optional[Dict[str, Any]], fallback_actor: str) -> Dict[str, Any]:
    source_meta = meta or {}
    return {
        "timestamp": int(source_meta.get("timestamp", int(datetime.now(timezone.utc).timestamp() * 1000))),
        "actor": str(source_meta.get("actor", fallback_actor)),
    }


def normalize_note(note: Dict[str, Any], fallback_actor: str) -> Dict[str, Any]:
    return {
        "id": str(note.get("id", str(uuid.uuid4()))),
        "content": str(note.get("content", "")),
        "position": float(note.get("position", 0)),
        "deleted": bool(note.get("deleted", False)),
        "meta": normalize_meta(note.get("meta"), fallback_actor),
    }


def normalize_shape(shape: Dict[str, Any], fallback_actor: str) -> Dict[str, Any]:
    return {
        "id": str(shape.get("id", str(uuid.uuid4()))),
        "x": float(shape.get("x", 40)),
        "y": float(shape.get("y", 40)),
        "width": float(shape.get("width", 140)),
        "height": float(shape.get("height", 96)),
        "color": str(shape.get("color", "#A7F3D0")),
        "text": str(shape.get("text", "")),
        "shape_type": str(shape.get("shape_type", "sticky")),
        "deleted": bool(shape.get("deleted", False)),
        "meta": normalize_meta(shape.get("meta"), fallback_actor),
    }


def normalize_points(raw_points: Any) -> List[List[float]]:
    points: List[List[float]] = []
    if not isinstance(raw_points, list):
        return points

    for point in raw_points:
        if not isinstance(point, list) or len(point) < 2:
            continue
        points.append([float(point[0]), float(point[1])])
    return points


def normalize_drawing(drawing: Dict[str, Any], fallback_actor: str) -> Dict[str, Any]:
    return {
        "id": str(drawing.get("id", str(uuid.uuid4()))),
        "kind": str(drawing.get("kind", "path")),
        "points": normalize_points(drawing.get("points", [])),
        "x": float(drawing.get("x", 0)),
        "y": float(drawing.get("y", 0)),
        "width": float(drawing.get("width", 0)),
        "height": float(drawing.get("height", 0)),
        "stroke": str(drawing.get("stroke", "#111111")),
        "size": float(drawing.get("size", 3)),
        "deleted": bool(drawing.get("deleted", False)),
        "meta": normalize_meta(drawing.get("meta"), fallback_actor),
    }


def normalize_file(file_card: Dict[str, Any], fallback_actor: str) -> Dict[str, Any]:
    return {
        "id": str(file_card.get("id", str(uuid.uuid4()))),
        "name": str(file_card.get("name", "file")),
        "stored_name": str(file_card.get("stored_name", "")),
        "url": str(file_card.get("url", "")),
        "mime_type": str(file_card.get("mime_type", "application/octet-stream")),
        "size": int(file_card.get("size", 0)),
        "x": float(file_card.get("x", 80)),
        "y": float(file_card.get("y", 80)),
        "width": float(file_card.get("width", 230)),
        "height": float(file_card.get("height", 80)),
        "deleted": bool(file_card.get("deleted", False)),
        "meta": normalize_meta(file_card.get("meta"), fallback_actor),
    }


async def load_room_state(room_id: str) -> None:
    room_runtime = runtime_rooms[room_id]
    if room_runtime["loaded"]:
        return

    room_doc = await db.rooms.find_one({"room_id": room_id}, {"_id": 0})

    if room_doc:
        room_runtime["notes"] = {
            note["id"]: normalize_note(note, "system") for note in room_doc.get("notes", [])
        }
        room_runtime["shapes"] = {
            shape["id"]: normalize_shape(shape, "system") for shape in room_doc.get("shapes", [])
        }
        room_runtime["drawings"] = {
            drawing["id"]: normalize_drawing(drawing, "system")
            for drawing in room_doc.get("drawings", [])
        }
        room_runtime["files"] = {
            file_card["id"]: normalize_file(file_card, "system")
            for file_card in room_doc.get("files", [])
        }
    else:
        initial_doc = {
            "room_id": room_id,
            "notes": [],
            "shapes": [],
            "drawings": [],
            "files": [],
            "created_at": now_iso(),
            "updated_at": now_iso(),
        }
        await db.rooms.insert_one(initial_doc)

    room_runtime["loaded"] = True


async def persist_room_state(room_id: str) -> None:
    room_runtime = runtime_rooms[room_id]
    room_doc = {
        "room_id": room_id,
        "notes": list(room_runtime["notes"].values()),
        "shapes": list(room_runtime["shapes"].values()),
        "drawings": list(room_runtime["drawings"].values()),
        "files": list(room_runtime["files"].values()),
        "updated_at": now_iso(),
    }
    await db.rooms.update_one(
        {"room_id": room_id},
        {"$set": room_doc, "$setOnInsert": {"created_at": now_iso()}},
        upsert=True,
    )


def build_snapshot(room_id: str) -> Dict[str, Any]:
    room_runtime = runtime_rooms[room_id]
    notes = sorted(room_runtime["notes"].values(), key=lambda item: item.get("position", 0))
    shapes = list(room_runtime["shapes"].values())
    drawings = list(room_runtime["drawings"].values())
    files = list(room_runtime["files"].values())
    return {
        "room_id": room_id,
        "notes": notes,
        "shapes": shapes,
        "drawings": drawings,
        "files": files,
        "updated_at": now_iso(),
        "participant_count": len(room_runtime["presence"]),
    }


async def broadcast(room_id: str, event: Dict[str, Any], skip_socket: Optional[WebSocket] = None) -> None:
    room_runtime = runtime_rooms[room_id]
    stale_sockets: List[WebSocket] = []
    for connection in room_runtime["connections"]:
        if connection == skip_socket:
            continue
        try:
            await connection.send_json(event)
        except Exception:
            stale_sockets.append(connection)

    if stale_sockets:
        room_runtime["connections"] = [
            socket for socket in room_runtime["connections"] if socket not in stale_sockets
        ]

# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "Realtime collaboration backend is running"}


@api_router.post("/rooms", response_model=RoomCreateResponse)
async def create_room(payload: RoomCreateRequest):
    requested_room_id = (payload.room_id or "").strip()
    room_id = requested_room_id if requested_room_id else str(uuid.uuid4())[:8]
    await load_room_state(room_id)
    await persist_room_state(room_id)
    return RoomCreateResponse(
        room_id=room_id,
        share_path=f"/room/{room_id}",
        message="Room is ready. Share the link and start collaborating.",
    )


@api_router.get("/rooms/{room_id}", response_model=RoomSnapshot)
async def get_room(room_id: str):
    await load_room_state(room_id)
    snapshot = build_snapshot(room_id)
    return RoomSnapshot(**snapshot)


@api_router.post("/rooms/{room_id}/files", response_model=FileCard)
async def upload_room_file(room_id: str, upload: UploadFile = File(...)):
    if not upload.filename:
        raise HTTPException(status_code=400, detail="File name is required")

    await load_room_state(room_id)

    room_folder = UPLOADS_ROOT / room_id
    room_folder.mkdir(parents=True, exist_ok=True)

    original_name = Path(upload.filename).name
    safe_name = original_name.replace(" ", "_")
    stored_name = f"{uuid.uuid4().hex}_{safe_name}"
    file_path = room_folder / stored_name

    content = await upload.read()
    file_path.write_bytes(content)

    file_card = normalize_file(
        {
            "id": str(uuid.uuid4()),
            "name": original_name,
            "stored_name": stored_name,
            "url": f"/api/uploads/{room_id}/{stored_name}",
            "mime_type": upload.content_type or "application/octet-stream",
            "size": len(content),
            "x": 80,
            "y": 80,
            "width": 240,
            "height": 84,
            "deleted": False,
            "meta": {
                "timestamp": int(datetime.now(timezone.utc).timestamp() * 1000),
                "actor": "upload_api",
            },
        },
        "upload_api",
    )

    runtime_rooms[room_id]["files"][file_card["id"]] = file_card
    await persist_room_state(room_id)
    await broadcast(room_id, {"type": "file_added", "payload": {"file": file_card}})
    return FileCard(**file_card)


@api_router.get("/uploads/{room_id}/{stored_name}")
async def download_room_file(room_id: str, stored_name: str):
    room_folder = (UPLOADS_ROOT / room_id).resolve()
    file_path = (room_folder / stored_name).resolve()

    if not str(file_path).startswith(str(room_folder)):
        raise HTTPException(status_code=400, detail="Invalid file path")
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    filename = stored_name.split("_", 1)[-1]
    await load_room_state(room_id)
    for file_card in runtime_rooms[room_id]["files"].values():
        if file_card.get("stored_name") == stored_name:
            filename = str(file_card.get("name", filename))
            break

    return FileResponse(path=str(file_path), filename=filename)


@app.websocket("/api/ws/rooms/{room_id}")
async def room_ws(
    websocket: WebSocket,
    room_id: str,
    user_id: Optional[str] = Query(default=None),
    name: str = Query(default="Guest"),
):
    await websocket.accept()
    await load_room_state(room_id)

    resolved_user_id = user_id or str(uuid.uuid4())
    resolved_name = (name or "Guest").strip()[:40]

    room_runtime = runtime_rooms[room_id]
    room_runtime["connections"].append(websocket)
    room_runtime["presence"][resolved_user_id] = {
        "user_id": resolved_user_id,
        "name": resolved_name,
        "color": color_for_user(resolved_user_id),
        "cursor": {"x": 40, "y": 40},
        "typing": False,
        "editing": "none",
        "last_seen": now_iso(),
    }

    await websocket.send_json({
        "type": "snapshot",
        "payload": {
            **build_snapshot(room_id),
            "presence": list(room_runtime["presence"].values()),
        },
    })
    await broadcast(
        room_id,
        {"type": "presence_state", "payload": {"presence": list(room_runtime["presence"].values())}},
    )

    try:
        while True:
            event = await websocket.receive_json()
            event_type = event.get("type")
            payload = event.get("payload", {})

            if event_type == "sync_request":
                await websocket.send_json({
                    "type": "snapshot",
                    "payload": {
                        **build_snapshot(room_id),
                        "presence": list(room_runtime["presence"].values()),
                    },
                })
                continue

            if event_type == "cursor_move":
                presence = room_runtime["presence"].get(resolved_user_id)
                if presence:
                    presence["cursor"] = {
                        "x": float(payload.get("x", 40)),
                        "y": float(payload.get("y", 40)),
                    }
                    presence["editing"] = str(payload.get("editing", "canvas"))
                    presence["last_seen"] = now_iso()
                    await broadcast(
                        room_id,
                        {
                            "type": "cursor_update",
                            "payload": {
                                "user_id": resolved_user_id,
                                "cursor": presence["cursor"],
                                "editing": presence["editing"],
                            },
                        },
                        skip_socket=websocket,
                    )
                continue

            if event_type == "typing_status":
                presence = room_runtime["presence"].get(resolved_user_id)
                if presence:
                    presence["typing"] = bool(payload.get("typing", False))
                    presence["editing"] = str(payload.get("editing", "notes"))
                    presence["last_seen"] = now_iso()
                    await broadcast(
                        room_id,
                        {
                            "type": "presence_state",
                            "payload": {"presence": list(room_runtime["presence"].values())},
                        },
                    )
                continue

            if event_type == "note_upsert":
                incoming_note = normalize_note(payload.get("note", {}), resolved_user_id)
                current_note = room_runtime["notes"].get(incoming_note["id"])

                if should_apply_incoming(incoming_note, current_note):
                    room_runtime["notes"][incoming_note["id"]] = incoming_note
                    await persist_room_state(room_id)
                    await broadcast(room_id, {"type": "note_upserted", "payload": {"note": incoming_note}})
                continue

            if event_type == "note_delete":
                note_id = str(payload.get("id", "")).strip()
                if not note_id:
                    continue
                existing_note = room_runtime["notes"].get(note_id, {})
                tombstone = normalize_note(
                    {
                        "id": note_id,
                        "content": existing_note.get("content", ""),
                        "position": existing_note.get("position", 0),
                        "deleted": True,
                        "meta": payload.get("meta", {}),
                    },
                    resolved_user_id,
                )

                if should_apply_incoming(tombstone, existing_note):
                    room_runtime["notes"][note_id] = tombstone
                    await persist_room_state(room_id)
                    await broadcast(room_id, {"type": "note_deleted", "payload": {"note": tombstone}})
                continue

            if event_type == "shape_upsert":
                incoming_shape = normalize_shape(payload.get("shape", {}), resolved_user_id)
                current_shape = room_runtime["shapes"].get(incoming_shape["id"])

                if should_apply_incoming(incoming_shape, current_shape):
                    room_runtime["shapes"][incoming_shape["id"]] = incoming_shape
                    await persist_room_state(room_id)
                    await broadcast(room_id, {"type": "shape_upserted", "payload": {"shape": incoming_shape}})
                continue

            if event_type == "shape_delete":
                shape_id = str(payload.get("id", "")).strip()
                if not shape_id:
                    continue
                existing_shape = room_runtime["shapes"].get(shape_id, {})
                tombstone = normalize_shape(
                    {
                        "id": shape_id,
                        "x": existing_shape.get("x", 40),
                        "y": existing_shape.get("y", 40),
                        "width": existing_shape.get("width", 140),
                        "height": existing_shape.get("height", 96),
                        "text": existing_shape.get("text", ""),
                        "color": existing_shape.get("color", "#A7F3D0"),
                        "shape_type": existing_shape.get("shape_type", "sticky"),
                        "deleted": True,
                        "meta": payload.get("meta", {}),
                    },
                    resolved_user_id,
                )

                if should_apply_incoming(tombstone, existing_shape):
                    room_runtime["shapes"][shape_id] = tombstone
                    await persist_room_state(room_id)
                    await broadcast(room_id, {"type": "shape_deleted", "payload": {"shape": tombstone}})
                continue

            if event_type == "drawing_upsert":
                incoming_drawing = normalize_drawing(payload.get("drawing", {}), resolved_user_id)
                current_drawing = room_runtime["drawings"].get(incoming_drawing["id"])

                if should_apply_incoming(incoming_drawing, current_drawing):
                    room_runtime["drawings"][incoming_drawing["id"]] = incoming_drawing
                    await persist_room_state(room_id)
                    await broadcast(
                        room_id,
                        {"type": "drawing_upserted", "payload": {"drawing": incoming_drawing}},
                    )
                continue

            if event_type == "drawing_delete":
                drawing_id = str(payload.get("id", "")).strip()
                if not drawing_id:
                    continue
                existing_drawing = room_runtime["drawings"].get(drawing_id, {})
                tombstone = normalize_drawing(
                    {
                        "id": drawing_id,
                        "kind": existing_drawing.get("kind", "path"),
                        "points": existing_drawing.get("points", []),
                        "x": existing_drawing.get("x", 0),
                        "y": existing_drawing.get("y", 0),
                        "width": existing_drawing.get("width", 0),
                        "height": existing_drawing.get("height", 0),
                        "stroke": existing_drawing.get("stroke", "#111111"),
                        "size": existing_drawing.get("size", 3),
                        "deleted": True,
                        "meta": payload.get("meta", {}),
                    },
                    resolved_user_id,
                )

                if should_apply_incoming(tombstone, existing_drawing):
                    room_runtime["drawings"][drawing_id] = tombstone
                    await persist_room_state(room_id)
                    await broadcast(room_id, {"type": "drawing_deleted", "payload": {"drawing": tombstone}})
                continue

            if event_type == "file_upsert":
                incoming_file = normalize_file(payload.get("file", {}), resolved_user_id)
                current_file = room_runtime["files"].get(incoming_file["id"])

                if should_apply_incoming(incoming_file, current_file):
                    room_runtime["files"][incoming_file["id"]] = incoming_file
                    await persist_room_state(room_id)
                    await broadcast(room_id, {"type": "file_upserted", "payload": {"file": incoming_file}})
                continue

            if event_type == "file_delete":
                file_id = str(payload.get("id", "")).strip()
                if not file_id:
                    continue
                existing_file = room_runtime["files"].get(file_id, {})
                tombstone = normalize_file(
                    {
                        "id": file_id,
                        "name": existing_file.get("name", "file"),
                        "stored_name": existing_file.get("stored_name", ""),
                        "url": existing_file.get("url", ""),
                        "mime_type": existing_file.get("mime_type", "application/octet-stream"),
                        "size": existing_file.get("size", 0),
                        "x": existing_file.get("x", 80),
                        "y": existing_file.get("y", 80),
                        "width": existing_file.get("width", 240),
                        "height": existing_file.get("height", 84),
                        "deleted": True,
                        "meta": payload.get("meta", {}),
                    },
                    resolved_user_id,
                )

                if should_apply_incoming(tombstone, existing_file):
                    room_runtime["files"][file_id] = tombstone
                    await persist_room_state(room_id)
                    await broadcast(room_id, {"type": "file_deleted", "payload": {"file": tombstone}})
                continue

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.error("WebSocket room error: %s", exc)
    finally:
        room_runtime["connections"] = [
            connection for connection in room_runtime["connections"] if connection != websocket
        ]
        room_runtime["presence"].pop(resolved_user_id, None)
        await broadcast(
            room_id,
            {"type": "presence_state", "payload": {"presence": list(room_runtime["presence"].values())}},
        )

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# @app.on_event("shutdown")
# async def shutdown_db_client():
#     client.close()

@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Starting...")
    yield
    print("Stopping...")
    
    