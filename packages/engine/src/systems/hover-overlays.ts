import type { Actor, EventEmitter, Scene } from 'excalibur'
import {
  ActiveLayerComponent,
  ActiveObjectComponent,
  ActiveTerrainComponent,
  ActiveTileComponent,
  ActiveToolComponent,
  ActiveZoneComponent,
} from '../components/index.ts'
import { createEdgeHandlesActor } from '../services/edge-handles.ts'
import { createEraserPreviewActor, refreshEraserPreview } from '../services/eraser-preview.ts'
import { createFillPreviewActor, refreshFillPreview } from '../services/fill-preview.ts'
import { createObjectPreviewActor, drawThingGhost, refreshObjectPreview } from '../services/object-preview.ts'
import { createPencilPreviewActor, type PencilPreviewHover, refreshPencilPreview } from '../services/pencil-preview.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { PieceArea } from '../services/map-piece.ts'
import { createHouseMarksActor, type HouseMarks, refreshHouseMarks } from '../services/house-marks.ts'
import { createPieceFrameActor, type FrameLook, refreshPieceFrame } from '../services/piece-frame.ts'
import { createSelectHoverBorderActor, refreshSelectHoverBorder } from '../services/select-hover-border.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * The "what would happen if I clicked here" overlays: the pencil
 * ghost, the object-brush ghost, the select-tool hover border, the
 * fill region and the eraser cell. The eyedropper has none — it
 * reads a tile and changes nothing, so there is nothing to preview.
 *
 * Each has its own visual logic in `services/`; what they share is
 * lifecycle — one actor per scene, one hover position feeding all of
 * them, and a refresh on every change that could alter what a click
 * does: session state (tool, armed tile / brush, target layer) and,
 * because the fill region and the eraser cell are derived from the
 * map itself, every map mutation too. Not just pointer motion, or the
 * user would have to wiggle the mouse to see the effect of picking a
 * new tool, or watch a stale fill region survive the very click that
 * repainted it.
 *
 * Owned by `TileEditorSystem`, which handles the clicks themselves.
 */
export class HoverOverlays {
  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private pencilActor: Actor | null = null
  private objectActor: Actor | null = null
  private selectBorderActor: Actor | null = null
  private fillActor: Actor | null = null
  private eraserActor: Actor | null = null
  private frameActor: Actor | null = null
  private houseActor: Actor | null = null
  /** All of them, and the handles at the edges of the map. */
  private actors: Actor[] = []
  private hover: PencilPreviewHover | null = null
  private thing: EntityDefinition | null = null

  /**
   * Add the overlay actors to `scene` and subscribe to the session
   * state each one reacts to, plus the engine-bus events that change
   * the map. {@link detach} takes all of it back, which
   * `TileEditorSystem.dispose()` calls when the scene is retired or goes
   * out of sight while it is played.
   */
  attach(scene: Scene, events: EventEmitter<EngineEventMap>): void {
    this.scene = scene

    this.pencilActor = createPencilPreviewActor()
    this.objectActor = createObjectPreviewActor()
    this.selectBorderActor = createSelectHoverBorderActor()
    this.fillActor = createFillPreviewActor()
    this.eraserActor = createEraserPreviewActor()
    this.frameActor = createPieceFrameActor()
    this.houseActor = createHouseMarksActor()
    this.actors = [
      this.pencilActor,
      this.objectActor,
      this.selectBorderActor,
      this.fillActor,
      this.eraserActor,
      this.frameActor,
      this.houseActor,
      createEdgeHandlesActor(scene as MapScene),
    ]
    for (const actor of this.actors) scene.add(actor)

    // The pencil ghost and the fill region follow tool, armed brush —
    // tile or terrain — and target layer; the object ghost follows
    // tool, armed brush and target layer; the eraser cell follows tool
    // and target layer; the select border only needs the tool, so
    // switching to / from `'select'` doesn't strand the previous tool's
    // overlay until the next pointer move.
    this.subscriptions.add(
      SessionState.subscribe(scene, ActiveToolComponent, () => this.refresh()),
      SessionState.subscribe(scene, ActiveLayerComponent, () => {
        this.refreshPencil()
        this.refreshObject()
        this.refreshFill()
        this.refreshEraser()
      }),
      // Both arming paths refresh the same two overlays: arming either
      // kind unsets the other (`EditorSession`), so a swap fires twice and
      // the second one draws what is now armed.
      SessionState.subscribe(scene, ActiveTileComponent, () => {
        this.refreshPencil()
        this.refreshFill()
      }),
      SessionState.subscribe(scene, ActiveTerrainComponent, () => {
        this.refreshPencil()
        this.refreshFill()
      }),
      SessionState.subscribe(scene, ActiveObjectComponent, () => this.refreshObject()),
      SessionState.subscribe(scene, ActiveZoneComponent, () => this.refresh()),
    )

    // Map mutations from every path — a local click, undo / redo, a
    // remote peer's op, a layer lock or removal — can change the fill
    // region and the eraser cell without the pointer moving. The fill
    // preview validates its cache by the shadow's revision, so these
    // only need to trigger a refresh, not carry what changed.
    const onMapChanged = () => this.refresh()
    this.subscriptions.add(
      events.on(EngineEvent.COMMAND_EXECUTED, onMapChanged),
      events.on(EngineEvent.COMMAND_REVERTED, onMapChanged),
      events.on(EngineEvent.REMOTE_COMMAND_APPLIED, onMapChanged),
      events.on(EngineEvent.LAYER_FLAG_CHANGED, onMapChanged),
      events.on(EngineEvent.LAYER_LIST_CHANGED, onMapChanged),
    )
  }

  /** Hear nothing any more, and take the actors off the scene: it may go on without anybody seeing it. */
  detach(): void {
    this.subscriptions.closeAll()
    for (const actor of this.actors) actor.kill()
    this.actors = []
    this.scene = null
  }

  /** Move the overlays to `hover`, or clear them with `null`. */
  setHover(hover: PencilPreviewHover | null): void {
    this.hover = hover
    this.refresh()
  }

  /** The thing the pointer moves: it is the ghost, whatever tool is taken; `null` for none. */
  setThing(thing: EntityDefinition | null): void {
    this.thing = thing
    this.refresh()
  }

  /** Draw the frame of a piece being taken, of a building, or of the map while its edge is dragged, or none with `null`. */
  setFrame(area: PieceArea | null, look: FrameLook = {}): void {
    if (this.frameActor && this.scene) refreshPieceFrame(this.frameActor, this.scene as MapScene, area, look)
  }

  /** Draw what a house that is held does to the map, or nothing with `null`. */
  setHouse(marks: HouseMarks | null): void {
    if (this.houseActor && this.scene) refreshHouseMarks(this.houseActor, this.scene as MapScene, marks)
  }

  private refresh(): void {
    if (!this.isLive()) return
    this.refreshPencil()
    this.refreshObject()
    this.refreshSelectBorder()
    this.refreshFill()
    this.refreshEraser()
  }

  /** Where the ghosts of the tools go: nowhere while they work on zones, or a thing is being moved. */
  private get ghostHover(): PencilPreviewHover | null {
    if (this.thing) return null
    return this.scene && SessionState.get(this.scene, ActiveZoneComponent) ? null : this.hover
  }

  private refreshPencil(): void {
    if (!this.pencilActor || !this.scene) return
    refreshPencilPreview(this.pencilActor, this.scene, this.ghostHover)
  }

  private refreshObject(): void {
    if (!this.objectActor || !this.scene) return
    if (this.thing) drawThingGhost(this.objectActor, this.scene, this.hover, this.thing)
    else refreshObjectPreview(this.objectActor, this.scene, this.ghostHover)
  }

  private refreshSelectBorder(): void {
    if (!this.selectBorderActor || !this.scene) return
    // What is being pulled has a frame of its own.
    refreshSelectHoverBorder(this.selectBorderActor, this.scene, this.hover?.piece ? null : this.hover)
  }

  private refreshFill(): void {
    if (!this.fillActor || !this.scene || !this.isLive()) return
    refreshFillPreview(this.fillActor, this.scene, this.ghostHover)
  }

  private refreshEraser(): void {
    if (!this.eraserActor || !this.scene || !this.isLive()) return
    refreshEraserPreview(this.eraserActor, this.scene, this.ghostHover)
  }

  /**
   * Whether this scene is the one on screen. Refreshing a fill preview
   * on a hidden map would flood-fill its shadow on every hover and
   * every command. A scene with no engine (headless tests) counts as
   * live.
   *
   * {@link detach} ends the subscriptions of a switched-away scene, but
   * `swapInScene` retires the outgoing scene only after `goToScene` resolves, and `currentScene`
   * flips inside that await — so there is a window where this scene is
   * subscribed and no longer the one being drawn.
   */
  private isLive(): boolean {
    const scene = this.scene
    if (!scene) return false
    return scene.engine ? scene.engine.currentScene === scene : true
  }
}
