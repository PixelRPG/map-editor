import type Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import type Gtk from '@girs/gtk-4.0'
import {
  type AgentMapData,
  buildAgentMapData,
  type EditorTool,
  isPieceStamp,
  type RuntimeSnapshot,
  type SpriteSetData,
} from '@pixelrpg/engine'
import type { CollaboratorEntry } from '@pixelrpg/gjs'

import type { ResponsiveEditorView } from '../widgets/responsive-editor-view.ts'
import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import { type ActionDescriptor, describeActions, requireActionGroup } from './action-inspector.ts'
import type { AssistantStateService } from './assistant-state.service.ts'
import type { CollabPresenceController } from './collab-presence-controller.ts'
import type { EngineController } from './engine-controller.ts'
import { buildVariant } from './gvariant.ts'
import { gameName } from './project-loader.ts'
import type { ProjectStore } from './project-store.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import { captureWidgetPng } from './screenshot.ts'
import type { SessionCoordinator } from './session-coordinator.ts'
import { type SessionSnapshot, toSessionSnapshot } from './session-snapshot.ts'

/**
 * Read-only snapshot of the editor's live state, surfaced to external
 * tooling via the `org.pixelrpg.maker.Control` D-Bus interface (and the
 * MCP bridge on top of it). Plain JSON-serialisable shape.
 */
export interface DebugStatus {
  view: string | null
  projectName: string | null
  projectPath: string | null
  currentSceneId: string | null
  sceneIds: string[]
  scenes: Array<{ id: string; name: string }>
  enginePresent: boolean
  /** True once Excalibur has actually initialised (needs a realised window). */
  engineReady: boolean
  /** Id of the first-run tip on screen, `null` while none shows. */
  coachMark: string | null
  /** Whether the window is currently mapped (visible). */
  mapped: boolean
  /**
   * Whether `SceneEditorView` still sits where it was built: below
   * `root_stack` in the same overlay and rooted in this window.
   *
   * It is the one widget in the tree that must NEVER be reparented. The
   * gjs `Engine` tears its Excalibur instance down in `vfunc_unroot`, and
   * nothing rebuilds it — so a single unroot kills the map editor's loop
   * for the rest of the process (REDESIGN.md § 10, risk 4). Switching
   * `root_stack` between the project shell and the map leaves the view
   * mapped/unmapped, never unrooted; this flag is how the smoke driver
   * proves that across a round trip instead of trusting the claim.
   */
  sceneEditorRooted: boolean
  activeTool: EditorTool | null
  activeTile: number | null
  /**
   * The armed terrain brush, or `null` when a tile is armed instead —
   * the two are mutually exclusive (TERRAIN.md § 6.2), so a driver that
   * only reads `activeTile` would be told "tile 0" while a Ground chip
   * is lit. Qualified by sprite set, because a terrain id is unique
   * only inside its own sheet.
   */
  activeTerrain: { spriteSetId: string; terrainId: string } | null
  /** How many tiles the brush covers, and whether they were taken from a map. */
  activeStamp: { columns: number; rows: number; piece: boolean } | null
  activeLayer: string | null
  zoom: number | null
  canUndo: boolean
  canRedo: boolean
  isPlaying: boolean
  /** Flags and player tile of the running game; `null` without a map scene. */
  runtime: RuntimeSnapshot | null
  selectedPlacements: string[]
  /** The map editor's inspector sidebar is asked for. */
  inspectorShown: boolean
  /** The map editor's phone sheet is up. */
  sheetOpen: boolean
  /** Whether the AI assistant collaborator is currently present. */
  assistantPresent: boolean
  /**
   * Whether the user has paused the assistant. While `true`, the engine
   * rejects the assistant's cursor + canvas edits AND the Control plane
   * rejects every MUTATING method with a typed `assistant-paused` error;
   * read-only methods (GetStatus, Screenshot, List*) keep working. Only
   * the user can resume — `win.toggle-assistant-paused` is human-only
   * (the control plane rejects it with `human-only-action`). See
   * docs/concepts/ai-collaborator.md § "Pause contract".
   */
  assistantPaused: boolean
  /**
   * How many of the four shell destinations resolved a roster chip.
   *
   * Must always equal 4 (World, Library, Game, Map — REDESIGN.md § 3.3).
   * An empty roster hides the chip, so a solo session cannot show the
   * difference between "nobody else is here" and "this view's template
   * has no chip" — which is how three of four views lost it. The static
   * guard (`check:mode-routes` check 12) proves the declarations exist;
   * this counts what the widget tree actually built.
   */
  rosterChipViews: number
  /** Live session participants (AI assistant + networked peers). */
  participants: CollaboratorEntry[]
  /** peerId of the participant the camera is following, or null. */
  followedPeerId: string | null
}

/** `app.*` and `win.*` actions surfaced together. */
export interface ActionList {
  app: ActionDescriptor[]
  win: ActionDescriptor[]
}

export type ActionScope = 'app' | 'win'

export interface WindowControlHost {
  readonly window: Adw.ApplicationWindow
  readonly engines: Pick<EngineController, 'applyZoom' | 'engine' | 'getCameraZoom'>
  readonly scenes: Pick<SceneNavigator, 'currentSceneId' | 'scenes'>
  readonly store: Pick<ProjectStore, 'project' | 'resource'>
  readonly presence: CollabPresenceController
  readonly assistant: Pick<AssistantStateService, 'paused' | 'present'>
  readonly session: Pick<SessionCoordinator, 'getState' | 'isReady' | 'join' | 'startHosting'>
  parts(): { readonly pages: Gtk.Stack; readonly mapView: SceneEditorView }
  /** The page that is open. */
  page(): string | null
  rosterViews(): readonly Pick<ResponsiveEditorView, 'hasRosterChip'>[]
  /** The `win.*` actions, `null` before they are there. */
  winActions(): Gio.ActionGroup | null
  saveEdits(): void
  /** One step back or forth with what belongs to it. `origin` is who takes it, if not the person at this screen. */
  step(which: 'undo' | 'redo', go: () => boolean, origin?: string): boolean
  load(path: string): void
}

/**
 * The window as external tooling reads and drives it. `ControlDbusService` calls it and does the guarding:
 * what a paused assistant may not do, and who is shown as the one who acts. {@link activateAction} is also how the
 * window presses its own actions.
 */
export class WindowControl {
  constructor(private readonly _host: WindowControlHost) {}

  /**
   * Set the engine camera to an absolute zoom value and mirror into the
   * OSD. Returns `false` when there is no live engine (nothing changed) —
   * the Control plane reports that as a typed error instead of success.
   */
  private _applyZoom(zoom: number): boolean {
    if (!this._host.engines.applyZoom(zoom)) return false
    this._host.parts().mapView.setZoom(this._host.engines.getCameraZoom() ?? zoom)
    return true
  }

  /**
   * Read-only snapshot of the editor's live state for external tooling
   * (the `org.pixelrpg.maker.Control` D-Bus interface → MCP bridge).
   */
  getDebugStatus(): DebugStatus {
    const engine = this._host.engines.engine
    const ex = engine?.excalibur ?? null
    const stamp = ex?.getActiveStamp() ?? null
    const scenes = this._host.scenes.scenes
    const { pages, mapView } = this._host.parts()
    return {
      view: this._host.page(),
      projectName: this._host.store.project ? gameName(this._host.store.project) : null,
      projectPath: this._host.store.project?.projectPath ?? null,
      currentSceneId: this._host.scenes.currentSceneId,
      sceneIds: scenes.map((s) => s.id),
      scenes: scenes.map((s) => ({ id: s.id, name: s.name })),
      enginePresent: engine != null,
      // engineReady = Excalibur actually initialised (vs. just the widget
      // existing). It's null until the window is realised + the GLArea's
      // `onReady` fires — so a tool can tell whether to `present_window`
      // before hosting/painting.
      engineReady: ex != null,
      coachMark: mapView.tips.visibleId,
      mapped: this._host.window.get_mapped(),
      sceneEditorRooted: mapView.get_next_sibling() === pages && (mapView.get_root() as unknown) === this._host.window,
      activeTool: ex?.getActiveTool() ?? null,
      activeTile: ex?.getActiveTile() ?? null,
      activeTerrain: ex?.getActiveTerrain() ?? null,
      activeStamp: stamp ? { columns: stamp.columns, rows: stamp.rows, piece: isPieceStamp(stamp) } : null,
      activeLayer: ex?.getActiveLayer() ?? null,
      zoom: engine?.getCameraZoom() ?? null,
      canUndo: engine?.canUndo() ?? false,
      canRedo: engine?.canRedo() ?? false,
      isPlaying: ex?.isPlayedHere() ?? false,
      runtime: ex?.getRuntimeSnapshot() ?? null,
      selectedPlacements: engine?.getSelectedPlacements() ?? [],
      inspectorShown: mapView.showInspector,
      sheetOpen: mapView.sheetOpen,
      // Window-level presence OR an engine-side active assistant — the
      // participants bar and this status flag must tell the same story
      // (presence can exist without a live engine, e.g. in the atlas).
      assistantPresent: this._host.assistant.present || (ex?.isAssistantActive() ?? false),
      // The AssistantStateService is the single source — the engine's
      // copy is a push-down cache that resets on recreation.
      assistantPaused: this._host.assistant.paused,
      rosterChipViews: this._host.rosterViews().filter((view) => view.hasRosterChip()).length,
      participants: this.getParticipants(),
      followedPeerId: this.followedPeerId,
    }
  }

  /** Set the camera zoom to an absolute value (1 = 100%). Returns `false` without a live engine. */
  setZoom(zoom: number): boolean {
    return this._applyZoom(zoom)
  }

  /**
   * Resize the top-level window to an absolute pixel size — lets external
   * tooling (Control D-Bus → MCP) exercise the adaptive phone / tablet /
   * desktop breakpoints the responsive layouts react to. GTK4 has no
   * synchronous `resize()`, so we unmaximize / unfullscreen (otherwise the
   * request is ignored) and set the default size, which is GTK4's resize
   * path for an already-mapped window. Returns the [width, height] actually
   * requested (clamped to ≥1); the real allocation settles a frame later,
   * so a caller wanting the settled size should re-`GetStatus` after.
   */
  resizeWindow(width: number, height: number): [number, number] {
    const w = Math.max(1, Math.round(width))
    const h = Math.max(1, Math.round(height))
    const { window } = this._host
    if (window.is_maximized()) window.unmaximize()
    if (window.is_fullscreen()) window.unfullscreen()
    window.set_default_size(w, h)
    return [w, h]
  }

  /**
   * Paint/erase a tile programmatically (Control → MCP). `layerId` null =
   * active layer; `spriteId` undefined = active tile, `0`/`null` = erase.
   * Goes through the engine's command path, so it undoes + syncs to collab
   * peers. `origin` is the initiating actor id the Control service passes
   * (`ASSISTANT_PEER_ID`) so the op attributes the edit to the AI on
   * remote peers. Returns `false` if it couldn't be applied.
   */
  paintTile(layerId: string | null, tileX: number, tileY: number, spriteId?: number | null, origin?: string): boolean {
    return this._host.engines.engine?.excalibur?.paintTileAt(layerId, tileX, tileY, spriteId, origin) ?? false
  }

  /**
   * Bucket-fill from a tile programmatically (Control → MCP). Same
   * semantics + attribution as {@link paintTile}, but flood-fills the
   * contiguous region matching the origin tile. Returns `false` if it
   * couldn't be applied.
   */
  fillTile(layerId: string | null, tileX: number, tileY: number, spriteId?: number | null, origin?: string): boolean {
    return this._host.engines.engine?.excalibur?.fillTileAt(layerId, tileX, tileY, spriteId, origin) ?? false
  }

  /**
   * Paint a terrain brush programmatically (Control → MCP). Same
   * semantics + attribution as {@link paintTile}, but the brush is
   * addressed as `(spriteSetId, terrainId)` and the edit also reshapes
   * the neighbouring cells, as one command. Returns `false` if it
   * couldn't be applied.
   */
  paintTerrain(
    layerId: string | null,
    tileX: number,
    tileY: number,
    spriteSetId: string,
    terrainId: string,
    origin?: string,
  ): boolean {
    return (
      this._host.engines.engine?.excalibur?.paintTerrainAt(layerId, tileX, tileY, spriteSetId, terrainId, origin) ??
      false
    )
  }

  /**
   * Place a library object on the active map programmatically (Control →
   * MCP). `layerId` null = active layer. Goes through the engine command
   * path (undo + collab). `origin` — initiating actor id for peer-side
   * attribution (see {@link paintTile}). Returns the new placement's id,
   * or `null` if it couldn't be applied.
   */
  placeObject(defId: string, layerId: string | null, tileX: number, tileY: number, origin?: string): string | null {
    return this._host.engines.engine?.excalibur?.placeObjectAt(defId, layerId, tileX, tileY, origin) ?? null
  }

  /**
   * Undo / redo programmatically (Control → MCP) with attribution: the
   * `win.undo` / `win.redo` GActions have no parameter channel for an
   * initiator, so the Control service calls this instead and passes
   * `ASSISTANT_PEER_ID` as `origin` — the resulting revert/apply op
   * attributes to the AI on remote peers (see {@link paintTile}). The
   * human's keyboard/menu path keeps using the GActions (origin-less).
   * Returns `false` if there's no engine or nothing to undo/redo.
   */
  undoRedo(which: 'undo' | 'redo', origin?: string): boolean {
    const engine = this._host.engines.engine?.excalibur
    if (!engine) return false
    const done = this._host.step(which, () => (which === 'undo' ? engine.undo(origin) : engine.redo(origin)), origin)
    if (done) this._host.parts().mapView.refreshSelectedPlacement()
    return done
  }

  /** Whether the user has paused the assistant (read by the Control plane's pause guard). */
  isAssistantPaused(): boolean {
    return this._host.presence.isAssistantPaused()
  }

  /** Show/move the AI-assistant collaborator cursor at tile (x, y). Returns false without an engine. */
  setAssistantCursor(tileX: number, tileY: number): boolean {
    return this._host.presence.setAssistantCursor(tileX, tileY)
  }

  /**
   * Mark the AI assistant present without moving its cursor. The Control
   * D-Bus surface calls this on every mutating method, so ANY external
   * driver (MCP bridge, scripts) shows up in the participants bar the
   * moment it starts acting.
   */
  ensureAssistantPresence(): void {
    this._host.presence.ensureAssistantPresence()
  }

  /** Set the AI-assistant cursor's display name + colour. */
  setAssistantInfo(displayName: string, color: string): void {
    this._host.presence.setAssistantInfo(displayName, color)
  }

  /** Remove the AI-assistant cursor/presence. */
  hideAssistant(): void {
    this._host.presence.hideAssistant()
  }

  /** The live participant roster (collaborators bar + `getDebugStatus`). */
  getParticipants(): CollaboratorEntry[] {
    return this._host.presence.getParticipants()
  }

  /**
   * Follow `peerId` with the camera (pass `null` to stop). Public so the
   * Control interface can drive it too.
   */
  followParticipant(peerId: string | null): void {
    this._host.presence.followParticipant(peerId)
  }

  /** The currently-followed participant peerId, or null. */
  get followedPeerId(): string | null {
    return this._host.presence.followedPeerId
  }

  /**
   * Capture the editor to PNG bytes for external tooling. `scope:
   * 'window'` renders the whole top-level (chrome + sidebars + canvas)
   * via the GSK renderer; `scope: 'canvas'` renders just the engine
   * widget. Returns `null` when nothing renderable is available (e.g.
   * the scene editor isn't open for `'canvas'`, or the window isn't
   * realised yet).
   */
  async captureScreenshot(scope: 'window' | 'canvas'): Promise<Uint8Array | null> {
    if (scope === 'canvas') {
      const engine = this._host.engines.engine
      // Framebuffer first: read during the next frame (postdraw), so
      // it returns real content even when the window is occluded —
      // the WidgetPaintable snapshot comes back empty then. Widget
      // snapshot stays as the fallback for engines without a GL
      // context yet (or with a paused frame clock: minimised).
      const fromGl = (await engine?.captureCanvasPng()) ?? null
      if (fromGl) return fromGl
      if (engine) return captureWidgetPng(engine)
    }
    return captureWidgetPng(this._host.window)
  }

  /**
   * Agent-oriented projection of a loaded map (walkability grid,
   * placements, spawn points, teleport targets) — see the engine's
   * `buildAgentMapData`. Works with no open scene and no engine:
   * resolved purely from the loaded project data. Returns `null`
   * when no project is open or the map id is unknown.
   */
  agentMapData(mapId: string): AgentMapData | null {
    const resource = this._host.store.resource
    const mapResource = resource?.maps.get(mapId)
    if (!resource || !mapResource?.mapData) return null
    // What was painted a moment ago belongs in the answer.
    this._host.saveEdits()
    const sets = new Map<string, SpriteSetData>()
    for (const [id, setResource] of resource.spriteSets) {
      if (setResource.data) sets.set(id, setResource.data)
    }
    return buildAgentMapData(mapResource.mapData, sets, resource.data?.entityLibrary ?? [])
  }

  /**
   * Load a project from a `game-project.json` path — the headless
   * equivalent of the welcome view's file picker, for external tooling
   * (Control D-Bus → MCP). Validates the path exists (throws → D-Bus
   * error otherwise), then kicks off the async load; callers poll
   * {@link getDebugStatus} for completion.
   */
  openProject(path: string): void {
    if (!Gio.File.new_for_path(path).query_exists(null)) {
      throw new Error(`Project file not found: ${path}`)
    }
    this._host.load(path)
  }

  /**
   * Start hosting a collaboration session — the headless equivalent of
   * the Share dialog's "Share" button (Control D-Bus → MCP). Requires a
   * loaded project; resolves with the room id joiners use.
   */
  async startSession(): Promise<string> {
    if (!this._host.session.isReady) throw new Error('Session service not ready (window not mapped yet)')
    const project = this._host.store.project
    if (!project) throw new Error('Open a project before hosting a session')
    return this._host.session.startHosting()
  }

  /**
   * Join a collaboration session by room id (the headless equivalent of
   * the Welcome view's "Join by code"). The window must be browsing
   * (i.e. on the welcome view) for the LAN path to find the host. The
   * copy of the host's game opens by itself.
   */
  async joinSession(roomId: string): Promise<void> {
    await this._host.session.join(roomId)
  }

  /** JSON-safe snapshot of the current collaboration session state. */
  getSessionState(): SessionSnapshot {
    return toSessionSnapshot(this._host.session.getState())
  }

  /**
   * Enumerate the `app.*` and `win.*` actions for external tooling
   * (Control D-Bus → MCP bridge).
   */
  listActions(): ActionList {
    return { app: describeActions(this._actionGroup('app')), win: describeActions(this._actionGroup('win')) }
  }

  /**
   * Activate an action by scope + name, optionally with a parameter.
   * The parameter `GLib.Variant` is built from the action's declared
   * parameter type, so a plain JS value is enough.
   */
  activateAction(scope: ActionScope, name: string, value?: unknown): void {
    const group = requireActionGroup(this._actionGroup(scope), scope, name)
    const paramType = group.get_action_parameter_type(name)
    const param = value === undefined || value === null ? null : buildVariant(paramType, value)
    group.activate_action(name, param)
  }

  /**
   * Set a stateful action's state by scope + name. Used for idempotent
   * toggles (e.g. `win.toggle-grid`, `win.play`, `win.set-tool`) where
   * activation alone would only flip the current value.
   */
  changeActionState(scope: ActionScope, name: string, value: unknown): void {
    const group = requireActionGroup(this._actionGroup(scope), scope, name)
    group.change_action_state(name, buildVariant(group.get_action_state_type(name), value))
  }

  private _actionGroup(scope: ActionScope): Gio.ActionGroup | null {
    if (scope === 'app') return this._host.window.get_application()
    return this._host.winActions()
  }
}
