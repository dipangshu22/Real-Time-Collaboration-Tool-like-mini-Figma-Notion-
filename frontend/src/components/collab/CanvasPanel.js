import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { FileText, Move, Trash2 } from "lucide-react";

const defaultShapeText = {
  sticky: "Idea",
  task: "Task",
  frame: "Frame",
};

const shapeDrawTools = ["line", "rectangle", "circle"];

const toPathPoints = (points) => (points || []).map((point) => `${point[0]},${point[1]}`).join(" ");

const clampAbs = (value) => Math.max(1, Math.abs(value));

export default function CanvasPanel({
  activeTool,
  drawingColor,
  brushSize,
  presence,
  selfUserId,
  selectedShapeId,
  setSelectedShapeId,
  shapes,
  drawings,
  files,
  onCanvasClick,
  onCursorMove,
  onShapeMove,
  onDeleteShape,
  onDrawingCommit,
  onFileMove,
  onDeleteFile,
}) {
  const [draggingShape, setDraggingShape] = useState(null);
  const [draggingFile, setDraggingFile] = useState(null);
  const [draftDrawing, setDraftDrawing] = useState(null);

  const otherUsers = useMemo(
    () => presence.filter((participant) => participant.user_id !== selfUserId),
    [presence, selfUserId],
  );

  const handleMouseMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    onCursorMove(x, y);

    if (draggingShape) {
      onShapeMove(draggingShape.shapeId, x - draggingShape.offsetX, y - draggingShape.offsetY);
    }

    if (draggingFile) {
      onFileMove(draggingFile.fileId, x - draggingFile.offsetX, y - draggingFile.offsetY);
    }

    if (draftDrawing) {
      if (draftDrawing.kind === "path") {
        setDraftDrawing((previous) => ({
          ...previous,
          points: [...previous.points, [x, y]],
        }));
      } else {
        setDraftDrawing((previous) => ({
          ...previous,
          width: x - previous.x,
          height: y - previous.y,
        }));
      }
    }
  };

  const handleMouseDown = (event) => {
    if (event.target !== event.currentTarget) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    if (activeTool === "pen" || activeTool === "eraser") {
      setDraftDrawing({
        id: crypto.randomUUID(),
        kind: "path",
        points: [[x, y]],
        x,
        y,
        width: 0,
        height: 0,
        stroke: activeTool === "eraser" ? "#FDFBF7" : drawingColor,
        size: brushSize,
      });
      return;
    }

    if (shapeDrawTools.includes(activeTool)) {
      setDraftDrawing({
        id: crypto.randomUUID(),
        kind: activeTool,
        points: [],
        x,
        y,
        width: 0,
        height: 0,
        stroke: drawingColor,
        size: brushSize,
      });
    }
  };

  const handleMouseUp = () => {
    if (draftDrawing) {
      if (draftDrawing.kind === "path" && draftDrawing.points.length < 2) {
        setDraftDrawing(null);
      } else {
        onDrawingCommit(draftDrawing);
        setDraftDrawing(null);
      }
    }

    setDraggingShape(null);
    setDraggingFile(null);
  };

  const renderDrawingElement = (drawing, isDraft = false) => {
    const key = isDraft ? "draft" : drawing.id;

    if (drawing.kind === "path") {
      return (
        <polyline
          key={key}
          points={toPathPoints(drawing.points)}
          fill="none"
          stroke={drawing.stroke}
          strokeWidth={drawing.size}
          strokeLinejoin="round"
          strokeLinecap="round"
          data-testid={isDraft ? "draft-drawing-path" : `canvas-drawing-${drawing.id}`}
        />
      );
    }

    if (drawing.kind === "line") {
      return (
        <line
          key={key}
          x1={drawing.x}
          y1={drawing.y}
          x2={drawing.x + drawing.width}
          y2={drawing.y + drawing.height}
          stroke={drawing.stroke}
          strokeWidth={drawing.size}
          strokeLinecap="round"
          data-testid={isDraft ? "draft-drawing-line" : `canvas-drawing-${drawing.id}`}
        />
      );
    }

    if (drawing.kind === "rectangle") {
      return (
        <rect
          key={key}
          x={Math.min(drawing.x, drawing.x + drawing.width)}
          y={Math.min(drawing.y, drawing.y + drawing.height)}
          width={clampAbs(drawing.width)}
          height={clampAbs(drawing.height)}
          fill="transparent"
          stroke={drawing.stroke}
          strokeWidth={drawing.size}
          data-testid={isDraft ? "draft-drawing-rectangle" : `canvas-drawing-${drawing.id}`}
        />
      );
    }

    if (drawing.kind === "circle") {
      return (
        <ellipse
          key={key}
          cx={drawing.x + drawing.width / 2}
          cy={drawing.y + drawing.height / 2}
          rx={clampAbs(drawing.width) / 2}
          ry={clampAbs(drawing.height) / 2}
          fill="transparent"
          stroke={drawing.stroke}
          strokeWidth={drawing.size}
          data-testid={isDraft ? "draft-drawing-circle" : `canvas-drawing-${drawing.id}`}
        />
      );
    }

    return null;
  };

  return (
    <section className="neo-card relative flex min-h-[520px] flex-col border-2 border-black bg-[#F4F0EA] p-4" data-testid="canvas-panel">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-archivo text-xl font-black" data-testid="canvas-title">
          Live Canvas
        </h2>
        <p className="text-xs uppercase tracking-[0.18em]" data-testid="active-tool-label">
          Tool: {activeTool}
        </p>
      </div>

      <div
        className="relative flex-1 overflow-hidden border-2 border-black bg-[#FDFBF7]"
        style={{
          backgroundImage: "radial-gradient(#000000 1px, transparent 1px)",
          backgroundSize: "24px 24px",
          opacity: 1,
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={(event) => {
          if (event.target !== event.currentTarget || !["sticky", "task", "frame"].includes(activeTool)) return;
          const rect = event.currentTarget.getBoundingClientRect();
          onCanvasClick(event.clientX - rect.left, event.clientY - rect.top);
        }}
        data-testid="canvas-board"
      >
        <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full" data-testid="canvas-drawing-layer">
          {drawings.map((drawing) => renderDrawingElement(drawing))}
          {draftDrawing && renderDrawingElement(draftDrawing, true)}
        </svg>

        {shapes.map((shape) => (
          <article
            key={shape.id}
            className={`absolute border-2 border-black p-2 transition-transform duration-150 ${selectedShapeId === shape.id ? "z-20 scale-[1.01] shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]" : "z-10 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]"}`}
            style={{
              left: `${shape.x}px`,
              top: `${shape.y}px`,
              width: `${shape.width}px`,
              height: `${shape.height}px`,
              backgroundColor: shape.color,
            }}
            onMouseDown={(event) => {
              event.stopPropagation();
              setSelectedShapeId(shape.id);
              const box = event.currentTarget.getBoundingClientRect();
              const parent = event.currentTarget.parentElement.getBoundingClientRect();
              setDraggingShape({
                shapeId: shape.id,
                offsetX: event.clientX - box.left,
                offsetY: event.clientY - box.top,
                parentX: parent.left,
                parentY: parent.top,
              });
            }}
            data-testid={`canvas-shape-${shape.id}`}
          >
            <div className="mb-2 flex items-center justify-between text-xs uppercase tracking-[0.12em]" data-testid={`canvas-shape-header-${shape.id}`}>
              <span>{defaultShapeText[shape.shape_type] || "Block"}</span>
              <Move className="h-3 w-3" />
            </div>
            <p className="line-clamp-2 text-sm font-bold" data-testid={`canvas-shape-text-${shape.id}`}>
              {shape.text || "Double click note panel for details"}
            </p>
            {selectedShapeId === shape.id && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onDeleteShape(shape.id);
                }}
                className="absolute -right-2 -top-2 border-2 border-black bg-[#FFB3B3] p-1"
                data-testid={`canvas-shape-delete-${shape.id}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </article>
        ))}

        {files.map((fileCard) => {
          const fileHref = fileCard.url?.startsWith("http")
            ? fileCard.url
            : `${process.env.REACT_APP_BACKEND_URL}${fileCard.url}`;

          return (
            <article
              key={fileCard.id}
              className="absolute z-[18] border-2 border-black bg-[#FDFBF7] p-2 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]"
              style={{
                left: `${fileCard.x}px`,
                top: `${fileCard.y}px`,
                width: `${fileCard.width}px`,
                minHeight: `${fileCard.height}px`,
              }}
              onMouseDown={(event) => {
                event.stopPropagation();
                const box = event.currentTarget.getBoundingClientRect();
                setDraggingFile({
                  fileId: fileCard.id,
                  offsetX: event.clientX - box.left,
                  offsetY: event.clientY - box.top,
                });
              }}
              data-testid={`canvas-file-card-${fileCard.id}`}
            >
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <FileText className="mt-0.5 h-4 w-4" />
                  <div>
                    <p className="line-clamp-2 text-xs font-bold" data-testid={`canvas-file-name-${fileCard.id}`}>
                      {fileCard.name}
                    </p>
                    <p className="text-[10px] uppercase tracking-[0.15em]" data-testid={`canvas-file-meta-${fileCard.id}`}>
                      {Math.max(1, Math.round(fileCard.size / 1024))} KB
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDeleteFile(fileCard.id);
                  }}
                  className="border-2 border-black bg-[#FFB3B3] p-1"
                  data-testid={`canvas-file-delete-${fileCard.id}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>

              <a
                href={fileHref}
                target="_blank"
                rel="noreferrer"
                className="inline-block border-2 border-black bg-black px-2 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white"
                onClick={(event) => event.stopPropagation()}
                data-testid={`canvas-file-open-${fileCard.id}`}
              >
                Open File
              </a>
            </article>
          );
        })}

        {otherUsers.map((participant) => (
          <motion.div
            key={participant.user_id}
            className="pointer-events-none absolute left-0 top-0 z-30"
            animate={{
              x: participant.cursor?.x || 40,
              y: participant.cursor?.y || 40,
            }}
            transition={{
              type: "spring",
              stiffness: 360,
              damping: 30,
            }}
            data-testid={`remote-cursor-${participant.user_id}`}
          >
            <div className="h-3 w-3 border-2 border-black" style={{ backgroundColor: participant.color }} />
            <p
              className="mt-1 inline-block border border-black px-2 py-1 text-[10px] font-bold uppercase"
              style={{ backgroundColor: participant.color }}
              data-testid={`remote-cursor-label-${participant.user_id}`}
            >
              {participant.name}
            </p>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
