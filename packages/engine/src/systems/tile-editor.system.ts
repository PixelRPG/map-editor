import {
  type Engine,
  type EventEmitter,
  PointerType,
  type Scene,
  System,
  SystemType,
  type Vector,
  vec,
  type World,
} from 'excalibur'
import type { Command } from '../commands/index.ts'
import {
  ActiveLayerComponent,
  ActiveTerrainComponent,
  ActiveTileComponent,
  ActiveToolComponent,
  ActiveZoneComponent,
  DragIntentComponent,
  EditorModeComponent,
  type EditorTool,
  PendingPlacementMoveComponent,
  PendingStopsComponent,
  PendingWayComponent,
  SelectedPlacementsComponent,
} from '../components/index.ts'
import { isPieceStamp, type PieceStamp } from '../resource/tile-stamp.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { executeCommandOnScene } from '../services/command-dispatch.ts'
import { type DragIntent, resolveDragIntent } from '../services/drag-router.ts'
import { layerById, placementById } from '../services/map-lookup.ts'
import {
  activeLayerId,
  activeTileMap,
  activeTool,
  nearestTile,
  tileHitAt,
  tileUnder,
  type TileHit,
} from '../services/tile-hit.ts'
import { BrushStroke } from './brush-stroke.ts'
import { HoverOverlays } from './hover-overlays.ts'
import { KeyCursor } from './key-cursor.ts'
import { PieceFraming } from './piece-framing.ts'
import { EdgeDrag } from './edge-drag.ts'
import { answerWithTap, isTapSpokenFor } from './tap-questions.ts'
import { ThingDrag } from './thing-drag.ts'
import { TileTools } from './tile-tools.ts'
import { ZoneEditing } from './zone-editing.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { isUnseenInPlay } from '../entity/placement-graphic.ts'
import { areObjectsVisible } from '../services/editor-view.ts'
import { isLayerVisible } from '../services/layer-visibility.ts'
import { takePiece, type TilePoint } from '../services/map-piece.ts'
import { pickTopmostPlacementAt } from '../services/placement-picking.ts'
import { picturesAt } from '../services/tile-surface.ts'
import { handleAt } from '../services/edge-handles.ts'
import { worldUnder } from '../services/play-camera.ts'
import { pieceInHand } from '../services/tall-piece.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { type DragSource, EngineEvent, type EngineEventMap, type PlacementGrip } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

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
 * Decides what a tap, a hold, a drag or a key on the map means, and hands it
 * on: to a tool ({@link TileTools}), a stroke ({@link BrushStroke}), an open
 * question (`tap-questions.ts`), a zone, a frame, the edge of the map or the
 * thing that is dragged. {@link HoverOverlays} shows what a click would do; it
 * follows the pointer through a drag of the view too.
 */
export class TileEditorSystem extends System {
  public readonly systemType = SystemType.Update

  private engine?: Engine
  private scene?: MapScene

  private readonly overlays = new HoverOverlays()
  private readonly zones = new ZoneEditing((command) => this.dispatchCommand(command))
  private readonly tools: TileTools
  private readonly stroke: BrushStroke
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

  /** The cell a finger holds with a tool that lays nothing: its menu comes when the finger lifts there. */
  private heldGround: TilePoint | null = null

  /** Where the mouse is on the canvas; `null` before it was there, and for a finger, which rests nowhere. */
  private pointerAt: Vector | null = null
  /** Where the pointer moved to last, also after the keys took over. */
  private lastMove: Vector | null = null

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
    const execute = (scene: MapScene, command: Command, partOf?: Command) =>
      executeCommandOnScene(scene, events, command, undefined, partOf)
    const thingAt = (coords: TilePoint) => this.movableThingAt(coords)
    const select = (coords: TilePoint, placementId: string) => this.selectPlacement(coords, placementId, true)
    this.tools = new TileTools(events, { execute, thingAt, select })
    const spent = () => this.setDragIntent('spent')
    this.stroke = new BrushStroke(events, this.zones, this.tools, { execute, thingAt, spent })
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) {
      super.onInitialize(world, scene)
    }
    this.engine = scene.engine
    this.scene = scene as MapScene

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
        const held = this.heldGround
        this.heldGround = null
        const isLive = this.isEditingLive()
        // The hold that began a frame has picked its tile already, or shows its menu now that the finger is off it.
        if (this.frame.drop()) {
          if (held && isLive) this.openGroundMenu(held, screenPos)
          return
        }
        if (!isLive) return
        const hit = this.tileUnder(screenPos)
        if (hit) this.applyClick(hit)
      }),

      // On the release, as a tap: pressed and moved, the right button moves the view.
      this.events.on(EngineEvent.POINTER_RIGHT_TAP, ({ screenPos }) => {
        if (!this.isEditingLive() || isTapSpokenFor(this.scene)) return
        const hit = this.tileUnder(screenPos)
        const thing = hit && this.seenThingAt(hit.coords)
        if (thing) this.openThingMenu(thing, hit.coords, screenPos, false)
        else if (hit) this.openGroundMenu(hit.coords, screenPos)
      }),
    )

    // The drag router (TERRAIN.md §6.3). Every drag start writes what
    // this drag MEANS to the session singleton, including `'pan'` — the
    // camera reads it on each move, and a stale `'stroke'` left by the
    // previous gesture would freeze the camera for good.
    this.subscriptions.add(
      this.events.on(EngineEvent.POINTER_DRAG_START, ({ screenPos, source }) => {
        this.heldGround = null
        const intent = this.currentDragIntent(source, screenPos)
        this.setDragIntent(intent)
        if (intent === 'stroke') this.beginStroke(screenPos)
      }),

      this.events.on(EngineEvent.POINTER_DRAG_MOVE, ({ screenPos }) => {
        if (this.frame.isOpen) this.frame.reach(this.nearestTile(screenPos))
        else if (this.drag.placementId) this.drag.reach(this.nearestTile(screenPos))
        else if (this.edge.isOpen) this.reachEdge(screenPos)
        else this.stroke.extend(screenPos)
      }),

      // `cancelled` is the second finger (§6.3): it makes the touch a
      // pinch, and `PointerGestureSystem` ends the drag. The preview
      // goes back the way it came and nothing reaches the undo stack or
      // the peers.
      this.events.on(EngineEvent.POINTER_DRAG_END, ({ cancelled, screenPos }) => {
        const carried = !cancelled && this.dragIntent() === 'carry'
        this.setDragIntent('pan')
        if (cancelled) this.stroke.abandon()
        else this.stroke.commit()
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
    const brushChanged = () => this.stroke.brushChanged()
    let tool = this.tool
    const toolChanged = () => {
      brushChanged()
      if (tool === this.tool) return
      tool = this.tool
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
        if (!this.isEditingLive() || isTapSpokenFor(this.scene)) return
        const hit = this.tileUnder(screenPos)
        if (!hit || !this.applyLongPress(hit, screenPos)) return
        this.frame.begin(hit.coords)
        if (!LONG_PRESS_PICK_TOOLS.includes(this.tool)) this.heldGround = hit.coords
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
        // Excalibur tells of the last move of a quick finger after its lift.
        if (event.pointerType === PointerType.Touch && !this.engine?.input.pointers.isDown(event.pointerId)) return
        this.hoverAt(this.pointerAt ?? event.screenPos)
      }),
      // A finger rests nowhere, so nothing waits where it was: after a tap as after a stroke.
      pointer.on('up', (event) => {
        if (event.pointerType === PointerType.Touch) this.overlays.setHover(null)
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
    const free = this.hoverHit(this.isEditingLive() ? this.tileUnder(screenPos) : null)
    if (this.drag.placementId) return
    const movable = this.pointerAt && free && this.tool === 'select' && this.movableThingAt(free.coords)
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
    const free = hit && !isTapSpokenFor(this.scene) && !this.frame.isOpen ? hit : null
    // A click there takes the thing, so nothing else is shown; a stroke goes on below it.
    const onThing =
      free &&
      TOOLS_TAKING_THINGS.includes(this.tool) &&
      !this.stroke.isOpen &&
      !this.zones.active &&
      !this.pieceInHand('taken')
        ? this.thingMeantAt(free.coords)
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
    this.stroke.end()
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

  private tileUnder({ x, y }: TilePoint): TileHit | null {
    return this.scene ? tileUnder(this.scene, vec(x, y)) : null
  }

  private hitAt(at: TilePoint): TileHit | null {
    return this.scene ? tileHitAt(this.scene, at) : null
  }

  private nearestTile({ x, y }: TilePoint): TilePoint | null {
    return this.scene ? nearestTile(this.scene, vec(x, y)) : null
  }

  private get tool(): EditorTool {
    return this.scene ? activeTool(this.scene) : 'select'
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
    const scene = this.scene
    if (!scene) return
    // First, whatever tool is armed.
    if (answerWithTap(scene, this.events, hit.coords)) return
    // Whatever tool is taken: a right click offers "Move" with all of them.
    if (this.consumePendingMove(hit.coords)) {
      this.emitTileClicked(hit)
      return
    }
    const tool = activeTool(scene)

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
    const thing = TOOLS_TAKING_THINGS.includes(tool) ? this.thingMeantAt(hit.coords) : null
    if (thing) {
      this.selectPlacement(hit.coords, thing.id)
      this.emitTileClicked(hit)
      return
    }

    const layerId = activeLayerId(scene)
    // Lock guard on mutating tools only — the eyedropper is a read-only
    // sample, so it still works on locked layers (matching most tile
    // editors: you can pick from a locked layer to use its tile
    // elsewhere, you just can't paint into it).
    if (tool !== 'eyedropper' && this.isLayerLocked(layerId)) return

    if (LAYING_TOOLS.includes(tool)) this.letGoOfThing()
    if (tool === 'pencil' && this.pieceInHand()) this.layPiece(hit)
    else this.tools.tap(tool, { scene, hit, layerId })
    this.emitTileClicked(hit)
  }

  /**
   * Route a long press to the active tool — see
   * {@link LONG_PRESS_PICK_TOOLS} for why the tool decides first.
   *
   * A paint tool picks the tile under the finger without switching tool, but
   * the pencil takes a hidden thing, below which its tap paints;
   * an object tool selects the placement under the finger and asks the
   * host for a context menu. The answer is whether the finger may go on to
   * draw a frame: with every tool, but not from a thing that shows its menu.
   */
  private applyLongPress(hit: TileHit, screenPos: { x: number; y: number }): boolean {
    const scene = this.scene
    if (!scene) return false
    const tool = activeTool(scene)

    if (LONG_PRESS_PICK_TOOLS.includes(tool)) {
      if (this.zones.active) {
        this.zones.pick(hit.coords)
        return false
      }
      const hidden = tool === 'pencil' ? this.seenThingAt(hit.coords) : null
      if (hidden && this.isHiddenThing(hidden)) {
        this.openThingMenu(hidden, hit.coords, screenPos, true)
        return false
      }
      const layerId = activeLayerId(scene)
      // No lock guard — a pick only reads, same as the eyedropper's own
      // tap path.
      this.tools.pick({ scene, hit, layerId })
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

  /** The menu of the thing under the tile cursor, or of the ground, below its tile. */
  private openMenuByKey(at: TilePoint): void {
    const scene = this.scene as MapScene | undefined
    const map = scene?.mapResource?.mapData
    if (!map || !this.engine) return
    const thing = this.seenThingAt(at)
    const foot = vec((at.x + 0.5) * map.tileWidth, (at.y + 1) * map.tileHeight)
    const screenPos = this.engine.screen.worldToScreenCoordinates(foot)
    if (thing) this.openThingMenu(thing, at, screenPos, false)
    else this.openGroundMenu(at, screenPos)
  }

  /** Ask the host for the menu of what lies on the ground at `coords`; nothing where nobody sees a picture. */
  private openGroundMenu(coords: TilePoint, { x, y }: TilePoint): void {
    const mapResource = this.scene?.mapResource
    if (!mapResource || this.zones.active) return
    const [top] = picturesAt(mapResource, coords.x, coords.y)
    if (!top || this.isLayerLocked(top.layerId)) return
    const { layerId, spriteSetId, spriteId } = top
    const screenPos = { x, y }
    this.events.emit(EngineEvent.GROUND_CONTEXT_REQUESTED, { layerId, coords, spriteSetId, spriteId, screenPos })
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
    const scene = this.scene
    const mapResource = scene?.mapResource
    if (!mapResource || !areObjectsVisible(scene)) return null
    const seen = (mapResource.mapData?.objectPlacements ?? []).filter(
      ({ tileX, tileY, layerId }) => tileX === x && tileY === y && isLayerVisible(mapResource, layerId),
    )
    const selected = SessionState.get(scene, SelectedPlacementsComponent)?.placementIds ?? []
    return seen.find(({ id }) => selected.includes(id)) ?? seen.at(-1) ?? null
  }

  /**
   * The thing a tap of a tool means. The pencil paints below one that nobody
   * sees in the game: stairs have to come under a hidden door.
   */
  private thingMeantAt(coords: TilePoint): ObjectPlacement | null {
    const thing = this.seenThingAt(coords)
    return thing && this.tool === 'pencil' && this.isHiddenThing(thing) ? null : thing
  }

  private isHiddenThing(thing: ObjectPlacement): boolean {
    const definition = resolvePlacementDefinition(thing, this.scene?.entityLibrary ?? [])
    return definition !== null && isUnseenInPlay(definition)
  }

  private movableThingAt(coords: TilePoint): ObjectPlacement | null {
    const thing = this.seenThingAt(coords)
    return thing && !this.isLayerLocked(thing.layerId) ? thing : null
  }

  private showDraggedThing(at: TilePoint | null): void {
    this.showMovedThing()
    this.setGrip(at ? 'closed' : 'none')
    const tileMap = this.scene && activeTileMap(this.scene)
    if (at && tileMap) this.overlays.setHover({ tileMap, coords: at })
    else this.hoverAgain()
  }

  /** The ghost of the thing that is dragged, or that the next tap moves. */
  private showMovedThing(): void {
    const scene = this.scene
    if (!scene) return
    const id = this.drag.placementId ?? SessionState.get(scene, PendingPlacementMoveComponent)?.placementId
    const thing = placementById(scene.mapResource?.mapData, id)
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
    const things = this.scene?.mapResource?.mapData?.objectPlacements
    const thing = things?.find(({ id }) => id === placementId)
    // Somebody else may have deleted it meanwhile.
    if (!thing) return
    this.selectPlacement(at, placementId, true)
    if (thing.tileX === at.x && thing.tileY === at.y) return
    this.events.emit(EngineEvent.PLACEMENT_MOVE_REQUESTED, { placementId, coords: at })
  }

  /**
   * What this drag means, taken once per gesture (TERRAIN.md §6.3).
   * `resolveDragIntent` holds the rule; this only reads the three
   * things it asks about off the session singleton.
   */
  private currentDragIntent(source: DragSource, screenPos: { x: number; y: number }): DragIntent {
    const pressed = this.tileUnder(screenPos)
    const intent = this.beginDrag(source, pressed, this.isOnEdge(screenPos))
    const { scene } = this
    const world = intent === 'edge' && scene && worldUnder(scene, vec(screenPos.x, screenPos.y))
    if (world) this.edge.begin(scene, world)
    return intent
  }

  /** What a drag from `pressed` means, by pointer or by key. A thing or a frame is taken up here. */
  private beginDrag(source: DragSource, pressed: TileHit | null, onEdge: boolean): DragIntent {
    const scene = this.scene
    if (!scene || isTapSpokenFor(this.scene)) return 'pan'
    const tool = activeTool(scene)
    const layerId = activeLayerId(scene)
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
      blocked: this.zones.active ? !this.zones.canStroke(tool) : this.isLayerLocked(layerId),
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

  private beginStroke(from: TilePoint, hits?: readonly TileHit[]): void {
    if (!this.scene) return
    if (LAYING_TOOLS.includes(this.tool)) this.letGoOfThing()
    this.stroke.open(this.scene, from, hits)
  }

  /** Shift goes down on a tile: what the mouse would begin there. */
  private beginByKey(at: TilePoint): void {
    const hit = this.hitAt(at)
    const intent = this.beginDrag('mouse', hit, false)
    this.setDragIntent(intent)
    if (intent === 'stroke' && hit) this.beginStroke({ x: 0, y: 0 }, [hit])
  }

  private reachByKey(at: TilePoint): void {
    const hit = this.hitAt(at)
    this.hoverHit(hit)
    if (this.frame.isOpen) this.frame.reach(at)
    else if (this.drag.placementId) this.drag.reach(at)
    else if (hit) this.stroke.paint([hit])
  }

  private finishByKey(): void {
    this.setDragIntent('pan')
    this.stroke.commit()
    this.takeFrame()
    this.dropThing()
  }

  private isOnEdge(screenPos: { x: number; y: number }): boolean {
    if (!this.engine || !this.scene || isTapSpokenFor(this.scene)) return false
    const world = worldUnder(this.scene, vec(screenPos.x, screenPos.y))
    return world !== null && handleAt(this.scene, world) !== null
  }

  private reachEdge(screenPos: { x: number; y: number }): void {
    const { scene } = this
    const world = scene && worldUnder(scene, vec(screenPos.x, screenPos.y))
    if (world) this.edge.reach(scene, world)
  }

  private dragIntent(): DragIntent {
    return this.scene ? (SessionState.get(this.scene, DragIntentComponent)?.intent ?? 'pan') : 'pan'
  }

  /** The frame is done: a single tile is an ordinary pick, more is a piece. The host puts it into the hand. */
  private takeFrame(): void {
    const scene = this.scene
    const drawn = this.frame.finish()
    if (!drawn || !scene) return
    const { area, atLimit } = drawn
    if (area.columns * area.rows > 1) {
      this.events.emit(EngineEvent.PIECE_TAKEN, { ...takePiece(scene, area), atLimit })
      return
    }
    const layerId = activeLayerId(scene)
    const hit = this.hitAt(area)
    if (hit) this.tools.pick({ scene, hit, layerId })
  }

  /** The piece the pencil would lay, or `null` with any other brush. `taken`: only one that was taken from a map. */
  private pieceInHand(which: 'any' | 'taken' = 'any'): PieceStamp | null {
    if (!this.scene || this.zones.active) return null
    const piece = pieceInHand(this.scene)
    if (which === 'any') return piece
    return isPieceStamp(SessionState.get(this.scene, ActiveTileComponent)?.stamp) ? piece : null
  }

  private layPieceAt(screenPos: Vector): void {
    const hit = this.isEditingLive() ? this.tileUnder(screenPos) : null
    if (hit) this.layPiece(hit)
  }

  private layPiece(hit: TileHit): void {
    const stamp = this.pieceInHand()
    if (this.scene && stamp) this.tools.layPiece(this.scene, hit, stamp)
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

  private emitTileClicked(hit: TileHit): void {
    this.events.emit(EngineEvent.TILE_CLICKED, {
      coords: hit.coords,
      tileMapId: hit.tileMap.id.toString(),
    })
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
    const placements = this.scene.mapResource?.mapData?.objectPlacements ?? []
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
      isTapSpokenFor(this.scene) ||
      !SessionState.get(this.scene, SelectedPlacementsComponent)?.placementIds.length
    )
      return
    SessionState.set(this.scene, new SelectedPlacementsComponent([]))
    this.events.emit(EngineEvent.PLACEMENT_SELECTED, { placementId: null, coords: { x: 0, y: 0 }, quiet: true })
  }

  private dispatchCommand(command: Command): void {
    if (!this.scene) return
    executeCommandOnScene(this.scene, this.events, command)
  }

  private isLayerLocked(layerId: string): boolean {
    const layer = layerById(this.scene?.mapResource?.mapData, layerId)
    return layer?.locked ?? false
  }
}
