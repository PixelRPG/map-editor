import { Color, type EventEmitter, type Engine as ExcaliburEngine } from 'excalibur'
import { type EditorViewFlags, EditorViewModeComponent } from '../components/index.ts'
import {
  DEFAULT_EDITOR_VIEW_FLAGS,
  editorViewFlagsEqual,
  mergeEditorViewFlags,
  readEditorViewFlags,
} from '../services/editor-view-flags.ts'
import { applyEditorViewMode, applyThingsView } from '../services/editor-view.ts'
import { refreshWallOverlayFor } from '../services/wall-overlay.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { type ActiveSceneAccessor, rebindOnMapLoaded } from './scene-binding.ts'

/**
 * The editor's render-only view flags — grid lines, inactive-layer
 * dimming, global object visibility, wall hatching — and the two
 * surfaces they drive: the scene's render passes and Excalibur's
 * engine-scoped debug config.
 *
 * The flags are independent of one another and never persisted to map
 * data. Splitting them off the engine keeps the "write the component,
 * reconfigure debug, re-run the render passes" sequence in one place;
 * the individual public setters differ only in which field they carry.
 */
export class ViewModeController {
  constructor(
    private readonly excalibur: ExcaliburEngine,
    private readonly activeScene: ActiveSceneAccessor,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    // The wall hatching is derived from the map, so every path that
    // changes a tile changes the picture: a local paint, an undo, a
    // peer's op, a layer appearing or disappearing. Subscribed once for
    // the engine's lifetime — the accessor resolves the current scene
    // at call time, and the refresh is a stamp comparison when nothing
    // relevant moved. (A tileset collision edit arrives by a different
    // route; `Engine.refreshTileSolidsForSprite*` pokes it there.)
    const onMapChanged = () => {
      const scene = this.activeScene()
      if (scene) refreshWallOverlayFor(scene)
    }
    this.events.on(EngineEvent.COMMAND_EXECUTED, onMapChanged)
    this.events.on(EngineEvent.COMMAND_REVERTED, onMapChanged)
    this.events.on(EngineEvent.REMOTE_COMMAND_APPLIED, onMapChanged)
    this.events.on(EngineEvent.LAYER_FLAG_CHANGED, onMapChanged)
    this.events.on(EngineEvent.LAYER_LIST_CHANGED, onMapChanged)
  }

  /** Current flags on the active scene, or the defaults without one. */
  getFlags(): EditorViewFlags {
    const scene = this.activeScene()
    if (!scene) return { ...DEFAULT_EDITOR_VIEW_FLAGS }
    return readEditorViewFlags(SessionState.get(scene, EditorViewModeComponent))
  }

  /**
   * Merge `partial` over the current flags and re-apply what they change. A
   * scene is built the way it looks without any flag, so the first write of
   * the defaults, which comes with every map, changes nothing: building every
   * tile anew for it took a sixth of the time a map needs to open.
   */
  update(partial: Partial<EditorViewFlags>): void {
    const scene = this.activeScene()
    if (!scene) return
    const current = SessionState.get(scene, EditorViewModeComponent)
    const next = mergeEditorViewFlags(current, partial)
    if (editorViewFlagsEqual(current, next)) return
    SessionState.set(
      scene,
      new EditorViewModeComponent(
        next.showGrid,
        next.dimInactiveLayers,
        next.objectsVisible,
        next.showWalls,
        next.showBeginning,
      ),
    )
    this.configureGridDebug(next.showGrid)
    const before = readEditorViewFlags(current)
    if (next.dimInactiveLayers !== before.dimInactiveLayers) {
      applyEditorViewMode(scene)
      return
    }
    if (next.objectsVisible !== before.objectsVisible) applyThingsView(scene)
    if (next.showWalls !== before.showWalls) refreshWallOverlayFor(scene)
  }

  /**
   * Subscribe to flag changes. Fires once synchronously with the
   * current snapshot (the defaults when no scene is active), then on
   * every mutation. Rebinds across map switches.
   */
  onChanged(cb: (flags: EditorViewFlags) => void): () => void {
    return rebindOnMapLoaded(this.events, () => {
      const scene = this.activeScene()
      if (!scene) {
        cb({ ...DEFAULT_EDITOR_VIEW_FLAGS })
        return null
      }
      return SessionState.subscribe(scene, EditorViewModeComponent, (component) => cb(readEditorViewFlags(component)))
    })
  }

  /**
   * Tweak Excalibur's debug-render config + flip the global debug flag
   * depending on whether the editor wants the grid drawn.
   *
   * Every debug visualisation that isn't the tilemap grid is disabled,
   * so the editor surface stays clean — no collider boxes, no camera
   * viewport rectangles. Written as one block rather than scattered
   * field touches so toggling is a predictable reset instead of a
   * sticky accumulation of flags from earlier toggles.
   */
  private configureGridDebug(showGrid: boolean): void {
    if (!showGrid) {
      this.excalibur.showDebug(false)
      return
    }
    const debug = this.excalibur.debug
    debug.tilemap.showAll = false
    debug.tilemap.showGrid = true
    debug.tilemap.gridColor = Color.fromHex('#ffffff66')
    debug.tilemap.gridWidth = 1
    debug.tilemap.showSolidBounds = false
    debug.tilemap.showColliderGeometry = false
    // Other categories: hard off — we only want the tilemap grid.
    debug.entity.showAll = false
    debug.collider.showAll = false
    debug.body.showAll = false
    debug.camera.showAll = false
    this.excalibur.showDebug(true)
  }
}
