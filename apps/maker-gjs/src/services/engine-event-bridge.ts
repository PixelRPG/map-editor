import type {
  Command,
  EngineEvent,
  EngineEventMap,
  FlagValue,
  FollowedHero,
  FriendsWork,
  LayerData,
  LayerPlane,
  SideChange,
  WayTap,
} from '@pixelrpg/engine'
import type { EngineController } from './engine-controller.ts'
import type { PickedTile } from './hand-on-map.ts'
import type { HouseMoves } from './house-moves.ts'

/** A tile somebody wants the menu of. */
export type AskedGround = EngineEventMap[EngineEvent.GROUND_CONTEXT_REQUESTED]

/** Whether a command is a part of a longer step, or was done before. */
export type CommandPart = Pick<EngineEventMap[EngineEvent.COMMAND_EXECUTED], 'partOf' | 'redo'>

/** Where each engine event lands in the window's UI. */
export interface EngineEventBridgeContext {
  showToast(message: string): void
  /** The person tapped a tile of the map with whatever tool is taken. */
  tileTapped(): void
  /** What is done for a house that somebody marks. */
  readonly houses: Pick<
    HouseMoves,
    'buildingsWanted' | 'copied' | 'deleted' | 'held' | 'marked' | 'moved' | 'neededWanted' | 'roomWanted' | 'stays'
  >
  /** Mirror engine-driven zoom (scroll-wheel, Ctrl+= etc.) into the OSD label. */
  setZoom(zoom: number): void
  /** The `12, 7`-style tile readout next to the zoom buttons. */
  setCursorTile(tileX: number | null, tileY: number | null): void
  setHistoryEnabled(canUndo: boolean, canRedo: boolean): void
  /**
   * Adopt an eyedropper pick: route the global tile id back through the
   * palette so highlight + context chip + `ActiveTileComponent` stay in
   * lock-step, then arm the pencil for a Tiled-style "pick → paint".
   *
   * `terrainId` is set when the cell was laid by a terrain brush. The
   * engine reports both and the host decides (TERRAIN.md § 7.1): picking
   * grass that a brush drew should hand back the BRUSH, because the one
   * sprite under the finger is an edge piece — painting with it alone is
   * never what the person meant.
   */
  adoptPickedTile(picked: PickedTile): void
  /** A frame was drawn on the map: arm what was in it as `adoptPickedTile` arms one tile. */
  adoptPiece(taken: EngineEventMap[EngineEvent.PIECE_TAKEN]): void
  /** Give the map these sheets now: the piece that needs them is laid when this returns. */
  bringSheets(mapId: string, spriteSetIds: readonly string[]): void
  /** The layer to make for something that belongs at a height the map has no layer for. */
  layerFor(wanted: { mapId: string; plane: LayerPlane }): LayerData | null
  /** A piece was laid; say what of it could not go where it was taken from. */
  pieceLaid(laid: EngineEventMap[EngineEvent.PIECE_LAID]): void
  /** The eraser went over a thing, which stays: say so and offer to delete it. */
  thingNotErased(placementId: string): void
  /** Somebody who builds in a run tapped on the hero of a friend, or the camera goes along with one. */
  friendsHeroTapped(friend: EngineEventMap[EngineEvent.FRIENDS_HERO_TAPPED]): void
  heroFollowed(hero: FollowedHero | null): void
  /** An edge of the open map was dragged. */
  mapEdgeDragged(change: SideChange): void
  /**
   * Mirror a canvas selection into the inspector's Selected page. A hit
   * also reveals the inspector (project-wide policy in
   * `docs/concepts/responsive-chrome.md`); an empty-tile click leaves it
   * alone, since there is nothing to show.
   */
  selectPlacement(placementId: string | null, quiet: boolean): void
  /** Nothing is selected any more: a removed thing was, maybe by a friend or an undo. */
  selectionEmptied(): void
  /** Something is selected, maybe not by a tap: after a run and after "Find" the app does it. */
  selectionMade(): void
  /**
   * Open the placement context menu at a canvas position (widget-local
   * pixels), after a long press. The selection the menu acts on is
   * already set by the preceding `selectPlacement`.
   */
  requestPlacementContext(screenX: number, screenY: number): void
  /** Open the menu of what lies on the ground at a cell. */
  requestGroundContext(asked: AskedGround): void
  /**
   * A one-shot move resolved. `moved: false` means the guard chain
   * refused it (padlocked layer, off-map tile, same tile) — the arming
   * is spent either way, so the user has to be told rather than left
   * tapping.
   */
  placementMoved(placementId: string, moved: boolean): void
  /** A tap set a stop of the round that is being drawn, or took one away; not `done` when its layer is locked. */
  roundStopTapped(placementId: string, done: boolean): void
  /** A tap while the way of a walk is drawn. */
  wayTapped(askId: string, did: WayTap): void
  /**
   * A tap answered § 6.2's pick mode: `coords` on `targetMapId` is
   * where whoever asked as `askId` goes. The window hands it to
   * `ArrivalFlow`, which knows who that was and owns the way back.
   */
  arrivalPicked(request: { askId: string; targetMapId: string; coords: { x: number; y: number } }): void
  setLayerFlag(layerId: string, flag: 'visible' | 'locked', value: boolean): void
  /** Re-read the active map's layer list into the Layers page (add / reorder / change of plane, any path). */
  refreshLayers(): void
  /** The map was edited, on any path: it has to reach its file. */
  mapEdited(mapId: string): void
  /** A command was done here; `origin` names who did it if not the person. */
  commandDone(mapId: string, command: Command, origin: string | undefined, how: CommandPart): void
  /** The hero of the running game set off a thing of the map. */
  thingSetOff(placementId: string): void
  /** Things were placed, changed or removed: read their names again. */
  placementsChanged(placementId: string, byPeer: boolean): void
  /** An undo left what a friend had worked on; this one was over when that turned out. */
  friendsWorkKept(work: FriendsWork): void
  /** The story of the run is told to its end. */
  endingReached(): void
  /** The same, at once: before the screen lets go of a thing that is gone. `null`: it can be any of them. */
  thingTouched(placementId: string | null, byPeer: boolean): void
  /** What the tools draw changed: the Zones page and the brush chip follow. */
  activeZoneChanged(): void
  /**
   * The engine is now showing a different map than the window thinks.
   * Only a mid-run teleport gets here — every other map switch starts
   * in the window, which has already told the engine.
   */
  mapLoaded(mapId: string): void
  /**
   * The person touched the canvas themselves. The window stops
   * following whoever it was following — taking the wheel back is how
   * you leave a mode you never explicitly entered the way out of.
   */
  pointerInput(): void
  /** A chest or pickup of the running game had no item to give. The window says so to the author. */
  itemMissing(): void
  /** An edit was not done, because friends play on and it is none of the ground. The window says so. */
  editWaits(): void
  /** Friends who play get that picture or sound in the next game. The window says so. */
  waitsForNextRun(what: 'picture' | 'sound' | 'map'): void
  /** A door of the running game leads nowhere yet. The window says so to the author. */
  targetMissing(): void
  /** The player spoke to somebody of the running game who has no words yet. The window says so to the author. */
  wordsMissing(): void
  /** The hero cannot go where the player wants. The window looks whether the author should know why. */
  wayBlocked(where: EngineEventMap[EngineEvent.WAY_BLOCKED]): void
  /** The in-game text box closed. */
  dialogueClosed(): void
  /**
   * Run `then` once GTK has drawn the frame it is in. The engine steps inside
   * the canvas's `render`, where a widget that becomes visible would be
   * drawn before it was laid out.
   */
  afterFrame(then: () => void): void
  /** The player quit from the pause menu: end the run as Stop does. */
  quitRequested(): void
  /** A flag changed during a run — the shared live state re-reads. */
  flagSet(flag: string, value: FlagValue, placementId?: string): void
  /** A bag, purse or slot changed during a run — the shared live state re-reads. */
  heldChanged(): void
  /** The slots of the run were read again — the shared live state re-reads. */
  savesChanged(): void
}

/**
 * Forward the {@link EngineController}'s events into the window's UI.
 *
 * Runtime event-script effects fire in runtime mode only. What the player got the game says
 * itself (`GainNewsSystem`), so it is no toast here; sound is the engine's `audio` system, not the window's. `flag-set` has no toast: the Game memory panel shows the
 * value live. `show-text` is not among them: the engine draws its own
 * in-game text box.
 */
export function wireEngineEvents(engine: EngineController, ctx: EngineEventBridgeContext): void {
  engine.on('zoom-changed', (zoom) => ctx.setZoom(zoom))
  engine.on('pointer-tile-changed', ({ tileX, tileY }) => ctx.setCursorTile(tileX, tileY))
  // Out of the engine's own frame: the answer may open a panel.
  engine.on('tile-clicked', () => ctx.afterFrame(() => ctx.tileTapped()))
  engine.on('undo-changed', ({ canUndo, canRedo }) => ctx.setHistoryEnabled(canUndo, canRedo))
  engine.on('tile-picked', (picked) => ctx.adoptPickedTile(picked))
  engine.on('piece-taken', (taken) => ctx.afterFrame(() => ctx.adoptPiece(taken)))
  engine.on('piece-sheets-wanted', ({ mapId, spriteSetIds }) => ctx.bringSheets(mapId, spriteSetIds))
  engine.on('layer-wanted', ({ use, ...wanted }) => {
    const layer = ctx.layerFor(wanted)
    if (layer) use(layer)
  })
  engine.on('piece-laid', (laid) => ctx.afterFrame(() => ctx.pieceLaid(laid)))
  engine.on('map-edge-dragged', ({ change }) => ctx.afterFrame(() => ctx.mapEdgeDragged(change)))
  engine.on('thing-not-erased', ({ placementId }) => ctx.afterFrame(() => ctx.thingNotErased(placementId)))
  engine.on('house-marked', ({ isMarked }) => ctx.afterFrame(() => ctx.houses.marked(isMarked)))
  engine.on('house-stays', () => ctx.afterFrame(() => ctx.houses.stays()))
  engine.on('house-copied', ({ things }) => ctx.afterFrame(() => ctx.houses.copied(things)))
  engine.on('house-deleted', (gone) => ctx.afterFrame(() => ctx.houses.deleted(gone)))
  engine.on('house-moved', (moved) => ctx.afterFrame(() => ctx.houses.moved(moved)))
  engine.on('house-room-wanted', (wanted) => {
    // Answered at once: the engine draws with the answer.
    ctx.houses.roomWanted(wanted)
    ctx.afterFrame(() => ctx.houses.held())
  })
  engine.on('needed-things-wanted', (wanted) => ctx.houses.neededWanted(wanted))
  engine.on('sheet-buildings-wanted', (wanted) => ctx.houses.buildingsWanted(wanted))
  engine.on('friends-hero-tapped', (friend) => ctx.afterFrame(() => ctx.friendsHeroTapped(friend)))
  engine.on('hero-followed', ({ hero }) => ctx.afterFrame(() => ctx.heroFollowed(hero)))
  engine.on('placement-selected', ({ placementId, quiet }) => ctx.selectPlacement(placementId, quiet))
  // A removal by tap, key, undo or a friend all end here; no event names it.
  engine.on('selection-changed', (ids) => {
    ctx.afterFrame(() => (ids.length === 0 ? ctx.selectionEmptied() : ctx.selectionMade()))
  })
  engine.on('placement-context', ({ screenPos, held }) => {
    const open = () => ctx.requestPlacementContext(screenPos.x, screenPos.y)
    // Under a finger at once: a menu that opens later keeps the canvas from
    // hearing that the finger lifts, and every press after it goes nowhere.
    if (held) open()
    else ctx.afterFrame(open)
  })
  engine.on('ground-context', (asked) => ctx.afterFrame(() => ctx.requestGroundContext(asked)))
  // These come from a tap the engine reads while it draws a frame, and
  // the window answers by showing or hiding widgets, which GTK cannot take then.
  engine.on('placement-moved', ({ placementId, moved }) => ctx.afterFrame(() => ctx.placementMoved(placementId, moved)))
  engine.on('round-stop-tapped', ({ placementId, done }) =>
    ctx.afterFrame(() => ctx.roundStopTapped(placementId, done)),
  )
  engine.on('way-tapped', ({ askId, did }) => ctx.afterFrame(() => ctx.wayTapped(askId, did)))
  engine.on('arrival-picked', (request) => ctx.afterFrame(() => ctx.arrivalPicked(request)))
  engine.on('layer-flag-changed', ({ layerId, flag, value }) => ctx.setLayerFlag(layerId, flag, value))
  engine.on('layer-list-changed', () => ctx.refreshLayers())
  engine.on('map-edited', ({ mapId }) => ctx.mapEdited(mapId))
  engine.on('command-executed', ({ mapId, command, origin, partOf, redo }) =>
    ctx.commandDone(mapId, command, origin, { partOf, redo }),
  )
  engine.on('active-zone-changed', () => ctx.activeZoneChanged())
  engine.on('placements-changed', ({ placementId, byPeer, isWhole }) => {
    ctx.thingTouched(isWhole ? null : placementId, byPeer)
    ctx.afterFrame(() => ctx.placementsChanged(placementId, byPeer))
  })
  engine.on('friends-work-kept', ({ work }) => ctx.afterFrame(() => ctx.friendsWorkKept(work)))
  engine.on('ending-reached', () => ctx.endingReached())
  engine.on('map-loaded', ({ mapId }) => ctx.mapLoaded(mapId))
  engine.on('item-missing', () => ctx.itemMissing())
  engine.on('edit-waits', () => {
    // A name that was typed or an eye that was tapped is not true.
    ctx.refreshLayers()
    ctx.activeZoneChanged()
    ctx.editWaits()
  })
  engine.on('waits-for-next-run', ({ what }) => ctx.waitsForNextRun(what))
  engine.on('target-missing', () => ctx.targetMissing())
  engine.on('words-missing', () => ctx.wordsMissing())
  engine.on('way-blocked', (where) => ctx.wayBlocked(where))
  engine.on('equipment-changed', () => ctx.heldChanged())
  engine.on('inventory-changed', () => ctx.heldChanged())
  engine.on('gold-changed', () => ctx.heldChanged())
  engine.on('people-changed', () => ctx.heldChanged())
  engine.on('flag-set', ({ flag, value, thing }) => ctx.flagSet(flag, value, thing))
  engine.on('thing-triggered', ({ placementId }) => ctx.thingSetOff(placementId))
  engine.on('dialogue-closed', () => ctx.dialogueClosed())
  engine.on('quit-requested', () => ctx.afterFrame(() => ctx.quitRequested()))
  engine.on('save-slots-read', () => ctx.savesChanged())
  engine.on('pointer-input', () => ctx.pointerInput())
}
