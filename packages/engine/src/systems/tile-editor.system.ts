import {
  type Engine,
  type EventEmitter,
  type PointerAbstraction,
  type PointerEvent,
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
  type EditorTool,
  PendingPlacementMoveComponent,
  PendingStopsComponent,
  PendingWayComponent,
  SelectedPlacementsComponent,
} from '../components/index.ts'
import type { BuildingInHand } from '../resource/building.ts'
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
  inSight,
  tileHitAt,
  tileUnder,
  type TileHit,
} from '../services/tile-hit.ts'
import { BrushStroke } from './brush-stroke.ts'
import { BuildingPull, type SeenBuilding } from './building-pull.ts'
import { HouseDrag, type SeenHouse } from './house-drag.ts'
import { HoverOverlays } from './hover-overlays.ts'
import { KeyCursor } from './key-cursor.ts'
import { PieceFraming } from './piece-framing.ts'
import { EdgeDrag } from './edge-drag.ts'
import { answerWithTap, isTapSpokenFor } from './tap-questions.ts'
import { ThingDrag } from './thing-drag.ts'
import { TileTools } from './tile-tools.ts'
import { ViewAtEdge } from './view-at-edge.ts'
import { ZoneEditing } from './zone-editing.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { isUnseenInPlay } from '../entity/placement-graphic.ts'
import { areObjectsVisible } from '../services/editor-view.ts'
import { isLayerVisible } from '../services/layer-visibility.ts'
import { takePiece, type TilePoint } from '../services/map-piece.ts'
import { friendSeenAt, type MapSpot, thingSeenAt, thingToSelectAt } from '../services/things-seen.ts'
import { picturesAt } from '../services/tile-surface.ts'
import { handleAt } from '../services/edge-handles.ts'
import { worldUnder } from '../services/play-camera.ts'
import { pieceInHand } from '../services/tall-piece.ts'
import { areToolsHere, isBuiltInRun, whenToolsTurn } from '../services/runtime-mode.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { type DragSource, EngineEvent, type EngineEventMap, type PlacementGrip } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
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
  private readonly frame = new PieceFraming((area, below) => this.overlays.setFrame(area, { below }))
  private readonly edge = new EdgeDrag((area, below) => this.overlays.setFrame(area, { below }))
  private readonly building: BuildingPull
  private readonly house: HouseDrag
  private readonly drag = new ThingDrag((at) => this.showDraggedThing(at))
  private readonly view = new ViewAtEdge()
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
  /** The tool as it was set last: a tool that is set again is no other one. */
  private toolBefore: EditorTool = 'select'

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
    const execute = (scene: MapScene, command: Command, partOf?: Command) =>
      executeCommandOnScene(scene, events, command, undefined, partOf)
    const thingAt = (coords: TilePoint) => this.movableThingAt({ coords })
    const select = (coords: TilePoint, placementId: string) => this.selectPlacement(coords, placementId, true)
    this.tools = new TileTools(events, { execute, thingAt, select })
    const spent = () => this.setDragIntent('spent')
    this.building = new BuildingPull(events, { execute, show: (seen) => this.showBuilding(seen) })
    this.house = new HouseDrag(events, { execute, show: (seen) => this.showHouse(seen), spent })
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

    this.hearHands()
    this.hearChanges(scene as MapScene)
    this.followPointer(scene.engine.input.pointers.primary)
    // No pointer has to move for a run to begin or end: a key does both.
    this.subscriptions.add(whenToolsTurn(scene, (editing) => this.onToolsTurn(editing)))
  }

  /** What a mouse, a finger or the keys do. */
  private hearHands(): void {
    const { events } = this
    this.subscriptions.add(
      // A tap and not the press of the pointer: whoever drags the view has to press first.
      events.on(EngineEvent.POINTER_TAP, (tap) => this.onTap(tap)),
      // On the release, as a tap: pressed and moved, the right button moves the view.
      events.on(EngineEvent.POINTER_RIGHT_TAP, ({ screenPos }) => this.onRightTap(screenPos)),
      // The host knows a hold when it sees one (see `EngineEvent.POINTER_LONG_PRESS`).
      events.on(EngineEvent.POINTER_LONG_PRESS, ({ screenPos }) => this.onHold(screenPos)),
      events.on(EngineEvent.POINTER_DRAG_START, (drag) => this.onDragStart(drag)),
      events.on(EngineEvent.POINTER_DRAG_MOVE, ({ screenPos }) => this.onDragMove(screenPos)),
      events.on(EngineEvent.POINTER_DRAG_END, (drag) => this.onDragEnd(drag)),
      events.on(EngineEvent.MAP_CURSOR_KEY, (key) => {
        if (key.kind === 'show' || key.kind === 'press' || key.kind === 'step') this.pointerAt = null
        this.cursor.onKey(key)
      }),
      events.on(EngineEvent.PLACEMENT_PUT_BACK_REQUESTED, () => this.putThingBack()),
    )
  }

  /** What else becomes another one: the tool, the brush, the map. Whoever did it: a click in the palette, a key, an undo, a peer. */
  private hearChanges(scene: MapScene): void {
    const { events } = this
    const brushChanged = () => this.onBrushChanged()
    const stepDone = () => {
      this.building.end()
      this.house.mapChanged()
    }
    const friendDid = () => {
      this.building.friendDid()
      this.house.mapChanged()
    }
    const askOfHouse = ({ verb, done }: EngineEventMap[EngineEvent.HOUSE_ASKED]) => {
      if (this.house.ask(verb)) done()
      this.hoverAgain()
    }
    this.toolBefore = this.tool
    this.subscriptions.add(
      events.on(EngineEvent.COMMAND_EXECUTED, stepDone),
      events.on(EngineEvent.COMMAND_REVERTED, stepDone),
      events.on(EngineEvent.REMOTE_COMMAND_APPLIED, friendDid),
      events.on(EngineEvent.HOUSE_ASKED, askOfHouse),
      // A thing or a house: one of them is chosen.
      SessionState.subscribe(scene, SelectedPlacementsComponent, () => this.selectedId && this.house.unmark()),
      SessionState.subscribe(scene, ActiveToolComponent, () => this.onToolSet(scene)),
      SessionState.subscribe(scene, PendingPlacementMoveComponent, () => this.showMovedThing()),
      SessionState.subscribe(scene, ActiveLayerComponent, brushChanged),
      SessionState.subscribe(scene, ActiveTileComponent, brushChanged),
      SessionState.subscribe(scene, ActiveTerrainComponent, brushChanged),
      SessionState.subscribe(scene, ActiveZoneComponent, brushChanged),
      // The ghost of the armed tool goes at once, not with the next move of the mouse.
      SessionState.subscribe(scene, PendingStopsComponent, () => this.hoverAgain()),
      SessionState.subscribe(scene, PendingWayComponent, () => this.hoverAgain()),
    )
  }

  /** What a click would do is shown with a button held or without. */
  private followPointer(pointer: PointerAbstraction): void {
    this.subscriptions.add(
      pointer.on('down', () => this.cursor.hide()),
      pointer.on('move', (event) => this.onPointerMove(event)),
      // A finger rests nowhere, so nothing waits where it was: after a tap as after a stroke.
      pointer.on('up', (event) => {
        if (event.pointerType === PointerType.Touch && !this.house.isOpen) this.overlays.setHover(null)
      }),
      this.onPointerLeft(() => {
        // The ghost of a dragged thing waits on the map for the mouse to come back.
        if (this.drag.placementId || this.house.isOpen) return
        this.pointerAt = null
        this.house.point(null)
        this.overlays.setHover(null)
      }),
    )
  }

  private onTap({ screenPos, source }: EngineEventMap[EngineEvent.POINTER_TAP]): void {
    const held = this.heldGround
    this.heldGround = null
    const isLive = this.isEditingLive()
    // The hold that began a frame has picked its tile already, or shows its menu now that the finger is off it.
    if (this.frame.drop() || held) {
      if (held && isLive) this.openGroundMenu(held, screenPos)
      return
    }
    if (!isLive) return
    const hit = this.tileUnder(screenPos)
    if (hit) this.applyClick({ ...hit, isByFinger: source === 'finger' || source === 'held' })
  }

  private onRightTap(screenPos: TilePoint): void {
    if (!this.isEditingLive() || isTapSpokenFor(this.scene)) return
    const hit = this.tileUnder(screenPos)
    const thing = hit && this.thingWithMenuAt(hit)
    if (thing) this.openThingMenu(thing, hit.coords, screenPos, false)
    else if (hit) this.openGroundMenu(hit.coords, screenPos)
  }

  private onHold(screenPos: TilePoint): void {
    if (!this.isEditingLive() || isTapSpokenFor(this.scene)) return
    // Whoever takes the corner slowly holds it first.
    if (this.isOnCorner(screenPos)) return
    const hit = this.tileUnder(screenPos)
    if (!hit || !this.applyLongPress(hit, screenPos)) return
    if (!LONG_PRESS_PICK_TOOLS.includes(this.tool)) this.heldGround = hit.coords
    // Whoever takes the house slowly holds it first.
    if (this.isOnHouse(hit)) return
    this.house.unmark()
    this.frame.begin(hit.coords)
  }

  /**
   * Says what the drag MEANS (TERRAIN.md §6.3), also when that is `'pan'`: the
   * camera reads it on each move, and a `'stroke'` left from the drag before
   * would hold it still for good.
   */
  private onDragStart({ screenPos, source }: EngineEventMap[EngineEvent.POINTER_DRAG_START]): void {
    this.heldGround = null
    const intent = this.currentDragIntent(source, screenPos)
    this.setDragIntent(intent)
    if (intent === 'stroke') this.beginStroke(screenPos)
    if (intent === 'move' && this.scene) this.view.begin(this.scene, screenPos)
  }

  private onDragMove(screenPos: TilePoint): void {
    this.view.reach(screenPos)
    if (this.frame.isOpen) this.frame.reach(this.nearestTile(screenPos))
    else if (this.drag.placementId) this.drag.reach(this.nearestTile(screenPos))
    else if (this.edge.isOpen) this.reachEdge(screenPos)
    else if (this.house.isOpen) this.house.reach(this.nearestTile(inSight(this.scene, screenPos)))
    else if (this.building.isOpen) this.building.reach(this.nearestTile(inSight(this.scene, screenPos)))
    else this.stroke.extend(screenPos)
  }

  /** `cancelled` is the second finger: it makes a pinch of the touch, and `PointerGestureSystem` ends the drag. */
  private onDragEnd({ cancelled, screenPos }: EngineEventMap[EngineEvent.POINTER_DRAG_END]): void {
    this.view.end()
    const carried = !cancelled && this.dragIntent() === 'carry'
    this.setDragIntent('pan')
    if (cancelled) this.giveUpDrag()
    else this.finishDrag()
    if (carried) this.layPieceAt(vec(screenPos.x, screenPos.y))
    // A finger rests nowhere, so the piece does not stay under it.
    if (!this.pointerAt) this.overlays.setHover(null)
  }

  /** All is as before the drag, and nothing of it reaches the undo stack or the peers. */
  private giveUpDrag(): void {
    this.stroke.abandon()
    this.frame.drop()
    this.drag.drop()
    this.edge.drop()
    this.building.drop()
    this.house.drop()
  }

  private finishDrag(): void {
    this.stroke.commit()
    this.takeFrame()
    this.dropThing()
    const change = this.edge.finish()
    if (change) this.events.emit(EngineEvent.MAP_EDGE_DRAGGED, { change })
    this.building.finish()
    this.house.finish()
  }

  /** The dragged thing or house is where it was. The button is still down, and what it does from here on is nothing. */
  private putThingBack(): void {
    this.view.end()
    const [thing, house] = [this.drag.drop(), this.house.drop()]
    if (thing || house) this.setDragIntent('spent')
  }

  private onPointerMove({ screenPos, pointerType, pointerId }: PointerEvent): void {
    // A mouse that lies still says so again when something moves below it.
    if (this.lastMove?.equals(screenPos)) return
    this.lastMove = vec(screenPos.x, screenPos.y)
    this.cursor.hide()
    const isFinger = pointerType === PointerType.Touch
    this.pointerAt = isFinger ? null : vec(screenPos.x, screenPos.y)
    // Excalibur tells of the last move of a quick finger after its lift.
    if (isFinger && !this.engine?.input.pointers.isDown(pointerId)) return
    this.hoverAt(this.pointerAt ?? screenPos)
  }

  private onBrushChanged(): void {
    this.building.end()
    this.stroke.brushChanged()
  }

  private onToolSet(scene: MapScene): void {
    // The maker puts the brush away by itself once a door is laid: the corner is still to be had then.
    if (this.tool === 'select') this.stroke.brushChanged()
    else this.onBrushChanged()
    const { tool } = this
    if (tool === this.toolBefore) return
    this.toolBefore = tool
    // "Move" was meant for the next tap, not for one much later with another tool.
    SessionState.unset(scene, PendingPlacementMoveComponent)
    this.putThingBack()
    this.house.unmark()
    this.edge.drop()
    if (LAYING_TOOLS.includes(tool)) this.letGoOfThing()
    this.hoverAgain()
  }

  /** A run begins and takes the tools away, or it is over. */
  private onToolsTurn(editing: boolean): void {
    if (editing) {
      // The camera is still the run's until this frame is over.
      if (this.pointerAt) this.scene?.once('postupdate', () => this.pointerAt && this.hoverAt(this.pointerAt))
      return
    }
    this.cursor.hide()
    this.frame.drop()
    this.putThingBack()
    this.edge.drop()
    this.house.unmark()
    this.building.end()
    this.overlays.setHover(null)
    this.setGrip('none')
  }

  /** Excalibur tells of every move of the pointer, but not that it left the map. */
  private onPointerLeft(left: () => void): () => void {
    const canvas = this.engine?.canvas
    canvas?.addEventListener('pointerleave', left)
    return () => canvas?.removeEventListener('pointerleave', left)
  }

  /** Show what a click at `screenPos` would do; nothing while the tools are not live. */
  private hoverAt(screenPos: Vector): void {
    const onCorner = this.isOnCorner(screenPos)
    const free = this.hoverHit(this.isEditingLive() && !onCorner ? this.tileUnder(screenPos) : null)
    if (this.isHolding) return
    const movable =
      this.pointerAt && free && this.tool === 'select' && (this.isOnHouse(free) || this.movableThingAt(free))
    this.setGrip(movable || (this.pointerAt && (onCorner || this.isOnEdge(screenPos))) ? 'open' : 'none')
  }

  /** The same place again, whoever is there: the mouse or the keys. */
  private hoverAgain(): void {
    if (this.pointerAt) this.hoverAt(this.pointerAt)
    else this.cursor.refresh()
  }

  /** Show what a tap on `hit` would do; the answer is `hit` where the tools have it to themselves. */
  private hoverHit(hit: TileHit | null): TileHit | null {
    if (hit) this.applyHover(hit)
    // The ghost of a dragged thing stays on the map where the pointer leaves it, and a building is where it is pulled.
    if (this.isHolding) return null
    if (this.house.isArmed) {
      // A finger moves the view between the two taps.
      if (this.pointerAt || this.cursor.at) this.house.point(hit?.coords ?? null)
      return null
    }
    const free = hit && !isTapSpokenFor(this.scene) && !this.frame.isOpen ? hit : null
    // A click there takes the thing, so nothing else is shown; a stroke goes on below it.
    const onThing =
      free &&
      TOOLS_TAKING_THINGS.includes(this.tool) &&
      !this.stroke.isOpen &&
      !this.zones.active &&
      !this.pieceInHand('taken')
        ? this.thingMeantAt(free)
        : null
    // A tap on the building that was just built says that it is done.
    const onBuilding = free && this.building.covers(free.coords)
    this.overlays.setHover(
      free && !onThing && !onBuilding ? { tileMap: free.tileMap, coords: free.coords, point: free.point } : null,
    )
    return free
  }

  /** Whether something follows the pointer that has a picture of its own. */
  private get isHolding(): boolean {
    return this.drag.placementId !== null || this.building.isOpen || this.house.isOpen
  }

  private get selectedId(): string | null {
    return (this.scene && SessionState.get(this.scene, SelectedPlacementsComponent)?.placementIds[0]) ?? null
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
    this.building.end()
    this.house.unmark()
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
   * Whether the tools are live: `areToolsHere`, which is what every
   * mode combination in `docs/concepts/runtime-modes.md` means by "the
   * editor is active".
   *
   * Without this check a Test run still painted: Play sends the tools
   * away, yet a tap went straight through to the armed pencil, undoable
   * and broadcast to peers. Harmless while the chrome still showed the
   * armed tool; a trap once the wide run hides the editing pill
   * (REDESIGN § 4.6), because clicking the canvas is exactly what a
   * person does to give the keyboard-driven hero focus.
   *
   * A Live Run, the tools in a world that is alive, passes, which is
   * the edit-while-playing promise this keeps intact for the entry point
   * that will offer it.
   */
  private isEditingLive(): boolean {
    if (!this.scene) return false
    return areToolsHere(this.scene)
  }

  /** All else is driven by events. */
  public onUpdate(elapsedMs: number): void {
    // Somebody else may have ended what is held.
    if (!this.scene || !(this.drag.placementId || this.house.isOpen)) return
    const at = this.view.goOn(this.scene, elapsedMs)
    if (at) this.onDragMove(at)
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
  private applyClick(hit: TileHit & MapSpot): void {
    const scene = this.scene
    if (!scene) return
    // First, whatever tool is armed.
    if (answerWithTap(scene, this.events, hit.coords)) return
    // Whatever tool is taken: a right click offers "Move" with all of them.
    if (this.consumePendingMove(hit.coords)) {
      this.emitTileClicked(hit)
      return
    }
    if (this.house.isArmed) {
      this.house.tap(hit.coords)
      this.emitTileClicked(hit)
      return
    }
    const tool = activeTool(scene)

    if (tool === 'select') {
      this.building.end()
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
    const thing = TOOLS_TAKING_THINGS.includes(tool) ? this.thingMeantAt(hit) : null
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
      const hidden = tool === 'pencil' ? this.thingWithMenuAt(hit) : null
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

    const picked = thingToSelectAt(scene, { ...hit, isByFinger: true })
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
    const thing = this.thingWithMenuAt({ coords: at })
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
    const isHouse = this.markHouse(coords)
    const asked = { layerId, coords, spriteSetId, spriteId, screenPos, isHouse }
    this.events.emit(EngineEvent.GROUND_CONTEXT_REQUESTED, asked)
  }

  /** Select the thing and ask the host for its menu. */
  private openThingMenu({ id }: ObjectPlacement, coords: TilePoint, screenPos: TilePoint, held: boolean): void {
    this.selectPlacement(coords, id, true)
    this.events.emit(EngineEvent.PLACEMENT_CONTEXT_REQUESTED, { placementId: id, coords, screenPos, held })
  }

  private seenThingAt(spot: MapSpot): ObjectPlacement | null {
    return this.scene ? thingSeenAt(this.scene, spot) : null
  }

  /** The thing whose menu opens there: in a run also one that begins there and is elsewhere by now. */
  private thingWithMenuAt(spot: MapSpot): ObjectPlacement | null {
    const seen = this.seenThingAt(spot)
    if (seen || !this.scene || !isBuiltInRun(this.scene) || !areObjectsVisible(this.scene)) return seen
    const begins = thingToSelectAt(this.scene, spot)
    return begins && isLayerVisible(this.scene.mapResource, begins.layerId) ? begins : null
  }

  /**
   * The thing a tap of a tool means. The pencil paints below one that nobody
   * sees in the game: stairs have to come under a hidden door.
   */
  private thingMeantAt(spot: MapSpot): ObjectPlacement | null {
    const thing = this.tool === 'pencil' ? this.seenThingAt(spot) : this.thingWithMenuAt(spot)
    return thing && this.tool === 'pencil' && this.isHiddenThing(thing) ? null : thing
  }

  private isHiddenThing(thing: ObjectPlacement): boolean {
    const definition = resolvePlacementDefinition(thing, this.scene?.entityLibrary ?? [])
    return definition !== null && isUnseenInPlay(definition)
  }

  /** What is moved is where it begins: not one that walked off, where it is by now, and nothing that nobody sees. */
  private movableThingAt(spot: MapSpot): ObjectPlacement | null {
    const thing = this.seenThingAt(spot)
    const isPlacedHere = thing?.tileX === spot.coords.x && thing.tileY === spot.coords.y
    return isPlacedHere && !this.isLayerLocked(thing.layerId) ? thing : null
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
    const onCorner = this.isOnCorner(screenPos)
    const intent = this.beginDrag(source, pressed, { onCorner, onEdge: this.isOnEdge(screenPos) })
    const { scene } = this
    const world = intent === 'edge' && scene && worldUnder(scene, vec(screenPos.x, screenPos.y))
    if (world) this.edge.begin(scene, world)
    return intent
  }

  /** What a drag from `pressed` means, by pointer or by key. A thing or a frame is taken up here. */
  private beginDrag(
    source: DragSource,
    pressed: TileHit | null,
    { onCorner, onEdge }: { readonly onCorner: boolean; readonly onEdge: boolean },
  ): DragIntent {
    const scene = this.scene
    if (!scene || isTapSpokenFor(this.scene)) return 'pan'
    const tool = activeTool(scene)
    const layerId = activeLayerId(scene)
    const thing = pressed && this.movableThingAt(pressed)
    const onHouse = pressed !== null && this.isOnHouse(pressed)
    const building = this.pieceInHand('taken')?.building ?? null
    const intent = resolveDragIntent({
      editing: this.isEditingLive(),
      tool,
      source,
      framing: this.frame.isOpen,
      zones: this.zones.active,
      onThing: thing !== null,
      onHouse,
      onEdge,
      onCorner,
      building: building !== null,
      piece: this.pieceInHand('taken') !== null,
      blocked: this.zones.active ? !this.zones.canStroke(tool) : this.isLayerLocked(layerId),
    })
    if (intent === 'move') {
      SessionState.unset(scene, PendingPlacementMoveComponent)
      if (onHouse && pressed) return this.house.begin(pressed.coords) ? 'move' : 'spent'
      if (thing) this.drag.begin(thing)
    }
    if (intent === 'build') return this.beginBuilding(building, pressed, onCorner)
    // To look around is not to do something else.
    if (intent !== 'pan') this.building.end()
    if (intent !== 'frame' || this.frame.isOpen) return intent
    // Beside the map there is nothing to put a frame around.
    if (!pressed) return 'pan'
    this.house.unmark()
    this.frame.begin(pressed.coords)
    this.overlays.setHover(null)
    return intent
  }

  /** Pull a building from the tile that was pressed, or the corner of the one just built. */
  private beginBuilding(building: BuildingInHand | null, pressed: TileHit | null, onCorner: boolean): DragIntent {
    if (onCorner) return this.building.beginAgain() ? 'build' : 'spent'
    if (!this.scene || !building || !pressed) return 'pan'
    this.letGoOfThing()
    this.building.begin(this.scene, building, pressed.coords)
    return 'build'
  }

  private isOnCorner(screenPos: TilePoint): boolean {
    const world = this.scene?.engine && worldUnder(this.scene, vec(screenPos.x, screenPos.y))
    return !!world && this.building.isCornerAt(world)
  }

  /** The building as it is pulled, and then its frame, with the corner it can be pulled by once more. */
  private showBuilding(seen: SeenBuilding | null): void {
    const tileMap = this.scene && activeTileMap(this.scene)
    this.overlays.setFrame(seen?.area ?? null, { words: seen?.stamp ? undefined : [], knob: seen?.corner })
    const piece = seen?.stamp
    this.overlays.setHover(tileMap && piece ? { tileMap, coords: seen.area, piece } : null)
  }

  /** The marked house in its frame; held, where it would stand, and what makes room for it. */
  private showHouse(seen: SeenHouse | null): void {
    const tileMap = this.scene && activeTileMap(this.scene)
    const held = seen?.held
    this.overlays.setFrame(seen?.area ?? null, {
      isChosen: true,
      words: held?.words ?? [],
      keepsRowBelow: held?.exit?.isInward === false,
    })
    this.overlays.setHouse(held ?? null)
    const opacity = EDITOR_CONSTANTS.MOVED_PREVIEW_OPACITY
    this.overlays.setHover(tileMap && held && seen ? { tileMap, coords: seen.area, piece: held.stamp, opacity } : null)
    if (this.house.isOpen) this.setGrip('closed')
    else if (this.grip === 'closed') this.setGrip('none')
  }

  private isOnHouse({ coords }: TileHit): boolean {
    return this.tool === 'select' && !this.zones.active && this.house.covers(coords)
  }

  /** Mark the house at a tile in the place of a thing; `false` where none is. */
  private markHouse(coords: TilePoint): boolean {
    if (!this.scene || this.tool !== 'select' || this.zones.active || !this.house.mark(this.scene, coords)) return false
    if (this.selectedId) this.selectPlacement(coords, null, true)
    return true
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
    const intent = this.beginDrag('mouse', hit, { onCorner: this.building.isCornerTile(at), onEdge: false })
    this.setDragIntent(intent)
    if (intent === 'stroke' && hit) this.beginStroke({ x: 0, y: 0 }, [hit])
  }

  private reachByKey(at: TilePoint): void {
    const hit = this.hitAt(at)
    this.hoverHit(hit)
    if (this.frame.isOpen) this.frame.reach(at)
    else if (this.drag.placementId) this.drag.reach(at)
    else if (this.building.isOpen) this.building.reach(at)
    else if (this.house.isOpen) {
      this.house.reach(at)
      if (this.scene && this.house.area) this.view.show(this.scene, this.house.area)
    } else if (hit) this.stroke.paint([hit])
  }

  private finishByKey(): void {
    this.setDragIntent('pan')
    this.stroke.commit()
    this.takeFrame()
    this.dropThing()
    this.building.finish()
    this.house.finish()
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
    if (this.scene && stamp?.building) this.building.tap(this.scene, stamp.building, hit.coords)
    else if (this.scene && stamp) this.tools.layPiece(this.scene, hit, stamp)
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
   * {@link thingToSelectAt} to `SelectedPlacementsComponent` on
   * the session-singleton (the highlight system reacts via its own
   * subscription) and emits {@link EngineEvent.PLACEMENT_SELECTED} for
   * the host UI to mirror in the inspector. An empty-tile click clears
   * the selection, and so does one on a hero; of a friend's the host is told. A house is marked
   * where no thing is in the way, or by a second click on the thing.
   */
  private applySelect(hit: TileHit & MapSpot): void {
    if (!this.scene) return
    const picked = thingToSelectAt(this.scene, hit)
    const hero = friendSeenAt(this.scene, hit)
    const mayBeHouse = !hero && (!picked || picked.id === this.selectedId)
    if (mayBeHouse && this.markHouse(hit.coords)) return
    this.house.unmark()
    this.selectPlacement(hit.coords, picked?.id ?? null)
    if (hero) this.events.emit(EngineEvent.FRIENDS_HERO_TAPPED, hero)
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
