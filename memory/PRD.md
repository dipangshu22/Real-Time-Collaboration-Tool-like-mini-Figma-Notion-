# PRD — Real-Time Collaboration Tool (Mini Figma/Notion)

## Original Problem Statement
Build a real-time collaboration app (mini Figma/Notion) where multiple users edit simultaneously, featuring state synchronization, concurrency handling, WebSockets, live cursors/presence, optimistic UI updates, and CRDT/basic sync strategy in React.

## User Choices (Captured)
- Collaboration mode: **Both canvas + notes**
- Access model: **No login, room-link based**
- Conflict strategy: **CRDT-style merge**
- Presence features: **Live cursors + typing/editing indicators**
- Persistence: **Current room state only**

## Architecture Decisions
- **Frontend:** React + React Router + shadcn/ui + Sonner + Framer Motion
- **Backend:** FastAPI + WebSocket endpoint + REST room endpoints
- **Database:** MongoDB (Motor), persistent room snapshot (notes + canvas shapes)
- **Sync Strategy:** LWW element-map style CRDT merge using (timestamp, actor) metadata per operation
- **Realtime Transport:** Native WebSocket endpoint at /api/ws/rooms/{room_id}

## User Personas
1. **Collaborative Designers/Builders**: need a fast shared canvas and notes in one room.
2. **Workshop Facilitators**: share room links quickly without account friction.
3. **Small Product Teams**: need live presence and lightweight conflict handling.

## Core Requirements (Static)
- Create/join room by link without auth
- Simultaneous edits by multiple users
- Live presence + cursors + typing indicators
- Conflict-safe merge strategy (CRDT-style)
- Optimistic client updates
- Persist current state of notes/canvas

## Implementation Log
### 2026-04-01
- Implemented neo-brutalist landing page with room create/join flow
- Added full workspace route with split layout: shared notes, live canvas, presence panel
- Implemented WebSocket realtime engine for note and shape operations
- Added CRDT-style merge logic (timestamp+actor conflict resolution) on backend and frontend
- Added live presence, cursor movement, and typing/editing indicator propagation
- Added MongoDB state persistence for room notes/shapes snapshots
- Added robust copy-link handling with permission-denied fallback toast
- Fixed backend room-id validation edge case for whitespace-only input
- Added full drawing toolkit on canvas: pen, eraser, line, rectangle, circle
- Added drawing controls: color picker + brush size slider
- Implemented realtime drawing synchronization across concurrent users via WebSocket + CRDT merge metadata
- Added local file upload pipeline for ANY file type with backend storage in `/app/backend/uploads/{room_id}`
- Added draggable file cards directly on canvas with realtime sync and open-file links
- Extended room snapshot schema and persistence to include `drawings` and `files`
- Added backend routes: `POST /api/rooms/{room_id}/files`, `GET /api/uploads/{room_id}/{stored_name}`

## Prioritized Backlog
### P0 (Must Have Next)
- Add reconnect backoff + offline banner for unstable networks
- Add operation batching/debouncing for high-frequency canvas drag updates
- Add upload size limits + streaming/chunked handling to avoid high memory usage for very large files

### P1 (Should Have)
- Add note block ordering controls and richer text formatting
- Add additional shape tools (line, arrow, text box)
- Add cursor trails / selection boxes for stronger co-edit context

### P2 (Nice to Have)
- Add room templates (brainstorm, retro, standup)
- Add export to JSON/Markdown
- Add read-only spectator mode

## Next Tasks List
1. Implement websocket reconnect strategy with exponential backoff and state resync.
2. Reduce network chatter during drag/edit via throttled op batching.
3. Expand canvas toolset and richer collaborative editing interactions.
4. Add lightweight room activity log (non-versioned) for context visibility.
