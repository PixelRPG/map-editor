# AI Collaborator — the MCP/D-Bus assistant as a live in-editor peer

> Status: tracked in the [phases](#phases) section (per-item status markers) — the single source of truth for what's landed vs planned.

The `org.pixelrpg.maker.Control` D-Bus interface + the MCP bridge (see
[the orchestrator work in `TODO.md`]) started as a **developer** tool for
driving/inspecting the editor. This doc reframes it as an **end-user
feature**: an AI assistant that works *inside* the editor as a live
collaborator the user can watch in real time — its cursor moves, its
edits appear, it shows up in the presence roster — exactly like a remote
human peer.

## The door is shut

`Control` opens any file and runs any action for whoever calls it, so it is not
there by itself. The app exports it only when it was started with
`PIXELRPG_CONTROL=1` (`services/control-door.ts`), which the bridge sets for what
it launches and the checks for what they drive. The installed app has no such
door. `scripts/smoke-open-map.mjs` starts the app without the variable and fails
when it answers. What every GTK app exports, its `app.*` and `win.*` actions, is
still there. A way in for people, with a question first, is not built yet.

## Core idea

The AI is a **virtual, in-process collaborator**, not a second app or a
network peer. It drives the user's single running editor through Control
(D-Bus/MCP) and is represented through the **same collaboration
machinery** a human peer uses:

- **Edits** → the engine's op-log. `paint_tile` already routes through
  `Engine.executeCommand` → `Command` → `COMMAND_EXECUTED`, the exact
  path a user edit takes. The edits apply + render immediately.
- **Presence + cursor** → the engine's awareness layer
  (`AwarenessManager`) + `RemoteCursorRenderer`. The AI publishes a
  `presence` + `cursor` frame; the existing renderer draws a labelled dot.

### Why this is the right architecture

It **reuses** what already exists (op-log, awareness, cursor renderer)
and needs no second process at all:

- One editor process (the user's) — renders normally, no second engine,
  no WebRTC / GStreamer for the AI itself; the AI↔editor channel is
  D-Bus/MCP.
- The AI's presence/cursor are injected **locally** into an
  `AwarenessManager` whose `send` is a no-op (nothing goes on a wire) —
  and relay verbatim to remote peers when a real session is live
  (Phase 5).

So the collaboration investment (op-log + awareness) pays off as a
shippable product feature with zero extra infrastructure. (The
WebRTC pair-edit path works too, but the in-process AI doesn't depend
on it.)

## How it maps onto existing code

| Concern | Mechanism | Reuse |
|---|---|---|
| AI edits | `Engine.executeCommand` (op-log) via `paint_tile` etc. | already there |
| AI cursor | local `AwarenessManager` + `RemoteCursorRenderer`, fed `handleInbound({type:'cursor', peerId:'ai-assistant', …})` | already there — just not session-bound |
| AI presence (name/colour) | `handleInbound({type:'presence', …})` | already there |
| Edit attribution | visual: tile flash in the assistant's colour. **On the wire:** assistant-initiated mutations carry `Operation.origin = ASSISTANT_PEER_ID` (threaded explicitly Control → `paintTileAt`/`placeObjectAt`/`WindowControl.undoRedo` → `executeCommand`/`undo`/`redo` → `COMMAND_EXECUTED`/`COMMAND_REVERTED` → `Operation`; Control-driven `win.undo`/`win.redo` route through `WindowControl.undoRedo` because the GAction has no initiator channel), while `peerId`/`seq` stay the host's — so echo suppression and the snapshot `opWatermark` are untouched. Receivers surface it via `EngineEvent.REMOTE_COMMAND_APPLIED { command, direction, origin }` and **draw the same flash** (`packages/engine/src/services/attributed-flash.ts`, redesign step 8.3), asking the command itself where it landed via `Command.footprint()`. **On the undo stack:** AI edits deliberately stay on the host's stack with no marker — see § Undo attribution. | done (wire + UI, both sides) |
| Presence UI (roster, pause) | new small UI on top of awareness state | Phase 3 |

The one architectural move: **decouple the awareness + cursor renderer
from `CollabSession`** so a local virtual peer can publish presence/cursor
without a live session. `RemoteCursorRenderer(engine, awareness)` already
takes a plain `AwarenessManager` — so the engine owns a local one for
virtual peers.

## Phases

1. **Presence + cursor (done).** `Engine` delegates to an
   `AssistantPresenceController` (`services/assistant-presence.ts`) that owns
   a lazily-created local `AwarenessManager` + `RemoteCursorRenderer` for the
   virtual peer; the Engine exposes thin `setAssistant*` pass-throughs. Control:
   `SetAssistantCursor(tileX, tileY)`, `SetAssistantInfo(name, color)`,
   `HideAssistant`. Bridge tools: `assistant_cursor` / `assistant_info` /
   `assistant_hide`. Result: the user watches a labelled "AI Assistant"
   cursor move over the map.
2. **Edit attribution (done — visual + wire).** When the assistant paints,
   the tile gets a brief fading outline in the assistant's colour ("AI
   painted here") so edits are visibly the AI's in the moment. What
   decides is the edit itself: assistant-initiated ops carry
   `Operation.origin = ASSISTANT_PEER_ID` (the initiator is an explicit
   parameter through Control → engine — no ambient "current actor" state),
   on the wire as well, so every peer can attribute them to the AI.
   `attachEditFlash` (`services/attributed-flash.ts`) hears of the edits
   done here and of those that come in (`COMMAND_EXECUTED`,
   `REMOTE_COMMAND_APPLIED`) and outlines both the same way, so the AI's
   work looks the same on every peer as on its host. Where to draw comes from the command itself —
   optional `Command.footprint(): CommandFootprint | null`, implemented
   by the tile/object commands — not from a `switch` on `kind` in the
   UI, which would have gone stale at the next command. Layer-level
   commands have no footprint and flash nothing: there is no tile to
   point at. Both `apply` and `revert` flash — an AI undo is as much
   "the AI changed this" as its paint was.
3. **Presence UI + control (done).** Two surfaces, one roster. The
   **Together** dialog (`apps/maker-gjs/src/widgets/together-dialog.ts`,
   redesign step 8.1) is the window-level one: a *People* group that
   exists even solo, with the AI as an `Adw.SwitchRow` reading "is it
   taking part" rather than a Pause button — same state, phrased
   positively. The `PixelRpgRosterChip`
   (`packages/gjs/src/widgets/editor/roster-chip.ts`) is the in-canvas
   one: an avatar stack in the scene editor's top-right context pill
   that *opens* Together (redesign step 8.2 turned it into a plain
   `Gtk.Button` over `win.share-session`). It is always there — an
   invite icon while the roster is empty — so "who is building this
   with me" is one tap from the canvas whether or not anyone is. Both drive the single
   `win.toggle-assistant-paused` stateful action — there is exactly one
   writer, and the switch seeds itself back from
   `notify::assistant-enabled`. `get_status` reports
   `assistantPaused` / `assistantPresent` so the agent can stop *before*
   hitting errors. Pause is **enforced**, not advisory — every mutating
   Control method is rejected with a typed error while paused, and the
   control plane can never flip the pause action itself. Full semantics
   in [Pause contract](#pause-contract).
4. **Follow-cam + activation UX (done).** An opt-in Follow toggle on the
   assistant's roster row. There is no follow *action*: the chip emits
   `participant-activated` with the peer id, `SceneEditorView` forwards it
   to `CollabPresenceController.onParticipantActivated`, which toggles
   follow for that peer — `Engine.setFollowAssistant` for the AI (it owns
   its own cursor), `panCameraTo` as a human peer's cursor arrives. Follow
   is per-participant, so it never was a window-level boolean. It pans the
   camera to the followed cursor on each move; off by default
   so the view isn't yanked around. The first time the assistant becomes
   present, a toast ("AI assistant is now editing with you") announces it —
   a clear, consent-style cue rather than a silent takeover.
5. **Unify with real collaboration (done).** The AI participates alongside
   human peers in a real `CollabSession`: its **edits** already flow over
   the shared op-log, and its **cursor/presence** relay to remote peers via
   `AwarenessManager.relay` (a verbatim send-as-virtual-peer frame), wired
   to the live session in `ApplicationWindow._wireAssistantRelay` on the
   SessionService `state-changed` event and cleared when idle. Verified
   live: a remote joiner renders the host's "AI Assistant" cursor.

## Pause contract

Pause is the **human's** safety switch over the AI — never the other way
round. It is enforced at two layers: the Control D-Bus service rejects
every **mutating** method with a typed `assistant-paused` error (the MCP
bridge surfaces the message verbatim, so the driver learns the cause and
the way out instead of getting silence), and the engine additionally
rejects the assistant's canvas channel (`paintTileAt` / `placeObjectAt` /
`setAssistantCursor` return `false`) as defense in depth. The
classification is code + spec, not prose:
`apps/maker-gjs/src/services/assistant-pause-policy.ts` (every Control
method must be classified there — the guard throws on unclassified
names — and `assistant-pause-policy.spec.ts` pins the table).

| Surface | While paused | Who can toggle / notes |
|---|---|---|
| `GetStatus`, `Screenshot`, `ListActions`, `ListRecentProjects`, `ListTemplates`, `GetSessionState`, `PresentWindow` | **allowed** | read-only/diagnostic (`PresentWindow` is required by the bridge's screenshot retry) |
| `SetAssistantInfo`, `HideAssistant` | **allowed** | the assistant's own presence channel (labelling / explicit opt-out) |
| `SetAssistantCursor` | rejected — returns `false` | engine-gated; the bridge hint names the pause |
| `PaintTile`, `PlaceObject`, `OpenProject`, `SetZoom`, `ResizeWindow`, `StartSession`, `JoinSession`, `FollowParticipant`, `ActivateAction`, `ChangeActionState` | rejected — `assistant-paused` D-Bus error | the whole action plane counts as mutating: every `win.*` / `app.*` action mutates project data or the user's UI, so there is no per-action allowlist today |
| `win.toggle-assistant-paused` via Control (`ActivateAction` / `ChangeActionState`) | rejected — `human-only-action` error, **paused or not** | only the user toggles pause (Together's AI switch or the primary menu); the AI can never un-pause itself |
| the user's **own UI** | **unaffected** | pause gates the AI, never the human — e.g. the Props "Remove" button works while paused (`Engine.removeObject` is deliberately ungated; the assistant has no Control-side remove) |

`get_status.assistantPaused` reports the pause from the window-side
single source (correct even with no live engine), so a well-behaved
agent stops before hitting the errors. Mutating Control calls that
cannot act for *other* reasons also fail typed instead of silently
"succeeding": `no-engine` (e.g. `SetZoom`, `win.undo`, `win.play`
without an open scene) and `nothing-to-undo` / `nothing-to-redo` on
empty stacks. `unsaved-changes` answers `OpenProject`, `JoinSession`,
`win.create-project` and `win.close-project` when the open project holds a
change that could not be saved: a person is asked, a driver has nobody to
answer.

## State ownership & engine recreation

The engine is **disposed on every scene-editor exit** and recreated on
re-entry, so per-engine assistant fields (`_assistantPaused`,
`_assistantInfo`, `_followAssistant`, the Phase-5 frame relay) are
push-down caches, never owners. The durable owners live window-side:
the `AssistantStateService`
(`apps/maker-gjs/src/services/assistant-state.service.ts` — presence,
name/colour, pause; the `win.toggle-assistant-paused` GAction state is
its GTK-binding mirror, written in the same handler) plus the stateful
`win.*` GActions for the view flags.

On every engine (re)creation `ApplicationWindow._syncEngineUiState()`
re-pushes the full set via `engine-state-sync.ts` (the one spec-guarded
list — a new stateful toggle belongs there): active tool
(`win.set-tool`), objects visibility (`win.toggle-objects`), grid
(`win.toggle-grid`), layer dimming (`win.toggle-transparency`), wall
hatching (`win.toggle-walls`), the armed object brush (owned by the scene
editor view), assistant pause + identity/presence, camera-follow state, and the
assistant awareness relay (re-wired from the live session).
`win.play` is the deliberate exception: it is reset to `false` on
scene-editor exit instead (a fresh scene starts in editor mode). This
kills the old drift class where a paused assistant silently resumed
after a Library detour.

## Auto-presence — external drivers always surface as the AI

A driver doesn't have to announce itself with `SetAssistantInfo` to be
visible. Every **mutating** Control method — `ActivateAction`,
`ChangeActionState`, `OpenProject`, `StartSession`, `JoinSession`,
`SetZoom`, `ResizeWindow`, `PaintTile`, `PlaceObject`,
`FollowParticipant` — calls `_surfaceAssistantActivity`
(`apps/maker-gjs/src/services/control-dbus.service.ts`), which ensures
the assistant participant exists in the roster — so the user always
sees that an AI/automation is acting, even when the driver never
introduces itself. Tile-targeted mutations additionally move the
assistant cursor onto the target tile, making the activity followable
on the map; non-spatial mutations (`ResizeWindow`, session methods)
surface presence only. Read-only methods (`GetStatus`, `Screenshot`, …)
stay silent; `HideAssistant` remains the explicit opt-out when a driver
finishes.

## Roster chip (participant switcher)

The `RosterChip` in the scene editor's context pill is not AI-specific —
it renders the **live roster** and opens the window-level **Together**
dialog, which is where every per-participant control now lives. Same
roster (`ApplicationWindow.getParticipants`), different reach: the chip
is where you are already looking while painting, so it answers "who is
here" at a glance and hands off anything that needs a row.

Redesign step 8.2 collapsed it into a `Gtk.Button` with
`action-name="win.share-session"`. It used to carry a popover with one
row per participant, which was the only Follow control in the app — that
is why 8.1 had to land Follow in Together before the chip could change.
Two rows of controls for one roster is one too many, and the popover was
the one that could not grow.

- **Chip** — overlapping discs in each participant's cursor colour, the
  AI's marked with a star, capped at three with a "+N" caption. It is a
  custom `vfunc_snapshot` widget (`AvatarStack`) rather than a row of
  `Adw.Avatar`s because the overlap needs negative spacing, which GTK
  forbids. Geometry and the cap live in `roster-chip.geometry.ts`. With
  nobody else in the project it draws `contact-new-symbolic` instead,
  tooltipped "Invite someone to this project".
- **Roster** — the window aggregates the local AI assistant + every peer
  from the session awareness (`ApplicationWindow.getParticipants`), each a
  row in **Together**. The row renders a "Simple view" / "Full view"
  subtitle when the entry carries a tier, which nothing fills yet — the
  awareness `presence` frame has no tier field (`TODO.md`, Simple view).
  A relayed AI on a joiner appears as a session peer with
  `ASSISTANT_PEER_ID`, flagged `isAI`. Exposed in `get_status`
  (`participants`, `followedPeerId`).
- **Follow** — the Follow button on a Together row ties the camera to
  that participant (`CollabPresenceController` → `Engine.panCameraTo` on
  the followed peer's awareness cursor; the engine self-pans for the AI),
  and follows them between **maps** — but only maps: a peer stepping into
  the Library does not drag your whole shell along (step 8.2). An OSD
  banner says "Following X · Stop" for as long as it lasts, and your own
  tap or drag on the canvas ends it, because taking the wheel back is how
  you stop following. Deliberately not `COMMAND_EXECUTED`: the AI edits
  through the same engine, so a command-based cancel would stop
  following the AI on its own first edit. Also driveable via
  `Control.FollowParticipant` / the `follow_participant` MCP tool.
- **AI pause** is a suffix on the AI's Together row, bound to
  `win.toggle-assistant-paused`; while paused the chip draws a pause badge
  over the AI's disc, so the state is readable from the canvas.

So "watch what a collaborator is doing" works uniformly for the AI and for
human peers — the AI was just the first participant.

**Why a chip and not a bar.** The bottom-left `FloatingCollaborators` bar
this replaces cost ~13 700 px² of canvas whenever anyone was in the
session — which includes every agent-driven session, since the assistant
joins as soon as an agent acts. The roster is the content and the pill was
only the frame, so only the frame changed. A chip is ~186 px of context
pill at its widest rung where the bar was ~13 700 px² of canvas, which is
why it can now afford to be there even when you are alone.

## UX / product considerations

- **Transparency + consent** — it must be obvious an AI is acting; a
  visible presence chip + a Pause/Stop control are non-negotiable for the
  end-user feature.
- **Undo attribution** — AI edits share the op-log/undo stack with the
  host's own edits **by design**: the AI acts inside the host's editor,
  so the human must always be able to Ctrl+Z an AI mistake with the
  ordinary undo affordance — a separate AI stack (or excluding AI ops
  from undo) would take that control away. On the wire the same edits
  ARE distinguishable (`Operation.origin = ASSISTANT_PEER_ID`); the
  local stack deliberately carries no originator marker today. What an
  assistant builds from outside (`build`, `services/assistant-in-app.ts`)
  is one step there, and an undo or redo of it is named by a message, so
  nobody takes it for their own. If
  "undo only the AI's changes" is ever wanted, the origin already
  threaded through `executeCommand` is the seam to hang it on
  (per-entry origin on `UndoStackComponent`) — explicitly future work,
  not a gap in the current model.
- **Gating** — the dev path stays env-driven; the *product* path needs a
  deliberate in-app enable.
- **Cursor throttle** — `AwarenessManager` already throttles; the AI's
  cursor updates ride the same path.

## Related concepts

- [`editor-architecture.md`](editor-architecture.md) — the ECS op-log +
  awareness are the data-driven model; the AI is simply another
  participant feeding it. This is why "data-driven" matters: GTK view,
  op-log, human peers, the D-Bus/MCP control surface, **and** the AI
  collaborator are all observers/drivers of one model.
- [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md) —
  the AI collaborator is the in-process special case of the multi-peer
  design; Phase 5 merges the two.
