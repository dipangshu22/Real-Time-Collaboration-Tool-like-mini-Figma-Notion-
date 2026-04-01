import { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Circle,
  Eraser,
  Minus,
  MousePointer2,
  PenLine,
  RectangleHorizontal,
  SquareDashedMousePointer,
  StickyNote,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "../components/ui/button";
import CanvasPanel from "../components/collab/CanvasPanel";
import NotesPanel from "../components/collab/NotesPanel";
import PresencePanel from "../components/collab/PresencePanel";
import { useCollabSocket } from "../hooks/useCollabSocket";
import { uploadRoomFile } from "../lib/collabApi";
import {
  listToMap,
  presenceListToMap,
  shouldApplyIncoming,
  visibleDrawings,
  visibleFiles,
  visibleShapes,
  visibleSortedNotes,
} from "../lib/crdt";

const toolStyles = {
  cursor: "bg-black text-white",
  sticky: "bg-[#FFD166] text-black",
  task: "bg-[#A7F3D0] text-black",
  frame: "bg-[#BEE3F8] text-black",
  pen: "bg-[#FF9B71] text-black",
  eraser: "bg-[#FFE5D9] text-black",
  line: "bg-[#FFD6E0] text-black",
  rectangle: "bg-[#E9D5FF] text-black",
  circle: "bg-[#BFDBFE] text-black",
};

const DRAWING_TOOLS = ["pen", "eraser", "line", "rectangle", "circle"];

const getShapeConfig = (tool) => {
  if (tool === "task") {
    return { color: "#A7F3D0", text: "Task", shape_type: "task" };
  }
  if (tool === "frame") {
    return { color: "#BEE3F8", text: "Frame", shape_type: "frame" };
  }
  return { color: "#FFD166", text: "Idea", shape_type: "sticky" };
};

export default function WorkspacePage() {
  const navigate = useNavigate();
  const { roomId } = useParams();
  const [searchParams] = useSearchParams();
  const userName = searchParams.get("name") || localStorage.getItem("collab-display-name") || "Guest";
  const [activeTool, setActiveTool] = useState("sticky");
  const [drawingColor, setDrawingColor] = useState("#111111");
  const [brushSize, setBrushSize] = useState(4);
  const [selectedShapeId, setSelectedShapeId] = useState(null);
  const [notesMap, setNotesMap] = useState({});
  const [shapesMap, setShapesMap] = useState({});
  const [drawingsMap, setDrawingsMap] = useState({});
  const [filesMap, setFilesMap] = useState({});
  const [presenceMap, setPresenceMap] = useState({});
  const [isUploading, setIsUploading] = useState(false);
  const lastCursorSentRef = useRef(0);
  const fileInputRef = useRef(null);

  const applyNote = useCallback((incomingNote) => {
    setNotesMap((previous) => {
      const current = previous[incomingNote.id];
      if (!shouldApplyIncoming(incomingNote, current)) return previous;
      return { ...previous, [incomingNote.id]: incomingNote };
    });
  }, []);

  const applyShape = useCallback((incomingShape) => {
    setShapesMap((previous) => {
      const current = previous[incomingShape.id];
      if (!shouldApplyIncoming(incomingShape, current)) return previous;
      return { ...previous, [incomingShape.id]: incomingShape };
    });
  }, []);

  const applyDrawing = useCallback((incomingDrawing) => {
    setDrawingsMap((previous) => {
      const current = previous[incomingDrawing.id];
      if (!shouldApplyIncoming(incomingDrawing, current)) return previous;
      return { ...previous, [incomingDrawing.id]: incomingDrawing };
    });
  }, []);

  const applyFile = useCallback((incomingFile) => {
    setFilesMap((previous) => {
      const current = previous[incomingFile.id];
      if (!shouldApplyIncoming(incomingFile, current)) return previous;
      return { ...previous, [incomingFile.id]: incomingFile };
    });
  }, []);

  const { connectionState, sendEvent, stableUserId } = useCollabSocket({
    roomId,
    userName,
    handlers: {
      onEvent: (event) => {
        if (event.type === "snapshot") {
          setNotesMap(listToMap(event.payload.notes));
          setShapesMap(listToMap(event.payload.shapes));
          setDrawingsMap(listToMap(event.payload.drawings));
          setFilesMap(listToMap(event.payload.files));
          setPresenceMap(presenceListToMap(event.payload.presence));
        }

        if (event.type === "note_upserted" || event.type === "note_deleted") {
          applyNote(event.payload.note);
        }

        if (event.type === "shape_upserted" || event.type === "shape_deleted") {
          applyShape(event.payload.shape);
        }

        if (event.type === "drawing_upserted" || event.type === "drawing_deleted") {
          applyDrawing(event.payload.drawing);
        }

        if (
          event.type === "file_added"
          || event.type === "file_upserted"
          || event.type === "file_deleted"
        ) {
          applyFile(event.payload.file);
        }

        if (event.type === "presence_state") {
          setPresenceMap(presenceListToMap(event.payload.presence));
        }

        if (event.type === "cursor_update") {
          setPresenceMap((previous) => {
            const participant = previous[event.payload.user_id];
            if (!participant) return previous;
            return {
              ...previous,
              [event.payload.user_id]: {
                ...participant,
                cursor: event.payload.cursor,
                editing: event.payload.editing,
              },
            };
          });
        }
      },
    },
  });

  const notes = useMemo(() => visibleSortedNotes(notesMap), [notesMap]);
  const shapes = useMemo(() => visibleShapes(shapesMap), [shapesMap]);
  const drawings = useMemo(() => visibleDrawings(drawingsMap), [drawingsMap]);
  const files = useMemo(() => visibleFiles(filesMap), [filesMap]);
  const participants = useMemo(() => Object.values(presenceMap), [presenceMap]);

  const getMeta = () => ({ timestamp: Date.now(), actor: stableUserId });

  const createNote = () => {
    const nextPosition = notes.length ? Number(notes[notes.length - 1].position || 0) + 1 : 0;
    const note = {
      id: crypto.randomUUID(),
      content: "",
      position: nextPosition,
      deleted: false,
      meta: getMeta(),
    };

    applyNote(note);
    sendEvent("note_upsert", { note });
  };

  const updateNote = (noteId, content, position) => {
    const note = {
      id: noteId,
      content,
      position,
      deleted: false,
      meta: getMeta(),
    };

    applyNote(note);
    sendEvent("note_upsert", { note });
  };

  const deleteNote = (noteId) => {
    const note = notesMap[noteId];
    if (!note) return;
    const tombstone = { ...note, deleted: true, meta: getMeta() };
    applyNote(tombstone);
    sendEvent("note_delete", { id: noteId, meta: tombstone.meta });
  };

  const createShape = (x, y) => {
    if (!(["sticky", "task", "frame"].includes(activeTool))) return;
    const shapeConfig = getShapeConfig(activeTool);
    const shape = {
      id: crypto.randomUUID(),
      x,
      y,
      width: activeTool === "frame" ? 220 : 160,
      height: activeTool === "frame" ? 140 : 96,
      deleted: false,
      meta: getMeta(),
      ...shapeConfig,
    };

    applyShape(shape);
    setSelectedShapeId(shape.id);
    sendEvent("shape_upsert", { shape });
  };

  const moveShape = (shapeId, x, y) => {
    const shape = shapesMap[shapeId];
    if (!shape || shape.deleted) return;

    const updatedShape = {
      ...shape,
      x: Math.max(0, x),
      y: Math.max(0, y),
      meta: getMeta(),
    };

    applyShape(updatedShape);
    sendEvent("shape_upsert", { shape: updatedShape });
  };

  const deleteShape = (shapeId) => {
    const shape = shapesMap[shapeId];
    if (!shape) return;
    const tombstone = { ...shape, deleted: true, meta: getMeta() };
    applyShape(tombstone);
    sendEvent("shape_delete", { id: shapeId, meta: tombstone.meta });
    setSelectedShapeId(null);
  };

  const commitDrawing = (drawingInput) => {
    const drawing = {
      ...drawingInput,
      id: drawingInput.id || crypto.randomUUID(),
      deleted: false,
      meta: getMeta(),
    };
    applyDrawing(drawing);
    sendEvent("drawing_upsert", { drawing });
  };

  const moveFileCard = (fileId, x, y) => {
    const fileCard = filesMap[fileId];
    if (!fileCard || fileCard.deleted) return;

    const updated = {
      ...fileCard,
      x: Math.max(0, x),
      y: Math.max(0, y),
      meta: getMeta(),
    };

    applyFile(updated);
    sendEvent("file_upsert", { file: updated });
  };

  const deleteFileCard = (fileId) => {
    const fileCard = filesMap[fileId];
    if (!fileCard) return;
    const tombstone = { ...fileCard, deleted: true, meta: getMeta() };
    applyFile(tombstone);
    sendEvent("file_delete", { id: fileId, meta: tombstone.meta });
  };

  const handleUploadFiles = async (event) => {
    const selectedFiles = Array.from(event.target.files || []);
    if (!selectedFiles.length) return;

    try {
      setIsUploading(true);
      for (const file of selectedFiles) {
        const uploaded = await uploadRoomFile(roomId, file);
        applyFile(uploaded);
      }
      toast.success(`${selectedFiles.length} file(s) uploaded to the canvas.`);
    } catch (error) {
      console.error("File upload failed", error);
      toast.error("Some files could not be uploaded.");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const publishTypingState = (typing) => {
    sendEvent("typing_status", { typing, editing: "notes" });
  };

  const publishCursor = (x, y) => {
    const now = Date.now();
    if (now - lastCursorSentRef.current < 40) return;
    lastCursorSentRef.current = now;
    sendEvent("cursor_move", { x, y, editing: "canvas" });
  };

  const isDrawingToolActive = DRAWING_TOOLS.includes(activeTool);

  const copyRoomLink = async () => {
    const link = `${window.location.origin}/room/${roomId}`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Room link copied to clipboard.");
    } catch (error) {
      console.error("Clipboard write failed", error);
      toast.error("Clipboard access was blocked. Please copy the URL from the browser bar.");
    }
  };

  return (
    <main className="min-h-screen overflow-x-hidden bg-[linear-gradient(170deg,#fdfbf7_0%,#f7f2e8_55%,#fff4df_100%)] px-6 py-8 md:px-10 md:py-10" data-testid="workspace-page">
      <section className="mx-auto flex w-full max-w-[1500px] flex-col gap-6">
        <header className="neo-card reveal-up flex flex-wrap items-center justify-between gap-4 border-2 border-black bg-white px-5 py-4" data-testid="workspace-top-bar">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={() => navigate("/")}
              className="neo-button h-10 bg-black px-3 text-white"
              data-testid="back-to-home-button"
            >
              <ArrowLeft className="h-4 w-4" /> Home
            </Button>
            <div className="border-2 border-black bg-[#FFD166] px-3 py-2 text-sm font-bold uppercase tracking-[0.16em]" data-testid="workspace-room-badge">
              Room: {roomId}
            </div>
            <div className="border-2 border-black bg-[#A7F3D0] px-3 py-2 text-sm font-bold" data-testid="workspace-user-badge">
              {userName}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2" data-testid="canvas-tool-buttons">
            <button
              type="button"
              onClick={() => setActiveTool("cursor")}
              className={`neo-tool ${activeTool === "cursor" ? "ring-2 ring-black" : ""} ${toolStyles.cursor}`}
              data-testid="tool-cursor-button"
            >
              <MousePointer2 className="h-4 w-4" /> Cursor
            </button>
            <button
              type="button"
              onClick={() => setActiveTool("sticky")}
              className={`neo-tool ${activeTool === "sticky" ? "ring-2 ring-black" : ""} ${toolStyles.sticky}`}
              data-testid="tool-sticky-button"
            >
              <StickyNote className="h-4 w-4" /> Sticky
            </button>
            <button
              type="button"
              onClick={() => setActiveTool("task")}
              className={`neo-tool ${activeTool === "task" ? "ring-2 ring-black" : ""} ${toolStyles.task}`}
              data-testid="tool-task-button"
            >
              <SquareDashedMousePointer className="h-4 w-4" /> Task
            </button>
            <button
              type="button"
              onClick={() => setActiveTool("frame")}
              className={`neo-tool ${activeTool === "frame" ? "ring-2 ring-black" : ""} ${toolStyles.frame}`}
              data-testid="tool-frame-button"
            >
              <SquareDashedMousePointer className="h-4 w-4" /> Frame
            </button>
            <button
              type="button"
              onClick={() => setActiveTool("pen")}
              className={`neo-tool ${activeTool === "pen" ? "ring-2 ring-black" : ""} ${toolStyles.pen}`}
              data-testid="tool-pen-button"
            >
              <PenLine className="h-4 w-4" /> Pen
            </button>
            <button
              type="button"
              onClick={() => setActiveTool("eraser")}
              className={`neo-tool ${activeTool === "eraser" ? "ring-2 ring-black" : ""} ${toolStyles.eraser}`}
              data-testid="tool-eraser-button"
            >
              <Eraser className="h-4 w-4" /> Erase
            </button>
            <button
              type="button"
              onClick={() => setActiveTool("line")}
              className={`neo-tool ${activeTool === "line" ? "ring-2 ring-black" : ""} ${toolStyles.line}`}
              data-testid="tool-line-button"
            >
              <Minus className="h-4 w-4" /> Line
            </button>
            <button
              type="button"
              onClick={() => setActiveTool("rectangle")}
              className={`neo-tool ${activeTool === "rectangle" ? "ring-2 ring-black" : ""} ${toolStyles.rectangle}`}
              data-testid="tool-rectangle-button"
            >
              <RectangleHorizontal className="h-4 w-4" /> Rect
            </button>
            <button
              type="button"
              onClick={() => setActiveTool("circle")}
              className={`neo-tool ${activeTool === "circle" ? "ring-2 ring-black" : ""} ${toolStyles.circle}`}
              data-testid="tool-circle-button"
            >
              <Circle className="h-4 w-4" /> Circle
            </button>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleUploadFiles}
              data-testid="file-upload-input"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="neo-tool bg-[#CFFAFE] text-black"
              data-testid="upload-files-button"
            >
              <Upload className="h-4 w-4" /> {isUploading ? "Uploading..." : "Upload File"}
            </button>

            {isDrawingToolActive && (
              <div className="flex items-center gap-2 border-2 border-black bg-[#fffdf7] px-3 py-2" data-testid="drawing-controls-panel">
                <label className="text-xs font-bold uppercase tracking-[0.12em]" htmlFor="drawing-color-input" data-testid="drawing-color-label">
                  Color
                </label>
                <input
                  id="drawing-color-input"
                  type="color"
                  value={drawingColor}
                  onChange={(event) => setDrawingColor(event.target.value)}
                  className="h-8 w-10 border-2 border-black bg-white"
                  data-testid="drawing-color-input"
                />
                <label className="text-xs font-bold uppercase tracking-[0.12em]" htmlFor="brush-size-range" data-testid="drawing-size-label">
                  Size
                </label>
                <input
                  id="brush-size-range"
                  type="range"
                  min="1"
                  max="16"
                  value={brushSize}
                  onChange={(event) => setBrushSize(Number(event.target.value))}
                  data-testid="brush-size-range"
                />
                <span className="text-xs font-bold" data-testid="brush-size-value">{brushSize}px</span>
              </div>
            )}
          </div>
        </header>

        <section className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)_300px]" data-testid="workspace-main-grid">
          <NotesPanel
            notes={notes}
            onAddNote={createNote}
            onUpdateNote={updateNote}
            onDeleteNote={deleteNote}
            onTyping={publishTypingState}
          />

          <CanvasPanel
            activeTool={activeTool}
            presence={participants}
            selfUserId={stableUserId}
            selectedShapeId={selectedShapeId}
            setSelectedShapeId={setSelectedShapeId}
            shapes={shapes}
            drawings={drawings}
            files={files}
            drawingColor={drawingColor}
            brushSize={brushSize}
            onCanvasClick={createShape}
            onCursorMove={publishCursor}
            onShapeMove={moveShape}
            onDeleteShape={deleteShape}
            onDrawingCommit={commitDrawing}
            onFileMove={moveFileCard}
            onDeleteFile={deleteFileCard}
          />

          <PresencePanel
            participants={participants}
            connectionState={connectionState}
            roomId={roomId}
            onCopyLink={copyRoomLink}
          />
        </section>
      </section>
    </main>
  );
}
