import {
  type Engine,
  type EventEmitter,
  PointerType,
  type Scene,
  System,
  SystemType,
  type Tile,
  type TileMap,
  type Vector,
  vec,
  type World,
} from 'excalibur'
import { type Command, PlaceObjectCommand, type PaintTilePayload } from '../commands/index.ts'
import {
  ActiveLayerComponent,
  ActiveObjectComponent,
  ActiveTerrainComponent,
  ActiveTileComponent,
  ActiveToolComponent,
  ActiveZoneComponent,
  DragIntentComponent,
  EditorModeComponent,
  type EditorTool,
  MapEditorComponent,
  PendingArrivalPickComponent,
  PendingPlacementMoveComponent,
  PendingStopsComponent,
  PendingWayComponent,
  SelectedPlacementsComponent,
} from '../components/index.ts'
import type { TerrainAddress } from '../resource/terrain.ts'
import { isPattern, isPieceStamp, type PieceStamp, type TileStamp } from '../resource/tile-stamp.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { executeCommandOnScene } from '../services/command-dispatch.ts'
import { type BrushTool, type DragIntent, isBrushTool, resolveDragIntent } from '../services/drag-router.ts'
import { type OpenStroke, setOpenStroke } from '../services/open-stroke.ts'
import { BRUSH_SAMPLE_STEP, strokeSamples } from '../services/stroke-samples.ts'
import { StrokeSession } from '../services/stroke-session.ts'
import { HoverOverlays } from './hover-overlays.ts'
import { KeyCursor } from './key-cursor.ts'
import { PieceFraming } from './piece-framing.ts'
import { EdgeDrag } from './edge-drag.ts'
import { ThingDrag } from './thing-drag.ts'
import { ZoneEditing } from './zone-editing.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { areObjectsVisible } from '../services/editor-view.ts'
import { isLayerVisible } from '../services/layer-visibility.ts'
import { fillWithPattern, layPiece, takePiece, type TilePoint } from '../services/map-piece.ts'
import { pickTopmostPlacementAt } from '../services/placement-picking.ts'
import { handleAt } from '../services/edge-handles.ts'
import { worldUnder } from '../services/play-camera.ts'
import { makePlacementId } from '../services/placement-id.ts'
import { asPlaced } from '../services/start-flag.ts'
import { findTileIdForSpriteInfo } from '../services/sprite-info.resolver.ts'
import { worldToTile } from '../services/tile-geometry.ts'
import { isTileOutsideMap, resolveMapBounds } from '../services/tile-edit-target.ts'
import { buildTerrainFillCommand, buildTileFillCommand } from '../services/tile-fill.service.ts'
import { buildEraseCommand, buildTerrainPaintCommand, terrainCatalogForMap } from '../services/terrain-paint.service.ts'
import { PieceRow } from '../services/piece-row.ts'
import { buildTallEraseCommand, pieceInHand } from '../services/tall-piece.ts'
import { buildTileStampCommand } from '../services/tile-stamp.service.ts'
import { snapshotPreviousSprites } from '../services/tile-paint.service.ts'
import type { LayerPlane, ObjectPlacement } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import { type DragSource, EngineEvent, type EngineEventMap, type PlacementGrip } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { nearestInBounds } from '../services/map-bounds.ts'

/** Everything a mutating tool handler needs about one resolved tap. */
interface ToolContext {
  readonly scene: MapScene
  readonly hit: TileHit
  readonly layerId: string
  readonly previousSprites: PaintTilePayload['previousSprites']
  /**
   * The armed brush's top-left tile sprite id, or `null` when nothing
   * is armed — what the single-tile tools (fill) consume.
   */
  readonly tileId: number | null
  /**
   * The armed brush as a block; a single tile is its 1×1 case. `null`
   * when nothing is armed. The pencil lays this.
   */
  readonly stamp: TileStamp | null
  /**
   * The armed TERRAIN brush, or `null` when a plain tile is armed
   * instead. Mutually exclusive with {@link tileId} / {@link stamp} —
   * `EditorSession` guarantees it — so the handlers below can read this
   * first and fall through to the tile path when it is `null`.
   */
  readonly terrain: TerrainAddress | null
}

interface TileHit {
  tileMap: TileMap
  tile: Tile
  coords: { x: number; y: number }
  editor: MapEditorComponent
}

/**
 * The drag-local half of a stroke in progress (TERRAIN.md §6.3) — what
 * the gesture needs to keep between two pointer moves, next to the
 * {@link StrokeSession} that holds the paint itself.
 *
 * Lives on the system instance rather than on a component, unlike
 * every piece of state the widgets observe: this one is born and dies
 * inside a single gesture, nothing outside the system reads it, and
 * `session` holds a live `Scene` reference that has no business being
 * serialised. What the OTHER system needs — pan or stroke — goes
 * through {@link DragIntentComponent} instead.
 */
interface StrokeDrag {
  /** What it paints with, see `brushKey`. Anything else ends it. */
  readonly brush: string
  /** The layer it paints, or `null` when it draws a zone: {@link ZoneEditing} has that stroke. */
  readonly layerId: string | null
  /** Sample spacing in SCREEN px, fixed at drag start — see `strokeSampleStep`. */
  readonly step: number
  /** Where the previous sample ended, so the next move walks from there. */
  last: { x: number; y: number }
  /**
   * `null` until the first sample lands on a tile. A drag that starts
   * off-map has nothing to snapshot yet, and a session built eagerly
   * would need an editor component it cannot have.
   */
  session: StrokeSession | null
  /** The first thing the eraser met. */
  thingId: string | null
  /** The trees the stroke plants, with a tall picture in the hand. */
  readonly row: PieceRow | null
}

/**
 * Tools whose long press is an eyedropper pick (REDESIGN §5.5: "pick
 * that tile, then stay on Paint"). Long-press dispatch is tool-first,
 * like {@link TileEditorSystem.applyClick}: with a paint tool armed the
 * pick has to work on every tile, including one an object happens to
 * stand on — a placement menu stealing the press would make the
 * eyedropper unpredictable exactly where the map is busiest. The
 * placement context menu is therefore the long press of the tools that
 * deal in objects (`'select'`, `'object'`).
 */
const LONG_PRESS_PICK_TOOLS: readonly EditorTool[] = ['pencil', 'fill', 'eraser', 'eyedropper']

/** The tools that take a tile from the panel, where a chosen thing would be in its place. */
const LAYING_TOOLS: readonly EditorTool[] = ['pencil', 'fill']

/** Tools whose tap on a thing takes the thing. */
const TOOLS_TAKING_THINGS: readonly EditorTool[] = ['pencil', 'object']

/**
 * Tile-level editor interactions: brush/eraser application on click and hover
 * tracking on move. Owns no global state — per-tilemap selection/hover lives
 * in {@link MapEditorComponent} on the TileMap entity.
 *
 * Subscribes to `ex.Input.Pointer` events directly. Coexists peacefully with
 * {@link CameraControlSystem}: hover events fire during pan-drags too, but
 * the panning camera doesn't suppress hover feedback by design — the preview
 * tracks the cursor through pan-drags so the user always sees where a click
 * would land.
 *
 * The hover ghosts + select border live in {@link HoverOverlays}; this
 * system only feeds them the tile under the pointer.
 *
 * `onInitialize` runs before `MapResource` has added the tilemaps for some
 * scenes, which is why the per-plane lookup below is a lazy cache rather
 * than an eager scan.
 */
export class TileEditorSystem extends System {
  public readonly systemType = SystemType.Update

  private engine?: Engine
  private scene?: Scene

  private readonly overlays = new HoverOverlays()
  private readonly zones = new ZoneEditing((command) => this.dispatchCommand(command))
  private readonly frame = new PieceFraming((area, below) => this.overlays.setFrame(area, below))
  private readonly edge = new EdgeDrag((area, below) => this.overlays.setFrame(area, below))
  private readonly drag = new ThingDrag((at) => this.showDraggedThing(at))
  private readonly subscriptions = new SubscriptionScope()
  private readonly cursor = new KeyCursor({
    isLive: () => this.isEditingLive(),
    hover: (at) => this.hoverHit(at && this.hitAt(at)),
    tap: (at) => this.tapAt(at),
    menu: (at) => this.openMenuByKey(at),
    begin: (at) => this.beginByKey(at),
    reach: (at) => this.reachByKey(at),
    finish: () => this.finishByKey(),
  })

  /** What {@link EngineEvent.PLACEMENT_GRIP_CHANGED} said last. */
  private grip: PlacementGrip = 'none'

  /** The stroke this drag is painting, or `null` outside a stroke drag. */
  private stroke: StrokeDrag | null = null

  /** Where the mouse is on the canvas; `null` before it was there, and for a finger, which rests nowhere. */
  private pointerAt: Vector | null = null
  /** Where the pointer moved to last, also after the keys took over. */
  private lastMove: Vector | null = null

  /** What others may do with {@link stroke} — see `open-stroke.ts`. */
  private readonly openedStroke: OpenStroke = {
    finish: (goOn) => this.finishStroke(goOn),
    under: (change) => this.changeUnderStroke(change),
  }

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) {
      super.onInitialize(world, scene)
    }
    this.engine = scene.engine
    this.scene = scene

    this.overlays.attach(scene, this.events)
    this.zones.attach(scene as MapScene, this.events)
    this.cursor.attach(scene as MapScene)

    // Paint fires on the high-level `POINTER_TAP` from
    // `PointerGestureSystem`, NOT on raw `pointer.on('down')` — the
    // raw down would paint on every left-click-drag pan attempt
    // because the user has to press to start the camera drag.
    // `pointer-tap` only fires when press + release happened without
    // crossing the drag threshold, mirroring `Gtk.GestureClick`'s
    // negotiation with `Gtk.GestureDrag`.
    this.subscriptions.add(
      this.events.on(EngineEvent.POINTER_TAP, ({ screenPos }) => {
        // The hold that began a frame has picked its tile already.
        if (this.frame.drop() || !this.isEditingLive()) return
        const hit = this.findTileUnderPointer(vec(screenPos.x, screenPos.y))
        if (hit) this.applyClick(hit)
      }),

      // On the release, as a tap: pressed and moved, the right button moves the view.
      this.events.on(EngineEvent.POINTER_RIGHT_TAP, ({ screenPos }) => {
        if (!this.isEditingLive() || this.isTapSpokenFor()) return
        const hit = this.findTileUnderPointer(vec(screenPos.x, screenPos.y))
        const thing = hit && this.seenThingAt(hit.coords)
        if (thing) this.openThingMenu(thing, hit.coords, screenPos, false)
      }),
    )

    // The drag router (TERRAIN.md §6.3). Every drag start writes what
    // this drag MEANS to the session singleton, including `'pan'` — the
    // camera reads it on each move, and a stale `'stroke'` left by the
    // previous gesture would freeze the camera for good.
    this.subscriptions.add(
      this.events.on(EngineEvent.POINTER_DRAG_START, ({ screenPos, source }) => {
        const intent = this.currentDragIntent(source, screenPos)
        this.setDragIntent(intent)
        if (intent === 'stroke') this.openStroke(screenPos)
      }),

      // Each move walks the segment the pointer just covered, so a
      // fast flick leaves no gaps — `strokeSamples`, the same walk the
      // palette's Wall brush uses.
      this.events.on(EngineEvent.POINTER_DRAG_MOVE, ({ screenPos }) => {
        if (this.frame.isOpen) this.frame.reach(this.nearestTile(screenPos))
        else if (this.drag.placementId) this.drag.reach(this.nearestTile(screenPos))
        else if (this.edge.isOpen) this.reachEdge(screenPos)
        else this.extendStroke(screenPos)
      }),

      // `cancelled` is the second finger (§6.3): it makes the touch a
      // pinch, and `PointerGestureSystem` ends the drag. The preview
      // goes back the way it came and nothing reaches the undo stack or
      // the peers.
      this.events.on(EngineEvent.POINTER_DRAG_END, ({ cancelled, screenPos }) => {
        const carried = !cancelled && this.dragIntent() === 'carry'
        this.setDragIntent('pan')
        if (cancelled) this.abandonStroke()
        else this.commitStroke()
        if (cancelled) this.frame.drop()
        else this.takeFrame()
        if (cancelled) this.drag.drop()
        else this.dropThing()
        if (cancelled) this.edge.drop()
        const change = this.edge.finish()
        if (change) this.events.emit(EngineEvent.MAP_EDGE_DRAGGED, { change })
        if (carried) this.layPieceAt(vec(screenPos.x, screenPos.y))
        // A finger rests nowhere, so the piece does not stay under it.
        if (!this.pointerAt) this.overlays.setHover(null)
      }),

      this.events.on(EngineEvent.MAP_CURSOR_KEY, (key) => {
        if (key.kind === 'show' || key.kind === 'press' || key.kind === 'step') this.pointerAt = null
        this.cursor.onKey(key)
      }),

      this.events.on(EngineEvent.PLACEMENT_PUT_BACK_REQUESTED, () => {
        // The button is still down, and what it does from here on is nothing.
        if (this.drag.drop()) this.setDragIntent('spent')
      }),
    )

    // Whoever sets them: a click in the palette, a key, an undo, a peer.
    const brushChanged = () => {
      if (this.stroke && this.stroke.brush !== this.brushKey()) this.finishStroke(false)
    }
    let tool = this.activeTool()
    const toolChanged = () => {
      brushChanged()
      if (tool === this.activeTool()) return
      tool = this.activeTool()
      // "Move" was meant for the next tap, not for one much later with another tool.
      SessionState.unset(scene, PendingPlacementMoveComponent)
      if (this.drag.drop()) this.setDragIntent('spent')
      this.edge.drop()
      if (LAYING_TOOLS.includes(tool)) this.letGoOfThing()
      this.hoverAgain()
    }
    this.subscriptions.add(
      SessionState.subscribe(scene, ActiveToolComponent, toolChanged),
      SessionState.subscribe(scene, PendingPlacementMoveComponent, () => this.showMovedThing()),
      SessionState.subscribe(scene, ActiveLayerComponent, brushChanged),
      SessionState.subscribe(scene, ActiveTileComponent, brushChanged),
      SessionState.subscribe(scene, ActiveTerrainComponent, brushChanged),
      SessionState.subscribe(scene, ActiveZoneComponent, brushChanged),
      // The ghost of the armed tool goes at once, not with the next move of the mouse.
      SessionState.subscribe(scene, PendingStopsComponent, () => this.hoverAgain()),
      SessionState.subscribe(scene, PendingWayComponent, () => this.hoverAgain()),
    )

    // The hold itself is recognised by the host (see
    // `EngineEvent.POINTER_LONG_PRESS`); from here on it resolves to a
    // tile exactly like a tap.
    this.subscriptions.add(
      this.events.on(EngineEvent.POINTER_LONG_PRESS, ({ screenPos }) => {
        if (!this.isEditingLive() || this.isTapSpokenFor()) return
        const hit = this.findTileUnderPointer(vec(screenPos.x, screenPos.y))
        if (hit && this.applyLongPress(hit, screenPos)) this.frame.begin(hit.coords)
      }),
    )

    // Hover preview still rides on raw `move` — it is independent of
    // any press/drag state (the user hovers over a tile to see what
    // would be placed, with or without a button held).
    const pointer = this.engine.input.pointers.primary
    this.subscriptions.add(
      pointer.on('down', () => this.cursor.hide()),
      pointer.on('move', (event) => {
        // A mouse that lies still says so again when something moves below it.
        if (this.lastMove?.equals(event.screenPos)) return
        this.lastMove = vec(event.screenPos.x, event.screenPos.y)
        this.cursor.hide()
        this.pointerAt = event.pointerType === PointerType.Touch ? null : vec(event.screenPos.x, event.screenPos.y)
        this.hoverAt(this.pointerAt ?? event.screenPos)
      }),
      this.onPointerLeft(() => {
        // The ghost of a dragged thing waits on the map for the mouse to come back.
        if (this.drag.placementId) return
        this.pointerAt = null
        this.overlays.setHover(null)
      }),

      // No pointer has to move for a run to begin or end: a key does both.
      SessionState.subscribe(scene, EditorModeComponent, (editing) => {
        if (!editing) {
          this.cursor.hide()
          this.frame.drop()
          if (this.drag.drop()) this.setDragIntent('spent')
          this.edge.drop()
          this.overlays.setHover(null)
          this.setGrip('none')
        }
        // The camera is still the run's until this frame is over.
        else if (this.pointerAt) scene.once('postupdate', () => this.pointerAt && this.hoverAt(this.pointerAt))
      }),
    )
  }

  /** Excalibur tells of every move of the pointer, but not that it left the map. */
  private onPointerLeft(left: () => void): () => void {
    const canvas = this.engine?.canvas
    canvas?.addEventListener('pointerleave', left)
    return () => canvas?.removeEventListener('pointerleave', left)
  }

  /** Show what a click at `screenPos` would do; nothing while the tools are not live. */
  private hoverAt(screenPos: Vector): void {
    const free = this.hoverHit(this.isEditingLive() ? this.findTileUnderPointer(screenPos) : null)
    if (this.drag.placementId) return
    const movable = this.pointerAt && free && this.activeTool() === 'select' && this.movableThingAt(free.coords)
    this.setGrip(movable || (this.pointerAt && this.isOnEdge(screenPos)) ? 'open' : 'none')
  }

  /** The same place again, whoever is there: the mouse or the keys. */
  private hoverAgain(): void {
    if (this.pointerAt) this.hoverAt(this.pointerAt)
    else this.cursor.refresh()
  }

  /** Show what a tap on `hit` would do; the answer is `hit` where the tools have it to themselves. */
  private hoverHit(hit: TileHit | null): TileHit | null {
    if (hit) this.applyHover(hit)
    // The ghost of a dragged thing stays on the map where the pointer leaves it.
    if (this.drag.placementId) return null
    const free = hit && !this.isTapSpokenFor() && !this.frame.isOpen ? hit : null
    // A click there takes the thing, so nothing else is shown; a stroke goes on below it.
    const onThing =
      free &&
      TOOLS_TAKING_THINGS.includes(this.activeTool()) &&
      !this.stroke &&
      !this.zones.active &&
      !this.pieceInHand('taken')
        ? this.seenThingAt(free.coords)
        : null
    this.overlays.setHover(free && !onThing ? { tileMap: free.tileMap, coords: free.coords } : null)
    return free
  }

  private setGrip(grip: PlacementGrip): void {
    if (grip === this.grip) return
    this.grip = grip
    this.events.emit(EngineEvent.PLACEMENT_GRIP_CHANGED, { grip })
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.frame.drop()
    this.drag.drop()
    this.edge.drop()
    this.setGrip('none')
    this.overlays.detach()
    this.zones.detach()
    this.cursor.detach()
    // `swapInScene` finished the stroke before the map was left. One begun
    // since then dies with the scene: a command now would count as an edit
    // of the next map.
    this.endStroke()
    this.engine = undefined
    this.scene = undefined
  }

  /**
   * Whether the tools are live — `EditorModeComponent` on the session
   * singleton, which is what every mode combination in
   * `docs/concepts/runtime-modes.md` means by "the editor is active".
   *
   * Without this check a Test run still painted: the markers are
   * mutually exclusive (`applyRuntimeMode`), so during a run there is
   * no `EditorMode` at all, yet a tap went straight through to the
   * armed pencil — undoable and broadcast to peers. Harmless while the
   * chrome still showed the armed tool; a trap once the wide run hides
   * the editing pill (REDESIGN § 4.6), because clicking the canvas is
   * exactly what a person does to give the keyboard-driven hero focus.
   *
   * A Live Run — `EditorMode` AND `RuntimeMode` together — passes, which
   * is the edit-while-playing promise this keeps intact for the entry point
   * that will offer it.
   */
  private isEditingLive(): boolean {
    if (!this.scene) return false
    return SessionState.get(this.scene, EditorModeComponent) !== null
  }

  public onUpdate(_elapsed: number): void {
    // All work is event-driven.
  }

  private findTileUnderPointer(screenPos: Vector): TileHit | null {
    if (!this.scene?.engine) return null

    const worldPos = worldUnder(this.scene, screenPos)
    if (!worldPos) return null
    // The active layer's plane determines which of the (typically
    // three) tilemaps in the scene this click should land on. All
    // plane tilemaps share identical dimensions + position, so we can
    // compute tile coords from whichever tilemap we look up — the
    // result resolves congruent tiles on every plane.
    const plane = this.resolveActivePlane()
    const tileMap = this.findTileMapForPlane(plane)
    if (!tileMap) return null

    const coords = this.toTileCoords(tileMap, worldPos)
    return coords && this.hitAt(coords)
  }

  /** The tile at `coords` on the plane of the active layer. */
  private hitAt({ x, y }: { x: number; y: number }): TileHit | null {
    const tileMap = this.findTileMapForPlane(this.resolveActivePlane())
    const editor = tileMap?.get(MapEditorComponent)
    const tile = tileMap?.getTile(x, y)
    return tileMap && editor && tile ? { tileMap, tile, coords: { x, y }, editor } : null
  }

  /**
   * Resolve which plane the active layer maps to. Falls back to
   * `DEFAULT_LAYER_PLANE` when no active layer has been picked yet
   * (typical for a freshly-loaded map before any inspector
   * interaction) or when the active layer id no longer exists in
   * the map data.
   */
  private resolveActivePlane(): LayerPlane {
    if (!this.scene) return DEFAULT_LAYER_PLANE
    const explicitLayerId = SessionState.get(this.scene, ActiveLayerComponent)?.layerId ?? null
    const layerId = this.resolveLayerId(explicitLayerId)
    if (!layerId) return DEFAULT_LAYER_PLANE
    const mapResource = (this.scene as MapScene).mapResource
    const layer = mapResource?.mapData?.layers.find((l) => l.id === layerId)
    return layer?.plane ?? DEFAULT_LAYER_PLANE
  }

  /**
   * The `TileMap` of a plane, for a pointer interaction. Asked anew each time:
   * a change of the map's size replaces them all.
   */
  private findTileMapForPlane(plane: LayerPlane): TileMap | null {
    return (this.scene as MapScene | undefined)?.mapResource?.getTileMapForPlane(plane) ?? null
  }

  /**
   * World point → tile coords, or `null` when the point falls off the
   * map. The tilemap supplies the GEOMETRY (origin + cell size); the
   * BOUNDS come from the persisted `MapData.columns/rows` via the same
   * {@link isTileOutsideMap} the programmatic paths use — the tilemap's
   * own dimensions are derived from those two fields and are only a
   * fallback for a scene with no parsed map data.
   */
  private toTileCoords(tileMap: TileMap, worldPos: Vector): { x: number; y: number } | null {
    const coords = worldToTile(
      worldPos.x - tileMap.pos.x,
      worldPos.y - tileMap.pos.y,
      tileMap.tileWidth,
      tileMap.tileHeight,
    )
    const mapData = (this.scene as MapScene | undefined)?.mapResource?.mapData
    if (isTileOutsideMap(resolveMapBounds(mapData, tileMap), coords.x, coords.y)) return null
    return coords
  }

  private applyHover(hit: TileHit): void {
    this.events.emit(EngineEvent.TILE_HOVERED, {
      coords: hit.coords,
      tileMapId: hit.tileMap.id.toString(),
    })
  }

  /**
   * Route a tap to the active tool. `'select'` returns early: it needs
   * neither an active tile nor an active layer and ignores the lock
   * (selection is read-only), so keeping it out of the way lets the
   * mutating-tool guards below stay tight.
   */
  private applyClick(hit: TileHit): void {
    const scene = this.scene as MapScene | undefined
    if (!scene) return
    // Pick mode goes FIRST, ahead of the tool: §6.2 says "all tools
    // replaced by one tap", and the only way to keep that promise is to
    // decide it before anything reads `ActiveToolComponent`.
    if (this.consumePendingArrivalPick(scene, hit.coords)) return
    if (this.requestRoundStop(scene, hit.coords)) return
    if (this.requestWayTile(scene, hit.coords)) return
    // Whatever tool is taken: a right click offers "Move" with all of them.
    if (this.consumePendingMove(hit.coords)) {
      this.emitTileClicked(hit)
      return
    }
    const tool: EditorTool = SessionState.get(scene, ActiveToolComponent)?.tool ?? 'select'

    if (tool === 'select') {
      this.applySelect(hit)
      this.emitTileClicked(hit)
      return
    }
    // Before the layer and its lock: a zone is on no layer.
    if (this.zones.active) {
      this.zones.tap(tool, hit.coords)
      this.emitTileClicked(hit)
      return
    }

    // Also before them: a piece taken from a map has layers of its own, whichever is chosen.
    if (tool === 'pencil' && this.pieceInHand('taken')) {
      this.layPiece(hit)
      this.emitTileClicked(hit)
      return
    }

    // Who points at a thing with the pencil, or with another thing in the hand,
    // means the thing. A stroke across it paints below it.
    const thing = TOOLS_TAKING_THINGS.includes(tool) ? this.seenThingAt(hit.coords) : null
    if (thing) {
      this.selectPlacement(hit.coords, thing.id)
      this.emitTileClicked(hit)
      return
    }

    const layerId = this.resolveLayerId(SessionState.get(scene, ActiveLayerComponent)?.layerId ?? null)
    if (!layerId) return
    // Lock guard on mutating tools only — the eyedropper is a read-only
    // sample, so it still works on locked layers (matching most tile
    // editors: you can pick from a locked layer to use its tile
    // elsewhere, you just can't paint into it).
    if (tool !== 'eyedropper' && this.isLayerLocked(layerId)) return

    if (LAYING_TOOLS.includes(tool)) this.letGoOfThing()
    if (tool === 'pencil' && this.pieceInHand()) this.layPiece(hit)
    else this.applyMutatingTool(tool, this.toolContext(scene, hit, layerId))
    this.emitTileClicked(hit)
  }

  /**
   * Everything a mutating tool needs about one resolved hit, read off
   * the session singleton at the moment of the edit.
   *
   * Shared by the tap and by every cell of a stroke, so a stroke paints
   * with the brush the tap would have used. Re-read per cell rather
   * than captured once per gesture: the eyedropper's long press can
   * change the armed tile mid-gesture, and the pointer path has never
   * cached arming state.
   */
  private toolContext(scene: MapScene, hit: TileHit, layerId: string): ToolContext {
    return {
      scene,
      hit,
      layerId,
      // Captured once for BOTH the command's revert payload and the
      // eyedropper's read.
      previousSprites: snapshotPreviousSprites(hit.editor, layerId, hit.coords.x, hit.coords.y),
      tileId: SessionState.get(scene, ActiveTileComponent)?.spriteId ?? null,
      stamp: SessionState.get(scene, ActiveTileComponent)?.stamp ?? null,
      terrain: SessionState.get(scene, ActiveTerrainComponent)?.address ?? null,
    }
  }

  /**
   * Route a long press to the active tool — see
   * {@link LONG_PRESS_PICK_TOOLS} for why the tool decides first.
   *
   * A paint tool picks the tile under the finger without switching tool;
   * an object tool selects the placement under the finger and asks the
   * host for a context menu. The answer is whether the finger may go on to
   * draw a frame: with every tool, but not from a thing that shows its menu.
   */
  private applyLongPress(hit: TileHit, screenPos: { x: number; y: number }): boolean {
    const scene = this.scene as MapScene | undefined
    if (!scene) return false
    const tool: EditorTool = SessionState.get(scene, ActiveToolComponent)?.tool ?? 'select'

    if (LONG_PRESS_PICK_TOOLS.includes(tool)) {
      if (this.zones.active) {
        this.zones.pick(hit.coords)
        return false
      }
      const layerId = this.resolveLayerId(SessionState.get(scene, ActiveLayerComponent)?.layerId ?? null)
      if (!layerId) return true
      // No lock guard — a pick only reads, same as the eyedropper's own
      // tap path.
      this.applyEyedropper({
        scene,
        hit,
        layerId,
        previousSprites: snapshotPreviousSprites(hit.editor, layerId, hit.coords.x, hit.coords.y),
        tileId: null,
        stamp: null,
        terrain: null,
      })
      return true
    }

    const placements = scene.mapResource?.mapData?.objectPlacements ?? []
    const picked = pickTopmostPlacementAt(placements, hit.coords.x, hit.coords.y)
    // Deliberately NOT clearing the selection on an empty-space hold:
    // the tap already does that, and a hold that finds nothing should
    // leave the map as the user left it.
    if (!picked) return !this.zones.active
    this.openThingMenu(picked, hit.coords, screenPos, true)
    return false
  }

  /** The menu of the thing under the tile cursor, below its tile. */
  private openMenuByKey(at: TilePoint): void {
    const scene = this.scene as MapScene | undefined
    const map = scene?.mapResource?.mapData
    const thing = this.seenThingAt(at)
    if (!thing || !map || !this.engine) return
    const foot = vec((at.x + 0.5) * map.tileWidth, (at.y + 1) * map.tileHeight)
    this.openThingMenu(thing, at, this.engine.screen.worldToScreenCoordinates(foot), false)
  }

  /** Select the thing and ask the host for its menu. */
  private openThingMenu({ id }: ObjectPlacement, coords: TilePoint, screenPos: TilePoint, held: boolean): void {
    this.selectPlacement(coords, id, true)
    this.events.emit(EngineEvent.PLACEMENT_CONTEXT_REQUESTED, { placementId: id, coords, screenPos, held })
  }

  /**
   * The thing a mouse means at `coords`: the selected one where several lie on
   * each other, else the topmost. One that is not shown is not meant.
   */
  private seenThingAt({ x, y }: TilePoint): ObjectPlacement | null {
    const scene = this.scene as MapScene | undefined
    const mapResource = scene?.mapResource
    if (!mapResource || !areObjectsVisible(scene)) return null
    const seen = (mapResource.mapData?.objectPlacements ?? []).filter(
      ({ tileX, tileY, layerId }) => tileX === x && tileY === y && isLayerVisible(mapResource, layerId),
    )
    const selected = SessionState.get(scene, SelectedPlacementsComponent)?.placementIds ?? []
    return seen.find(({ id }) => selected.includes(id)) ?? seen.at(-1) ?? null
  }

  private movableThingAt(coords: TilePoint): ObjectPlacement | null {
    const thing = this.seenThingAt(coords)
    return thing && !this.isLayerLocked(thing.layerId) ? thing : null
  }

  private showDraggedThing(at: TilePoint | null): void {
    this.showMovedThing()
    this.setGrip(at ? 'closed' : 'none')
    const tileMap = this.findTileMapForPlane(this.resolveActivePlane())
    if (at && tileMap) this.overlays.setHover({ tileMap, coords: at })
    else this.hoverAgain()
  }

  /** The ghost of the thing that is dragged, or that the next tap moves. */
  private showMovedThing(): void {
    const scene = this.scene as MapScene | undefined
    if (!scene) return
    const id = this.drag.placementId ?? SessionState.get(scene, PendingPlacementMoveComponent)?.placementId
    const thing = scene.mapResource?.mapData?.objectPlacements?.find((placement) => placement.id === id)
    this.overlays.setThing(thing ? resolvePlacementDefinition(thing, scene.entityLibrary ?? []) : null)
  }

  /**
   * The mouse let go of a thing. Selected only now, so that one put back leaves
   * the selection as it was.
   */
  private dropThing(): void {
    const dropped = this.drag.finish()
    if (!dropped) return
    const { placementId, at } = dropped
    const things = (this.scene as MapScene | undefined)?.mapResource?.mapData?.objectPlacements
    const thing = things?.find(({ id }) => id === placementId)
    // Somebody else may have deleted it meanwhile.
    if (!thing) return
    this.selectPlacement(at, placementId, true)
    if (thing.tileX === at.x && thing.tileY === at.y) return
    this.events.emit(EngineEvent.PLACEMENT_MOVE_REQUESTED, { placementId, coords: at })
  }

  private applyMutatingTool(tool: EditorTool, ctx: ToolContext): void {
    switch (tool) {
      // Pencil + fill need an armed brush; the eraser is the one
      // mutating tool that works without one. A terrain is *what* is
      // painted, not a sixth tool (TERRAIN.md §6.2), so both read the
      // armed terrain first and fall through to the tile path when
      // none is armed — the two can never both be set.
      //
      // The pencil and the eraser share `buildBrushCommand` because
      // they are the two tools a DRAG also drives (§6.3); the fill and
      // the object brush stay tap tools and keep their own paths.
      case 'pencil':
      case 'eraser':
        this.applyBrush(ctx, tool)
        break
      case 'fill':
        if (ctx.terrain) this.applyTerrainFill(ctx, ctx.terrain)
        else if (ctx.stamp && isPattern(ctx.stamp)) this.applyPatternFill(ctx, ctx.stamp)
        else if (ctx.tileId !== null) this.applyFill(ctx, ctx.tileId)
        break
      case 'eyedropper':
        this.applyEyedropper(ctx)
        break
      case 'object':
        this.applyObjectStamp(ctx)
        break
    }
  }

  /**
   * One application of a CONTINUOUS brush at `ctx.hit`: the command it
   * produces plus the tile id to report, or `null` when there is
   * nothing to lay (the pencil with no armed brush, or an origin whose
   * whole footprint falls outside the map).
   *
   * **The one place the two brushes route**, because two paths now ask
   * the question: a tap dispatches the command, and a stroke applies it
   * into the running preview and moves on (§6.3). A second copy of this
   * routing is how the stroke would eventually stop closing the paths
   * the tap closes.
   *
   * The pencil lays the armed TERRAIN first and falls through to the
   * tile stamp — a terrain is *what* is painted, not a sixth tool
   * (§6.2), and `EditorSession` guarantees the two are never both set.
   * The eraser takes the top thing off a cell. When that is a piece of
   * a path it re-resolves the ring around it, so the path's edges are
   * reshaped instead of still pointing at the hole.
   */
  private buildBrushCommand(ctx: ToolContext, tool: BrushTool): { command: Command; tileId: number } | null {
    // Same bounds authority as the fill and the hit test: the map's
    // persisted extent, so a brush at the edge writes what fits.
    const bounds = resolveMapBounds(ctx.scene.mapResource?.mapData, ctx.hit.tileMap)

    if (tool === 'eraser') {
      const { x: tileX, y: tileY } = ctx.hit.coords
      const tall = buildTallEraseCommand({ scene: ctx.scene, layerId: ctx.layerId, tileX, tileY })
      if (tall) return { command: tall, tileId: 0 }
      const command = buildEraseCommand({
        editor: ctx.hit.editor,
        mapResource: ctx.scene.mapResource,
        layerId: ctx.layerId,
        tileX: ctx.hit.coords.x,
        tileY: ctx.hit.coords.y,
        bounds,
      })
      // Reported as tile `0`: an erase has no tile id to name.
      return command ? { command, tileId: 0 } : null
    }

    if (ctx.terrain) {
      const command = buildTerrainPaintCommand({
        editor: ctx.hit.editor,
        mapResource: ctx.scene.mapResource,
        layerId: ctx.layerId,
        tileX: ctx.hit.coords.x,
        tileY: ctx.hit.coords.y,
        bounds,
        terrain: ctx.terrain,
      })
      // Also tile `0` — a terrain edit has no single global tile id
      // either: the footprint may be 2×2 and the ring re-resolves
      // besides, and the resolved cells are already in the command the
      // peers receive.
      return command ? { command, tileId: 0 } : null
    }

    if (!ctx.stamp) return null
    const command = buildTileStampCommand({
      editor: ctx.hit.editor,
      layerId: ctx.layerId,
      originX: ctx.hit.coords.x,
      originY: ctx.hit.coords.y,
      stamp: ctx.stamp,
      bounds,
      // Lets the builder resolve the stamp's global ids to refs and see
      // which of them belong to a terrain — a flower stamped into a
      // path closes the path around it (§6.2). A 1×1 stamp produces
      // exactly the paint command the pencil has always produced;
      // `buildTileStampCommand` owns that choice.
      mapResource: ctx.scene.mapResource,
    })
    if (!command) return null
    // Reported as the anchor tile, like every other single-tile event:
    // hosts use this to mirror "a tile was placed here", and the
    // block's extent is already in the command the peers receive.
    return { command, tileId: ctx.stamp.spriteIds[0] ?? 0 }
  }

  /** A single tap of the pencil or the eraser: build it, dispatch it, report it. */
  private applyBrush(ctx: ToolContext, tool: BrushTool): void {
    const brush = this.buildBrushCommand(ctx, tool)
    const thingId = tool === 'eraser' ? this.movableThingAt(ctx.hit.coords)?.id : undefined
    if (brush) this.dispatchCommand(brush.command)
    if (thingId) this.events.emit(EngineEvent.THING_NOT_ERASED, { placementId: thingId })
    if (!brush) return
    this.events.emit(EngineEvent.TILE_PLACED, {
      coords: ctx.hit.coords,
      tileId: brush.tileId,
      layerId: ctx.layerId,
    })
  }

  /**
   * What this drag means, taken once per gesture (TERRAIN.md §6.3).
   * `resolveDragIntent` holds the rule; this only reads the three
   * things it asks about off the session singleton.
   */
  private currentDragIntent(source: DragSource, screenPos: { x: number; y: number }): DragIntent {
    const pressed = this.findTileUnderPointer(vec(screenPos.x, screenPos.y))
    const intent = this.beginDrag(source, pressed, this.isOnEdge(screenPos))
    const world = intent === 'edge' && this.scene && worldUnder(this.scene, vec(screenPos.x, screenPos.y))
    if (world) this.edge.begin(this.scene as MapScene, world)
    return intent
  }

  /** What a drag from `pressed` means, by pointer or by key. A thing or a frame is taken up here. */
  private beginDrag(source: DragSource, pressed: TileHit | null, onEdge: boolean): DragIntent {
    const scene = this.scene as MapScene | undefined
    if (!scene || this.isTapSpokenFor()) return 'pan'
    const tool = SessionState.get(scene, ActiveToolComponent)?.tool ?? 'select'
    const layerId = this.resolveLayerId(SessionState.get(scene, ActiveLayerComponent)?.layerId ?? null)
    const thing = pressed && this.movableThingAt(pressed.coords)
    const intent = resolveDragIntent({
      editing: this.isEditingLive(),
      tool,
      source,
      framing: this.frame.isOpen,
      zones: this.zones.active,
      onThing: thing !== null,
      onEdge,
      piece: this.pieceInHand('taken') !== null,
      blocked: this.zones.active ? !this.zones.canStroke(tool) : layerId === null || this.isLayerLocked(layerId),
    })
    if (intent === 'move' && thing) {
      SessionState.unset(scene, PendingPlacementMoveComponent)
      this.drag.begin(thing)
    }
    if (intent !== 'frame' || this.frame.isOpen) return intent
    // Beside the map there is nothing to put a frame around.
    if (!pressed) return 'pan'
    this.frame.begin(pressed.coords)
    this.overlays.setHover(null)
    return intent
  }

  private tapAt(at: TilePoint): void {
    const hit = this.hitAt(at)
    if (hit) this.applyClick(hit)
  }

  /** Shift goes down on a tile: what the mouse would begin there. */
  private beginByKey(at: TilePoint): void {
    const hit = this.hitAt(at)
    const intent = this.beginDrag('mouse', hit, false)
    this.setDragIntent(intent)
    if (intent === 'stroke' && hit) this.openStroke({ x: 0, y: 0 }, [hit])
  }

  private reachByKey(at: TilePoint): void {
    const hit = this.hitAt(at)
    this.hoverHit(hit)
    if (this.frame.isOpen) this.frame.reach(at)
    else if (this.drag.placementId) this.drag.reach(at)
    else if (this.stroke && hit) this.paintHits([hit])
  }

  private finishByKey(): void {
    this.setDragIntent('pan')
    this.commitStroke()
    this.takeFrame()
    this.dropThing()
  }

  private isOnEdge(screenPos: { x: number; y: number }): boolean {
    if (!this.engine || !this.scene || this.isTapSpokenFor()) return false
    const world = worldUnder(this.scene, vec(screenPos.x, screenPos.y))
    return world !== null && handleAt(this.scene as MapScene, world) !== null
  }

  private reachEdge(screenPos: { x: number; y: number }): void {
    const world = this.scene && worldUnder(this.scene, vec(screenPos.x, screenPos.y))
    if (world) this.edge.reach(this.scene as MapScene, world)
  }

  private dragIntent(): DragIntent {
    return this.scene ? (SessionState.get(this.scene, DragIntentComponent)?.intent ?? 'pan') : 'pan'
  }

  /** The tile of the map nearest to `screenPos`: a frame ends at the edge and does not stop there. */
  private nearestTile(screenPos: { x: number; y: number }): { x: number; y: number } | null {
    const tileMap = this.findTileMapForPlane(this.resolveActivePlane())
    const world = this.scene && worldUnder(this.scene, vec(screenPos.x, screenPos.y))
    if (!tileMap || !world) return null
    const { x, y } = worldToTile(
      world.x - tileMap.pos.x,
      world.y - tileMap.pos.y,
      tileMap.tileWidth,
      tileMap.tileHeight,
    )
    return nearestInBounds(resolveMapBounds((this.scene as MapScene).mapResource?.mapData, tileMap), x, y)
  }

  /** The frame is done: a single tile is an ordinary pick, more is a piece. The host puts it into the hand. */
  private takeFrame(): void {
    const scene = this.scene as MapScene | undefined
    const drawn = this.frame.finish()
    if (!drawn || !scene) return
    const { area, atLimit } = drawn
    if (area.columns * area.rows > 1) {
      this.events.emit(EngineEvent.PIECE_TAKEN, { ...takePiece(scene, area), atLimit })
      return
    }
    const layerId = this.resolveLayerId(SessionState.get(scene, ActiveLayerComponent)?.layerId ?? null)
    const hit = this.hitAt(area)
    if (layerId && hit) this.applyEyedropper(this.toolContext(scene, hit, layerId))
  }

  /** The piece the pencil would lay, or `null` with any other brush. `taken`: only one that was taken from a map. */
  private pieceInHand(which: 'any' | 'taken' = 'any'): PieceStamp | null {
    if (!this.scene || this.zones.active) return null
    const piece = pieceInHand(this.scene as MapScene)
    if (which === 'any') return piece
    return isPieceStamp(SessionState.get(this.scene, ActiveTileComponent)?.stamp) ? piece : null
  }

  private layPieceAt(screenPos: Vector): void {
    const hit = this.isEditingLive() ? this.findTileUnderPointer(screenPos) : null
    if (hit) this.layPiece(hit)
  }

  private layPiece({ coords, tileMap }: TileHit): void {
    const scene = this.scene as MapScene | undefined
    const stamp = this.pieceInHand()
    if (!scene || !stamp) return
    const bounds = resolveMapBounds(scene.mapResource?.mapData, tileMap)
    const command = layPiece({ scene, stamp, origin: coords, bounds, events: this.events }, (part, partOf) =>
      executeCommandOnScene(scene, this.events, part, undefined, partOf),
    )
    const layerId = command?.footprint?.()?.layerId
    if (!layerId) return
    this.events.emit(EngineEvent.TILE_PLACED, { coords, tileId: stamp.spriteIds[0] ?? 0, layerId })
  }

  /** Publish the intent for `CameraControlSystem` to read on each move. */
  private setDragIntent(intent: DragIntent): void {
    if (!this.scene) return
    const existing = SessionState.get(this.scene, DragIntentComponent)
    if (!existing) {
      SessionState.set(this.scene, new DragIntentComponent(intent))
      return
    }
    if (existing.intent === intent) return
    existing.intent = intent
    SessionState.notifyMutation(this.scene, existing)
  }

  /**
   * Begin a stroke at the drag ANCHOR — the press position, which is
   * where the user aimed. It has to be painted here and not left to the
   * first move, because `POINTER_TAP` is suppressed for a drag: without
   * this the cell the finger went down on would be the one cell a
   * stroke across it misses.
   */
  private openStroke(screenPos: { x: number; y: number }, hits = this.hitsUnder([screenPos])): void {
    const scene = this.scene as MapScene | undefined
    if (!scene) return
    if (LAYING_TOOLS.includes(this.activeTool())) this.letGoOfThing()
    const onZones = this.zones.active
    const layerId = onZones ? null : this.resolveLayerId(SessionState.get(scene, ActiveLayerComponent)?.layerId ?? null)
    if (!layerId && !onZones) return
    if (onZones) this.zones.openStroke(this.activeTool())
    this.stroke = {
      brush: this.brushKey(),
      layerId,
      step: this.strokeSampleStep(),
      last: { x: screenPos.x, y: screenPos.y },
      session: null,
      thingId: null,
      row: this.activeTool() === 'pencil' ? this.newPieceRow(scene) : null,
    }
    setOpenStroke(scene, this.openedStroke)
    this.paintHits(hits)
  }

  private newPieceRow(scene: MapScene): PieceRow | null {
    const stamp = this.pieceInHand()
    if (!stamp) return null
    const { events } = this
    return new PieceRow((origin) => ({ scene, stamp, origin, bounds: scene.mapResource?.mapData, events }))
  }

  /**
   * Half a tile as it appears on screen, so a sample can never jump a
   * cell. A map tile's size on screen is its grid size times the camera
   * zoom: at zoom 0.3 a 16 px tile is under 5 px wide, which is exactly
   * where the broadest strokes are drawn and where a fixed pixel step
   * would start skipping cells. Zoom cannot change mid-stroke — a
   * second finger cancels the gesture — so this is read once.
   */
  private strokeSampleStep(): number {
    const tileMap = this.findTileMapForPlane(this.resolveActivePlane())
    if (!tileMap) return BRUSH_SAMPLE_STEP
    const zoom = this.scene?.camera.zoom || 1
    const onScreen = Math.min(tileMap.tileWidth, tileMap.tileHeight) * zoom
    return onScreen > 0 ? Math.max(1, onScreen / 2) : BRUSH_SAMPLE_STEP
  }

  /**
   * Walk everything the pointer crossed since the previous move, not
   * just where it landed: a pointer reports positions, and a fast flick
   * reports few of them.
   */
  private extendStroke(screenPos: { x: number; y: number }): void {
    const stroke = this.stroke
    if (!stroke) return
    this.paintHits(this.hitsUnder(strokeSamples(stroke.last, screenPos, stroke.step)))
    stroke.last = { x: screenPos.x, y: screenPos.y }
  }

  private paintHits(hits: readonly TileHit[]): void {
    if (this.stroke?.layerId !== null) {
      for (const hit of hits) this.paintStrokeAt(hit)
      return
    }
    // All of a move at once, because the zone stroke is drawn anew each time.
    this.zones.extendStroke(hits.map(({ coords }) => coords))
  }

  /**
   * The tiles under these points. A point off the map is left out and does not
   * end the stroke: dragging out past the edge and back in is one stroke to the
   * person doing it.
   */
  private hitsUnder(points: readonly { x: number; y: number }[]): TileHit[] {
    return points.flatMap(({ x, y }) => this.findTileUnderPointer(vec(x, y)) ?? [])
  }

  /**
   * One sample of the stroke: paint its cell into the live preview,
   * unless this stroke has been there already.
   */
  private paintStrokeAt(hit: TileHit): void {
    const stroke = this.stroke
    const scene = this.scene as MapScene | undefined
    if (!stroke?.layerId || !scene) return
    const tool = SessionState.get(scene, ActiveToolComponent)?.tool ?? 'select'
    if (!isBrushTool(tool)) return
    if (!stroke.session) {
      // The undo label is fixed by the FIRST cell the stroke painted,
      // so the stack reads "Paint water" for the whole drag — naming it
      // per cell would be a label for a command that does not exist.
      const terrain = SessionState.get(scene, ActiveTerrainComponent)?.address ?? null
      stroke.session = new StrokeSession(scene, hit.editor, stroke.layerId, {
        verb: tool === 'eraser' ? 'erase' : stroke.row ? 'stamp' : 'paint',
        ...(terrain ? { terrain } : {}),
      })
    }
    if (!stroke.session.claim(hit.coords.x, hit.coords.y)) return
    if (stroke.row) {
      const tree = stroke.row.reach(hit.coords)
      if (tree) stroke.session.apply(tree)
      return
    }
    if (tool === 'eraser') stroke.thingId ??= this.movableThingAt(hit.coords)?.id ?? null
    const brush = this.buildBrushCommand(this.toolContext(scene, hit, stroke.layerId), tool)
    if (!brush) return
    stroke.session.apply(brush.command)
    // A rub over the crown that goes on over the trunk is one rub over one tree.
    if (tool === 'eraser') stroke.session.pass(brush.command)
  }

  /**
   * The finger lifted: the whole stroke becomes ONE command on the undo
   * stack and ONE op on the collab log (REDESIGN §8).
   *
   * `TILE_PLACED` fires once, for the last cell, because that is what
   * the event means to its hosts — "a tile was placed, the map is
   * dirty"; a stroke's extent is in the command, not in a hundred
   * events.
   */
  private commitStroke(): void {
    const stroke = this.endStroke()
    this.zones.commitStroke()
    if (!stroke?.session || !stroke.layerId) return
    const drawn = stroke.session.toCommand()
    const origin = stroke.session.lastOrigin
    if (drawn) this.dispatchCommand(drawn)
    const { scene } = this
    const command =
      scene && stroke.row
        ? stroke.row.layWaiting(
            (part, partOf) => executeCommandOnScene(scene, this.events, part, undefined, partOf),
            drawn,
          )
        : drawn
    if (stroke.thingId) this.events.emit(EngineEvent.THING_NOT_ERASED, { placementId: stroke.thingId })
    if (!command) return
    if (origin) this.events.emit(EngineEvent.TILE_PLACED, { coords: origin, tileId: 0, layerId: stroke.layerId })
  }

  /** The stroke is over. Before its command, so that the command does not find it open. */
  private endStroke(): StrokeDrag | null {
    const stroke = this.stroke
    this.stroke = null
    if (this.scene) setOpenStroke(this.scene, null)
    return stroke
  }

  /** See {@link OpenStroke.finish}. */
  private finishStroke(goOn: boolean): void {
    const stroke = this.stroke
    if (!stroke || !this.scene) return
    this.commitStroke()
    if (!goOn) {
      this.setDragIntent('spent')
      return
    }
    if (stroke.layerId === null) this.zones.openStroke(this.activeTool())
    this.stroke = { ...stroke, session: null, thingId: null }
    setOpenStroke(this.scene, this.openedStroke)
  }

  /** See {@link OpenStroke.under}. A zone stroke has not touched the map, so there is nothing to lift. */
  private changeUnderStroke(change: () => void): void {
    const session = this.stroke?.session
    if (!session) {
      change()
      return
    }
    if (session.under(change)) return
    this.endStroke()
    this.setDragIntent('spent')
  }

  private activeTool(): EditorTool {
    const active = this.scene ? SessionState.get(this.scene, ActiveToolComponent) : null
    return active?.tool ?? 'select'
  }

  /** What a stroke begun now would paint with, comparable. */
  private brushKey(): string {
    const { scene } = this
    if (!scene) return ''
    return JSON.stringify([
      this.activeTool(),
      this.resolveLayerId(SessionState.get(scene, ActiveLayerComponent)?.layerId ?? null),
      SessionState.get(scene, ActiveTileComponent)?.stamp,
      SessionState.get(scene, ActiveTerrainComponent)?.address,
      SessionState.get(scene, ActiveZoneComponent)?.zoneId,
    ])
  }

  /** The second finger landed: un-paint the preview, dispatch nothing. */
  private abandonStroke(): void {
    const stroke = this.endStroke()
    stroke?.session?.revert()
    this.zones.abandonStroke()
  }

  /**
   * Eyedropper: pick the **top** sprite from the active layer at this
   * tile — sprites on a single (tile, layer) slot are stacked
   * back-to-front, so the last entry is what the user actually sees.
   *
   * When that sprite belongs to a terrain, its id rides along: a tap on
   * a stretch of path means "give me the Path brush", not the single
   * corner piece that sits there (TERRAIN.md §6.2). Which of the two
   * the pick arms is still the host's call — the long press wants the
   * exact tile — so this reports both and writes neither.
   */
  private applyEyedropper(ctx: ToolContext): void {
    const top = ctx.previousSprites[ctx.previousSprites.length - 1]
    if (!top) return
    const mapResource = ctx.scene.mapResource
    if (!mapResource) return
    const globalTileId = findTileIdForSpriteInfo(mapResource, top.spriteSetId, top.spriteId)
    if (globalTileId === null) return
    const terrain = terrainCatalogForMap(mapResource).terrainOfSprite(top.spriteSetId, top.spriteId)
    this.events.emit(EngineEvent.TILE_PICKED, {
      coords: ctx.hit.coords,
      layerId: ctx.layerId,
      spriteSetId: top.spriteSetId,
      localSpriteId: top.spriteId,
      globalTileId,
      ...(terrain ? { terrainId: terrain.id } : {}),
    })
  }

  /**
   * Object tool: stamp the armed "object brush" (a library entity id) at the
   * clicked tile and select it: whoever looks at the selection next wants that
   * one. Quietly and with the brush still in hand, so ten in a row stay ten taps.
   */
  private applyObjectStamp(ctx: ToolContext): void {
    const defId = SessionState.get(ctx.scene, ActiveObjectComponent)?.defId ?? null
    if (!defId) return
    const { x: tileX, y: tileY } = ctx.hit.coords
    const placement = { id: makePlacementId(tileX, tileY), layerId: ctx.layerId, tileX, tileY, defId }
    const payload = asPlaced(placement, ctx.scene.mapResource?.mapData, ctx.scene.entityLibrary, (layerId) =>
      this.isLayerLocked(layerId),
    )
    if (!payload) return
    this.dispatchCommand(new PlaceObjectCommand(payload))
    this.selectPlacement(ctx.hit.coords, payload.placement.id, true)
    this.events.emit(EngineEvent.TILE_PLACED, { coords: ctx.hit.coords, tileId: 0, layerId: ctx.layerId })
  }

  private emitTileClicked(hit: TileHit): void {
    this.events.emit(EngineEvent.TILE_CLICKED, {
      coords: hit.coords,
      tileMapId: hit.tileMap.id.toString(),
    })
  }

  /**
   * Fill-tool click handler. Flood-fills the contiguous region of tiles
   * whose sprite signature (on the active layer) matches the clicked
   * tile, replacing each with `tileId`. The whole region is one atomic
   * {@link FillTileCommand} → a single undo step + a single collab op.
   * No-op when the clicked tile already shows the fill tile.
   */
  private applyFill(ctx: ToolContext, tileId: number): void {
    const mapResource = ctx.scene.mapResource
    if (!mapResource) return
    const command = buildTileFillCommand(
      ctx.hit.editor,
      mapResource,
      // The flood-fill region is bounded by the map's persisted extent,
      // same authority as the hit test above.
      resolveMapBounds(mapResource.mapData, ctx.hit.tileMap),
      ctx.layerId,
      ctx.hit.coords.x,
      ctx.hit.coords.y,
      tileId,
    )
    if (command) this.dispatchCommand(command)
    // Emitted even when the region already showed the fill tile (no
    // command): the host's "a tile was placed here" signal is about the
    // click, not about whether the map changed.
    this.events.emit(EngineEvent.TILE_PLACED, { coords: ctx.hit.coords, tileId, layerId: ctx.layerId })
  }

  /** Bucket with a block or a piece in the hand, see {@link fillWithPattern}. */
  private applyPatternFill({ scene, hit, layerId }: ToolContext, stamp: TileStamp): void {
    const bounds = resolveMapBounds(scene.mapResource?.mapData, hit.tileMap)
    const command = fillWithPattern(
      { scene, editor: hit.editor, layerId, origin: hit.coords, bounds, stamp, events: this.events },
      (part, partOf) => executeCommandOnScene(scene, this.events, part, undefined, partOf),
    )
    if (!command) return
    this.events.emit(EngineEvent.TILE_PLACED, { coords: hit.coords, tileId: stamp.spriteIds[0] ?? 0, layerId })
  }

  /**
   * Bucket with a TERRAIN armed: flood the clicked region, then lay the
   * brush across every cell whose whole footprint fits inside it — see
   * {@link buildTerrainFillCommand} for why the footprint decides.
   *
   * Reports as tile `0` for the same reason {@link applyTerrainPaint}
   * does: the cells carry different sprites, so no single id names it.
   */
  private applyTerrainFill(ctx: ToolContext, terrain: TerrainAddress): void {
    const mapResource = ctx.scene.mapResource
    if (!mapResource) return
    const command = buildTerrainFillCommand({
      editor: ctx.hit.editor,
      mapResource,
      bounds: resolveMapBounds(mapResource.mapData, ctx.hit.tileMap),
      layerId: ctx.layerId,
      originX: ctx.hit.coords.x,
      originY: ctx.hit.coords.y,
      terrain,
    })
    if (command) this.dispatchCommand(command)
    this.events.emit(EngineEvent.TILE_PLACED, { coords: ctx.hit.coords, tileId: 0, layerId: ctx.layerId })
  }

  /**
   * Select-tool click handler. Writes the pick from
   * {@link pickTopmostPlacementAt} to `SelectedPlacementsComponent` on
   * the session-singleton (the highlight system reacts via its own
   * subscription) and emits {@link EngineEvent.PLACEMENT_SELECTED} for
   * the host UI to mirror in the inspector. An empty-tile click clears
   * the selection.
   */
  private applySelect(hit: TileHit): void {
    if (!this.scene) return
    const placements = (this.scene as MapScene).mapResource?.mapData?.objectPlacements ?? []
    const picked = pickTopmostPlacementAt(placements, hit.coords.x, hit.coords.y)
    this.selectPlacement(hit.coords, picked?.id ?? null)
  }

  /**
   * If a placement is armed for a one-shot move, disarm it and ask the
   * host to move it to `coords` — returning `true` so the caller skips
   * the usual selection write.
   *
   * Disarming BEFORE the request is what makes it one-shot even if the
   * host refuses the move (padlocked layer, off-map tile): a second tap
   * must then be an ordinary select, not another move attempt the user
   * has forgotten about.
   */
  private consumePendingMove(coords: { x: number; y: number }): boolean {
    if (!this.scene) return false
    const pending = SessionState.get(this.scene, PendingPlacementMoveComponent)
    if (!pending) return false
    SessionState.unset(this.scene, PendingPlacementMoveComponent)
    this.events.emit(EngineEvent.PLACEMENT_MOVE_REQUESTED, { placementId: pending.placementId, coords })
    return true
  }

  /**
   * If this map is in pick mode, disarm it and hand the host `coords` as
   * the answer — returning `true` so the caller skips the
   * tool entirely.
   *
   * Disarming BEFORE the request is what makes it one tap even when the
   * host refuses the target (no arrival tile there, the door vanished
   * meanwhile): a second tap must then be an ordinary edit again, not
   * another pick the user has stopped expecting.
   */
  private consumePendingArrivalPick(scene: MapScene, coords: { x: number; y: number }): boolean {
    const pick = SessionState.get(scene, PendingArrivalPickComponent)
    if (!pick) return false
    SessionState.unset(scene, PendingArrivalPickComponent)
    this.events.emit(EngineEvent.ARRIVAL_PICK_REQUESTED, {
      askId: pick.askId,
      targetMapId: scene.mapResource?.mapData?.id ?? '',
      coords,
    })
    return true
  }

  /** If a round is being drawn, ask the host for the stop at `coords`. It stays armed. */
  private requestRoundStop(scene: MapScene, coords: { x: number; y: number }): boolean {
    const drawing = SessionState.get(scene, PendingStopsComponent)
    if (!drawing) return false
    this.events.emit(EngineEvent.ROUND_STOP_REQUESTED, { placementId: drawing.placementId, coords })
    return true
  }

  /** If the way of a walk is being drawn, ask the host to go on to `coords`. It stays armed. */
  private requestWayTile(scene: MapScene, coords: { x: number; y: number }): boolean {
    const drawing = SessionState.get(scene, PendingWayComponent)
    if (!drawing) return false
    this.events.emit(EngineEvent.WAY_TILE_REQUESTED, { askId: drawing.draft.askId, coords })
    return true
  }

  /** Whether the next tap belongs to a question and not to the armed tool, which then neither draws nor shows a ghost. */
  private isTapSpokenFor(): boolean {
    const { scene } = this
    if (!scene) return false
    return (
      !!SessionState.get(scene, PendingArrivalPickComponent) ||
      !!SessionState.get(scene, PendingStopsComponent) ||
      !!SessionState.get(scene, PendingWayComponent)
    )
  }

  /**
   * Make `placementId` (or nothing, for `null`) the selection and mirror
   * it to the host. Shared by the select tap and the long press so both
   * write the component and emit the event in one place.
   */
  private selectPlacement(coords: { x: number; y: number }, placementId: string | null, quiet = false): void {
    if (!this.scene) return
    SessionState.set(this.scene, new SelectedPlacementsComponent(placementId ? [placementId] : []))
    this.events.emit(EngineEvent.PLACEMENT_SELECTED, { placementId, coords, quiet })
  }

  /** Laying tiles is about the ground: the host shows tiles again instead of the chosen thing. */
  private letGoOfThing(): void {
    // While a round is drawn the thing is whose round it is, whatever tool is taken.
    if (
      !this.scene ||
      this.isTapSpokenFor() ||
      !SessionState.get(this.scene, SelectedPlacementsComponent)?.placementIds.length
    )
      return
    SessionState.set(this.scene, new SelectedPlacementsComponent([]))
    this.events.emit(EngineEvent.PLACEMENT_SELECTED, { placementId: null, coords: { x: 0, y: 0 }, quiet: true })
  }

  /**
   * Route every paint through the shared {@link executeCommandOnScene}
   * helper so apply + undo-stack push + `COMMAND_EXECUTED` emit stay
   * single-source-of-truth. An earlier inline copy of that body in this
   * system silently dropped the `COMMAND_EXECUTED` emit once (2026-06-01
   * hand-test: joiner saw the initial snapshot but no live edits) — the
   * collab path then broke until the mirror was restored. One owner of
   * the command flow eliminates that class of bug.
   */
  private dispatchCommand(command: Command): void {
    if (!this.scene) return
    executeCommandOnScene(this.scene, this.events, command)
  }

  private resolveLayerId(layerId: string | null): string | null {
    if (layerId) return layerId
    const mapResource = (this.scene as MapScene | undefined)?.mapResource
    return mapResource?.getFirstLayerId?.() ?? EDITOR_CONSTANTS.DEFAULT_LAYER_NAME
  }

  private isLayerLocked(layerId: string): boolean {
    const layer = (this.scene as MapScene | undefined)?.mapResource?.mapData?.layers.find((l) => l.id === layerId)
    return layer?.locked ?? false
  }
}
