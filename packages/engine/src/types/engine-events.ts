import type { SceneChoice } from '../components/action-run.component.ts'
import type { BodyName } from './body-name.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import type { WaterEnd } from '../services/into-water.ts'
import type { FriendsWork } from '../services/friends-work.ts'
import type { SaveLoadFailure, SavePlace } from '../services/save-load.ts'
import type { PixelRect, SideChange } from '../services/map-bounds.ts'
import type { SaveFailure } from '../services/save-refusal.ts'
import type { SaveHeader, SaveReplace, SaveSlotId } from '../services/save-store.ts'
import type { Command, CommandDirection } from '../commands/types.ts'
import type { NamedBuilding } from '../resource/sheet-building.ts'
import type { TileStamp } from '../resource/tile-stamp.ts'
import type { HouseOnMap, HouseWay } from '../services/move-house.ts'
import type { Facing, LayerData, LayerPlane, MapMood, MapMusic, ObjectPlacement, SlotId } from './data/index.ts'
import type { ResolvedUiSkin } from '../services/ui-skin.ts'
import type { EngineStatus } from './engine-status.ts'
import type { ProjectLoadOptions } from './project-options.ts'
import type { HandedWay, LeftThingsNews } from './left-things.ts'
import type { HeadSign } from './data/ActionData.ts'
import type { SpriteRef } from './MenuPage.ts'
import type { AskedBy } from './data/Condition.ts'
import type { LocalizedText } from './data/LocalizedText.ts'

/** A friend who plays while somebody builds, and whom the camera goes along with. */
export interface FollowedHero {
  readonly playerId: string
  /** Absent: they have not said one. */
  readonly name?: string
  /** Whether they are on the map on the screen. */
  readonly isHere: boolean
}

/**
 * Who a map in pick mode is collecting an arrival tile for — see
 * `PendingArrivalPickComponent`. The host's own name for one question: a
 * door or a teleport action asked it, and that one may be on no map at all.
 */
export interface ArrivalPickRequest {
  askId: string
}

/**
 * What somebody can want of a marked house: the next tap says where it or a copy of it goes, or it goes from the map.
 * `leave` gives up what a tap is waited for, or takes the mark off.
 */
export type HouseVerb = 'move' | 'copy' | 'delete' | 'leave'

/**
 * Engine event names emitted via the engine's EventEmitter.
 */
export enum EngineEvent {
  STATUS_CHANGED = 'status-changed',
  PROJECT_LOADED = 'project-loaded',
  MAP_LOADED = 'map-loaded',
  ERROR = 'error',
  TILE_CLICKED = 'tile-clicked',
  TILE_HOVERED = 'tile-hovered',
  TILE_PLACED = 'tile-placed',
  TILE_PICKED = 'tile-picked',
  PIECE_TAKEN = 'piece-taken',
  PIECE_SHEETS_WANTED = 'piece-sheets-wanted',
  PIECE_LAID = 'piece-laid',
  LAYER_WANTED = 'layer-wanted',
  STEP_BACK_WANTED = 'step-back-wanted',
  THING_NOT_ERASED = 'thing-not-erased',
  FRIENDS_HERO_TAPPED = 'friends-hero-tapped',
  HERO_FOLLOWED = 'hero-followed',
  MAP_EDGE_DRAGGED = 'map-edge-dragged',
  HOUSE_MARKED = 'house-marked',
  HOUSE_ASKED = 'house-asked',
  HOUSE_ROOM_WANTED = 'house-room-wanted',
  NEEDED_THINGS_WANTED = 'needed-things-wanted',
  HOUSE_MOVED = 'house-moved',
  HOUSE_COPIED = 'house-copied',
  HOUSE_DELETED = 'house-deleted',
  HOUSE_STAYS = 'house-stays',
  SHEET_BUILDINGS_WANTED = 'sheet-buildings-wanted',
  PLACEMENT_SELECTED = 'placement-selected',
  PLACEMENT_CONTEXT_REQUESTED = 'placement-context-requested',
  GROUND_CONTEXT_REQUESTED = 'ground-context-requested',
  PLACEMENT_MOVE_REQUESTED = 'placement-move-requested',
  PLACEMENT_PUT_BACK_REQUESTED = 'placement-put-back-requested',
  PLACEMENT_GRIP_CHANGED = 'placement-grip-changed',
  FRIEND_MOVED = 'friend-moved',
  MAP_CURSOR_KEY = 'map-cursor-key',
  ARRIVAL_PICK_REQUESTED = 'arrival-pick-requested',
  ROUND_STOP_REQUESTED = 'round-stop-requested',
  WAY_TILE_REQUESTED = 'way-tile-requested',
  PLAYER_TILE_CHANGED = 'player-tile-changed',
  PLAYER_FACING_CHANGED = 'player-facing-changed',
  PLAYER_ARRIVED = 'player-arrived',
  PLAYER_BACK = 'player-back',
  TILE_LET_GO = 'tile-let-go',
  EVERYBODY_WANTED = 'everybody-wanted',
  PLAYER_ACTION_PRESSED = 'player-action-pressed',
  FREE_GAMEPAD_PRESSED = 'free-gamepad-pressed',
  NPC_TILE_CHANGED = 'npc-tile-changed',
  MOVE_ROUTE_FINISHED = 'move-route-finished',
  FRIEND_JOIN_REQUESTED = 'friend-join-requested',
  FRIEND_LEAVE_REQUESTED = 'friend-leave-requested',
  TALK_FINISHED = 'talk-finished',
  QUESTION_ANSWERED = 'question-answered',
  /** What follows a thing's list must not happen: the list ended at a `stop`, or never began. A door stays shut. */
  LIST_HALTED = 'list-halted',
  TRIGGER_FIRED = 'trigger-fired',
  WALKED_ONTO_TILE = 'walked-onto-tile',
  TELEPORT_REQUESTED = 'teleport-requested',
  TARGET_MISSING = 'target-missing',
  WORDS_MISSING = 'words-missing',
  WAY_BLOCKED = 'way-blocked',
  ITEM_PICKED_UP = 'item-picked-up',
  ITEM_TAKEN = 'item-taken',
  ITEM_MISSING = 'item-missing',
  THING_REMOVED = 'thing-removed',
  THING_THROWN = 'thing-thrown',
  THING_SPLASHED = 'thing-splashed',
  THING_HIT = 'thing-hit',
  THING_BROKE = 'thing-broke',
  GOLD_CHANGE_REQUESTED = 'gold-change-requested',
  HEAL_REQUESTED = 'heal-requested',
  INVENTORY_CHANGED = 'inventory-changed',
  ITEMS_RENEWED = 'items-renewed',
  THINGS_CHANGED_HANDS = 'things-changed-hands',
  WAY_OPENED = 'way-opened',
  GOLD_CHANGED = 'gold-changed',
  EQUIP_REQUESTED = 'equip-requested',
  UNEQUIP_REQUESTED = 'unequip-requested',
  EQUIPMENT_CHANGED = 'equipment-changed',
  DAMAGE_DEALT = 'damage-dealt',
  ENTITY_DEFEATED = 'entity-defeated',
  EXPERIENCE_GAINED = 'experience-gained',
  LEVEL_UP = 'level-up',
  SHOW_TEXT_REQUESTED = 'show-text-requested',
  TEXT_READ = 'text-read',
  DIALOGUE_CLOSED = 'dialogue-closed',
  DIALOGUE_DISMISS_REQUESTED = 'dialogue-dismiss-requested',
  SKIP_REQUESTED = 'skip-requested',
  SCENE_END_REQUESTED = 'scene-end-requested',
  FRAME_SKIPPED = 'frame-skipped',
  ASK_REQUESTED = 'ask-requested',
  ANSWER_PICKED = 'answer-picked',
  ASK_ANSWERED = 'ask-answered',
  ASK_LEAVE_REQUESTED = 'ask-leave-requested',
  MENU_OPENED = 'menu-opened',
  MENU_ROW_PICKED = 'menu-row-picked',
  MENU_CLOSED = 'menu-closed',
  MENU_REQUESTED = 'menu-requested',
  MENU_LEAVE_REQUESTED = 'menu-leave-requested',
  COMPANY_WANTED = 'company-wanted',
  QUIT_REQUESTED = 'quit-requested',
  FULL_SCREEN_REQUESTED = 'full-screen-requested',
  PLAYER_OPTIONS_CHANGED = 'player-options-changed',
  GRAPHICS_LOST = 'graphics-lost',
  GRAPHICS_RESTORED = 'graphics-restored',
  GAME_OVER = 'game-over',
  ENDING_REACHED = 'ending-reached',
  TITLE_REQUESTED = 'title-requested',
  NEW_GAME_REQUESTED = 'new-game-requested',
  LOAD_REQUESTED = 'load-requested',
  SAVE_REQUESTED = 'save-requested',
  SAVE_POINT_REACHED = 'save-point-reached',
  PLAYER_LEAVES = 'player-leaves',
  TASK_DONE = 'task-done',
  SAVE_WRITTEN = 'save-written',
  SAVE_FAILED = 'save-failed',
  SAVE_SLOTS_READ = 'save-slots-read',
  BAG_ROW_PICKED = 'bag-row-picked',
  SAVE_LOADED = 'save-loaded',
  SAVE_LOAD_FAILED = 'save-load-failed',
  FLAG_SET = 'flag-set',
  COUNTER_CHANGED = 'counter-changed',
  PLAY_SFX_REQUESTED = 'play-sfx-requested',
  SIGN_REQUESTED = 'sign-requested',
  TRACE_REQUESTED = 'trace-requested',
  MUSIC_CHANGE_REQUESTED = 'music-change-requested',
  MOOD_CHANGE_REQUESTED = 'mood-change-requested',
  MAP_AIR_CHANGED = 'map-air-changed',
  MAP_BUILT = 'map-built',
  SOUNDS_CHANGED = 'sounds-changed',
  ATTACK_SWUNG = 'attack-swung',
  POINTER_TAP = 'pointer-tap',
  POINTER_RIGHT_TAP = 'pointer-right-tap',
  POINTER_LONG_PRESS = 'pointer-long-press',
  POINTER_DRAG_START = 'pointer-drag-start',
  POINTER_DRAG_MOVE = 'pointer-drag-move',
  POINTER_DRAG_END = 'pointer-drag-end',
  COMMAND_EXECUTED = 'command-executed',
  COMMAND_REVERTED = 'command-reverted',
  EDITS_SETTLED = 'edits-settled',
  EDIT_WAITS = 'edit-waits',
  WAITS_FOR_NEXT_RUN = 'waits-for-next-run',
  REMOTE_COMMAND_APPLIED = 'remote-command-applied',
  LAYER_FLAG_CHANGED = 'layer-flag-changed',
  LAYER_LIST_CHANGED = 'layer-list-changed',
  PLACEMENTS_CHANGED = 'placements-changed',
  FRIENDS_WORK_KEPT = 'friends-work-kept',
  UI_SKIN_CHANGED = 'ui-skin-changed',
}

/**
 * Why a move route is over: every step was taken, its time ran out, the run
 * was stopped, the map was left, the actor is gone, or another route took
 * the actor over.
 */
export type MoveRouteEnd = 'completed' | 'time-limit' | 'stopped' | 'map-changed' | 'despawned' | 'replaced'

/** What a drag is made with. `'held'` is a finger that rested before it moved. */
export type DragSource = 'mouse' | 'middle' | 'right' | 'finger' | 'held'

/** `'open'`: the mouse is over a thing it can move; `'closed'`: it is moving one. */
export type PlacementGrip = 'none' | 'open' | 'closed'

/**
 * What the keys ask of the tile cursor. `view` is the part of the map one sees,
 * in world pixels. `held` is Shift: a mouse button that stays down until `let-go`.
 */
export type MapCursorKey =
  | { readonly kind: 'show'; readonly view: PixelRect }
  | { readonly kind: 'press'; readonly view: PixelRect }
  | { readonly kind: 'menu'; readonly view: PixelRect }
  | {
      readonly kind: 'step'
      readonly dx: number
      readonly dy: number
      readonly held: boolean
      readonly view: PixelRect
    }
  | { readonly kind: 'let-go' }
  | { readonly kind: 'hide' }

/** {@link MapCursorKey} as a host asks for it: the engine knows the view itself. */
export type MapCursorAsk = DistributiveOmit<MapCursorKey, 'view'>

type DistributiveOmit<T, K extends string> = T extends unknown ? Omit<T, K> : never

export interface EngineEventMap {
  [EngineEvent.STATUS_CHANGED]: { status: EngineStatus }
  [EngineEvent.PROJECT_LOADED]: { projectPath: string; options?: ProjectLoadOptions }
  [EngineEvent.MAP_LOADED]: { mapId: string }
  [EngineEvent.ERROR]: { message: string; cause?: Error }
  [EngineEvent.TILE_CLICKED]: { coords: { x: number; y: number }; tileMapId: string }
  [EngineEvent.TILE_HOVERED]: { coords: { x: number; y: number } | null; tileMapId: string }
  [EngineEvent.TILE_PLACED]: { coords: { x: number; y: number }; tileId: number; layerId: string }
  /**
   * Emitted by `TileEditorSystem` when the user clicks a tile with
   * the eyedropper tool active. Carries enough info for the host to
   * (a) push the picked sprite into `ActiveTileComponent` via its
   * existing local→global flow and (b) optionally auto-switch back
   * to a paint tool. Engine deliberately does NOT mutate
   * `ActiveTileComponent` / `ActiveToolComponent` itself — the host
   * owns the tile-palette UI sync (highlight + context chip
   * preview) so it has to drive the write.
   *
   * `globalTileId` is provided for hosts that don't track the sheet's
   * `firstGid` themselves; `spriteSetId` + `localSpriteId` for hosts
   * that need to detect a sheet switch.
   *
   * `terrainId` names the terrain the sampled sprite belongs to, when
   * it belongs to one — picking a piece of path should hand back the
   * Path BRUSH, not the one corner tile that happened to be there
   * (TERRAIN.md §6.2). It stays a report, like the rest of this
   * payload: the host decides whether to arm the terrain or the exact
   * tile, which is how the long press keeps meaning "that tile, not
   * its brush".
   */
  [EngineEvent.TILE_PICKED]: {
    coords: { x: number; y: number }
    layerId: string
    spriteSetId: string
    localSpriteId: number
    globalTileId: number
    terrainId?: string
  }
  /**
   * A frame drawn on the map has a piece of it in it. Like
   * {@link EngineEvent.TILE_PICKED} it only reports: the host arms the stamp.
   * `things` counts the signs, doors and people in it; `atLimit` says that the frame ended before the pointer did.
   */
  [EngineEvent.PIECE_TAKEN]: { stamp: TileStamp | null; things: number; atLimit: boolean }
  /** An edge of the map was let go somewhere else. It only reports: the host asks what may go and changes the size. */
  [EngineEvent.MAP_EDGE_DRAGGED]: { change: SideChange }
  /**
   * A piece is about to be laid on a map that does not have these sheets. A
   * host that can gives them to the map before it returns.
   */
  [EngineEvent.PIECE_SHEETS_WANTED]: { mapId: string; spriteSetIds: string[] }
  /**
   * What laying a piece could not do: `closed` means a part was left out
   * because its layer is locked or hidden, `sheetGone` that nothing was laid
   * because the project has a picture sheet of the piece no more. Mostly all is well.
   */
  [EngineEvent.PIECE_LAID]: { mapId: string; closed: boolean; sheetGone: boolean }
  /**
   * Something is about to be laid on a height this map has no layer for. A host
   * that names layers in the language of the app calls `use` before it returns.
   */
  [EngineEvent.LAYER_WANTED]: { mapId: string; plane: LayerPlane; use: (layer: LayerData) => void }
  /**
   * A tool of the map would change what it just made: undo `command` if it is still the newest step. `done` is called
   * before it returns, and not at all where the step stays.
   */
  [EngineEvent.STEP_BACK_WANTED]: { command: Command; done: () => void }
  /** A house or a tree of several tiles was marked with the select tool, or none is any more. */
  [EngineEvent.HOUSE_MARKED]: { isMarked: boolean }
  /** Somebody wants something of the marked house; see `Engine.askOfHouse`. `done` is called before it returns where something comes of it. */
  [EngineEvent.HOUSE_ASKED]: { verb: HouseVerb; done: () => void }
  /**
   * A house is held over another place. `gone` are the pictures that would make room for it, one tile of each, and `doors` what leads
   * somewhere and would go with them. A host that knows their names calls `use` before it returns, with the same said longer and
   * shorter: the first that fits is shown.
   */
  [EngineEvent.HOUSE_ROOM_WANTED]: {
    gone: readonly SpriteRef[]
    doors: readonly ObjectPlacement[]
    use: (words: readonly string[]) => void
  }
  /**
   * Houses may go from this map with what is on them. The host calls `use` before it returns, with the ids of all things
   * something else in the game is about: a scene, a task, a door elsewhere. They stay.
   */
  [EngineEvent.NEEDED_THINGS_WANTED]: { use: (ids: ReadonlySet<string>) => void }
  /**
   * Somebody moved a house on this map by hand, in `step`. What leads to it or looks at it, here and on other
   * maps, is where it was: that is the host's, and goes with the step.
   */
  [EngineEvent.HOUSE_MOVED]: { step: Command; way: HouseWay }
  /** A copy of a house was laid on this map. `things` came with it: their ids are new, and a door leads where the first one does. */
  [EngineEvent.HOUSE_COPIED]: { things: readonly ObjectPlacement[] }
  /** A house was deleted from this map, in the newest step. `doors` are those of the things that went with it that lead somewhere. */
  [EngineEvent.HOUSE_DELETED]: { house: HouseOnMap; doors: readonly ObjectPlacement[] }
  /** A house stays as it is: a part of it is on a layer that is locked or hidden. */
  [EngineEvent.HOUSE_STAYS]: Record<string, never>
  /** Which buildings are in a sheet, where the host knows of more than the sheet says itself. It calls `use` before it returns. */
  [EngineEvent.SHEET_BUILDINGS_WANTED]: { spriteSetId: string; use: (buildings: readonly NamedBuilding[]) => void }
  /** The eraser went over a thing, which stays: it takes tiles. Once per stroke, for the first one it met. */
  [EngineEvent.THING_NOT_ERASED]: { placementId: string }
  /** Whoever builds in a run tapped on the hero of somebody at another device. No `name`: they have not said one. */
  [EngineEvent.FRIENDS_HERO_TAPPED]: { playerId: string; name?: string }
  /** The camera goes along with a hero, has lost them through a door or has them again; `null` once it is over. */
  [EngineEvent.HERO_FOLLOWED]: { hero: FollowedHero | null }
  /**
   * Emitted by `TileEditorSystem` when the user clicks the canvas
   * with the `'select'` tool active. `placementId` is the stable id
   * of the picked object (matching `ObjectPlacement.id`) or `null`
   * when the click landed on empty tile space — the host treats
   * `null` as "clear the inspector selection". The component-side
   * selection state (`SelectedPlacementsComponent`) is mutated
   * directly by the system; this event is purely for UI sync (the
   * host fills its Selected page from it, the engine itself doesn't
   * surface inspector state). `quiet` when the thing was moved or gets a
   * menu: a panel that opened now would shift the map under the pointer.
   */
  [EngineEvent.PLACEMENT_SELECTED]: {
    quiet: boolean
    placementId: string | null
    coords: { x: number; y: number }
  }
  /**
   * Emitted by `TileEditorSystem` when a long press
   * ({@link EngineEvent.POINTER_LONG_PRESS}) or a right click
   * ({@link EngineEvent.POINTER_RIGHT_TAP}) landed on an object
   * placement. The system has
   * already made that placement the selection (and emitted
   * {@link EngineEvent.PLACEMENT_SELECTED}); this event is the separate
   * "and now open a context menu for it" request, so a host without a
   * context menu simply selects and nothing else happens.
   *
   * `screenPos` is the press position in canvas coordinates — the host
   * needs it to point the popover at the finger, which it cannot derive
   * from `coords` without knowing the camera transform.
   */
  [EngineEvent.PLACEMENT_CONTEXT_REQUESTED]: {
    /** A finger holds the thing and is still down; `false` for a right click. */
    held: boolean
    placementId: string
    coords: { x: number; y: number }
    screenPos: { x: number; y: number }
  }
  /**
   * As {@link EngineEvent.PLACEMENT_CONTEXT_REQUESTED}, on a cell where no thing is seen: the topmost
   * picture somebody sees there, on a layer that is not locked. A finger that held the cell has left it.
   */
  [EngineEvent.GROUND_CONTEXT_REQUESTED]: {
    layerId: string
    coords: { x: number; y: number }
    spriteSetId: string
    spriteId: number
    screenPos: { x: number; y: number }
    /** Whether it is of a house or a tree that can be moved, which is marked now. */
    isHouse: boolean
  }
  /**
   * Emitted by `TileEditorSystem` when a thing dragged with the mouse was
   * let go on another tile, and when a tap landed while a
   * placement was armed for a one-shot move
   * (`PendingPlacementMoveComponent`). The system has already disarmed
   * it and deliberately left the selection alone — the target tap must
   * not double as a re-select.
   *
   * The system does NOT perform the move itself: `EditOperations.movePlacement`
   * owns the guard chain (placement's layer padlock, map bounds) and a
   * second copy of it here would be the `removeObject` bug again. So the
   * host answers this event with `Engine.movePlacement`, exactly as it
   * answers {@link EngineEvent.PLACEMENT_CONTEXT_REQUESTED} by opening a
   * menu; a host that ignores it simply cannot move objects.
   */
  [EngineEvent.PLACEMENT_MOVE_REQUESTED]: {
    placementId: string
    coords: { x: number; y: number }
  }
  /** The thing under the mouse goes back where it was; see `Engine.putThingBack`. */
  [EngineEvent.PLACEMENT_PUT_BACK_REQUESTED]: Record<string, never>
  /** What a press of the mouse would do to a thing, or does; the host shows it with the pointer. */
  [EngineEvent.PLACEMENT_GRIP_CHANGED]: { grip: PlacementGrip }
  /** The pointer, name or selection of somebody else on this map changed, so the picture does. */
  [EngineEvent.FRIEND_MOVED]: { peerId: string }
  /** A key for the tile cursor of the open map; see `Engine.mapCursor`. */
  [EngineEvent.MAP_CURSOR_KEY]: MapCursorKey
  /**
   * Emitted by `TileEditorSystem` when a tap landed on a map in **pick
   * mode** (`PendingArrivalPickComponent`) — the §6.2 "Goes to" flow's
   * third step, where the user names the tile the hero arrives at. The
   * system has already disarmed the pick and deliberately did NOT let
   * the tap reach the armed tool.
   *
   * `askId` is the question the host armed, `targetMapId` the map the user
   * is looking at, and `coords` the arrival tile on it. The system writes
   * nothing itself: who asked is usually on another map, or in a routine or
   * an item, and only the host knows how to get back there.
   */
  [EngineEvent.ARRIVAL_PICK_REQUESTED]: ArrivalPickRequest & {
    targetMapId: string
    coords: { x: number; y: number }
  }
  /**
   * Emitted by `TileEditorSystem` for every tap while a round is drawn
   * (`PendingStopsComponent`). The host answers with `Engine.tapRoundStop`,
   * for the reason {@link EngineEvent.PLACEMENT_MOVE_REQUESTED} gives.
   */
  [EngineEvent.ROUND_STOP_REQUESTED]: {
    placementId: string
    coords: { x: number; y: number }
  }
  /**
   * Emitted by `TileEditorSystem` for every tap while the way of a walk is
   * drawn (`PendingWayComponent`). The host answers with `Engine.tapWay`.
   */
  [EngineEvent.WAY_TILE_REQUESTED]: {
    askId: string
    coords: { x: number; y: number }
  }
  /**
   * Emitted by {@link PlayerSystem} whenever the player crosses a
   * tile boundary. `TriggerSystem` listens on this to fire walk-onto /
   * walk-off triggers, `WalkOnTileSystem` to resolve tile properties.
   *
   * Decoupled from sprite-pixel position — game-specific movement code
   * (smooth sliding, jumping, grid-snapped) can all emit this exactly
   * when the *logical* tile changes.
   */
  [EngineEvent.PLAYER_TILE_CHANGED]: {
    /** Whose hero it is, as in the save record; the same in every event below. */
    playerId: string
    tileX: number
    tileY: number
    /** Previous tile, or `null` if this is the initial spawn. */
    previous: { tileX: number; tileY: number } | null
    facing?: Facing
    /** They stood still, and somebody who needed the tile moved them. */
    isPushed?: boolean
  }
  /**
   * Emitted by {@link PlayerSystem} when the hero is put on a tile as a run
   * begins there: at its start, through a door, from a loaded save. No
   * `PLAYER_TILE_CHANGED` goes with it, because nobody stepped there, so
   * whoever cares about the ground underfoot listens to both.
   */
  [EngineEvent.PLAYER_ARRIVED]: { playerId: string; tileX: number; tileY: number }
  /**
   * A player who was away for a moment goes on where they were, in the middle of whatever is under way there,
   * or one who sat out is back behind a door.
   */
  [EngineEvent.PLAYER_BACK]: { playerId: string }
  /**
   * The last hero on a tile is off it without a step, in the middle of a run: put
   * somewhere else, taken off the map with their player's seat, or taken along
   * through a door. What was held down there comes up. A step is `PLAYER_TILE_CHANGED`.
   */
  [EngineEvent.TILE_LET_GO]: { playerId: string; tileX: number; tileY: number }
  /**
   * A list that holds the game up is about to show something, and a hero sits
   * out (`SitsOutComponent`): they are back before it does. Said only then.
   */
  [EngineEvent.EVERYBODY_WANTED]: Record<string, never>
  /** Emitted by {@link PlayerSystem} when the hero looks another way, with or without a step. */
  [EngineEvent.PLAYER_FACING_CHANGED]: { playerId: string; facing: Facing }
  /**
   * Emitted by whoever moves a placed thing (`NpcMovementSystem`,
   * `MoveRouteSystem`, `PlacedStepper` for enemies and pushed things, `CompanionSystem`) when it claims its next tile, with
   * `TileTransformComponent` already pointing at it. `SolidThingSystem`
   * moves the person's solid tile along, or frees it for an enemy that
   * `yields` because it stands on the hero.
   */
  [EngineEvent.NPC_TILE_CHANGED]: { who: BodyName; yields?: boolean }
  /**
   * A move route is over. Emitted by `MoveRouteSystem` exactly once per
   * route `startMoveRoute` started, whatever ended it. `routeId` is what
   * that call returned. In-process only: `entityId` is the running engine's
   * id, and only the systems that lead a run hear it.
   */
  [EngineEvent.MOVE_ROUTE_FINISHED]: { routeId: number; entityId: number; reason: MoveRouteEnd }
  /**
   * A `friend-join` action: `entityId` comes along with `playerId`, and `helps` in a fight.
   * `CompanionSystem` is the one reader; without it nobody does.
   */
  [EngineEvent.FRIEND_JOIN_REQUESTED]: { entityId: number; playerId: string; helps?: boolean }
  /**
   * A `friend-leave` action: whoever comes along with `playerId` goes home.
   * `entityId` = only this one here, `person` = only who is made from this definition.
   */
  [EngineEvent.FRIEND_LEAVE_REQUESTED]: { playerId: string; entityId?: number; person?: string }
  /**
   * `playerId` has talked to somebody: a list that said something ended.
   * `entityId` is the definition they are made from.
   */
  [EngineEvent.TALK_FINISHED]: { entityId: string; playerId: string }
  /**
   * `playerId` answered a question somebody wrote into the game; a shop's and
   * the bag's are not among them. `FlagSystem` keeps the last answer to each.
   */
  [EngineEvent.QUESTION_ANSWERED]: { askedBy: AskedBy; askId: string; optionId: string; playerId: string }
  [EngineEvent.LIST_HALTED]: { entityId: number }
  /**
   * Emitted by {@link PlayerSystem} when the player presses the action
   * button. `facing` resolves the adjacent tile that the `TriggerSystem`
   * scans for `action-button`-mode triggers.
   */
  [EngineEvent.PLAYER_ACTION_PRESSED]: { playerId: string; tileX: number; tileY: number; facing: Facing }
  /**
   * Emitted by `InputSystem`, in a pause too, when the button that acts goes down
   * on a gamepad nobody has a seat with (`Engine.seats`): somebody may want to
   * play along. While one plays alone the pad works for them as well.
   * `place` is what a seat with it needs.
   */
  [EngineEvent.FREE_GAMEPAD_PRESSED]: { place: number; name: string }
  /**
   * Emitted by `TriggerSystem` when a trigger condition is met.
   * Listeners narrow by component (TeleportComponent / ItemComponent
   * / …) on the firing entity to decide whether to act. For `defeated` that
   * is not the body but what is left of it (`services/defeat-list.ts`).
   * `entityId` is the running engine's id: only the systems that lead a run
   * act on it, and what is left of a body has no name of its own.
   */
  [EngineEvent.TRIGGER_FIRED]: {
    entityId: number
    by: 'walk-onto' | 'walk-off' | 'action-button' | 'near' | 'auto' | 'defeated'
    /** The player whose trigger it was; absent = nobody set it off (`auto`), and the local player stands for it. */
    playerId?: string
  }
  /**
   * Emitted by `WalkOnTileSystem` when the player steps onto a new
   * tile — carries the resolved `TileProperties` from the
   * sprite-set so audio / encounter / blocker systems can react.
   */
  [EngineEvent.WALKED_ONTO_TILE]: {
    playerId: string
    tileX: number
    tileY: number
    properties: Record<string, unknown>
  }
  /**
   * Emitted by `TeleportSystem` when a teleport entity is
   * triggered. The host engine listens for this and performs the
   * scene-switch + player re-position (engine has no reference to
   * the player itself, project code resolves which actor to move).
   */
  [EngineEvent.TELEPORT_REQUESTED]: {
    targetMapId: string
    targetTileX: number
    targetTileY: number
    facing?: Facing
    /**
     * Who went through the door. All at the screen go along; on a map beside it, only they do.
     * Absent = nobody, it began by itself.
     */
    playerId?: string
    /** A list leads away: everybody who is on the map goes. */
    takesAll?: true
  }
  /**
   * A door or a `teleport` action went off that names no map yet: nobody went
   * anywhere. Like {@link EngineEvent.ITEM_MISSING}, only the maker says it.
   */
  [EngineEvent.TARGET_MISSING]: Record<string, never>
  /**
   * The player pressed the button at somebody who is made to say something and
   * has no words yet. Like {@link EngineEvent.ITEM_MISSING}, only the maker says it.
   */
  [EngineEvent.WORDS_MISSING]: Record<string, never>
  /**
   * The player wants the hero where nobody gets: they are held against `tiles`,
   * or one of them was tapped. Once until they go on or meet another tile. The
   * maker looks whether an author should know; a finished game is silent.
   */
  [EngineEvent.WAY_BLOCKED]: { mapId: string; tiles: readonly { tileX: number; tileY: number }[] }
  /**
   * Emitted by `ItemPickupSystem` when a player triggers an
   * item-bearing entity, and by a `give-item` action. The maker host
   * surfaces it as a playtest toast; `InventorySystem` folds it into the
   * acting player's bag.
   */
  [EngineEvent.ITEM_PICKED_UP]: {
    itemId: string
    qty: number
    pickupSound?: string
    /** Whose bag it lands in (the save record's player key); absent = the local player. */
    playerId?: string
  }
  /**
   * A `give-item` action or a pickup names no item, or one the project does
   * not declare: nothing was given. A gap for the author, so the maker's test
   * run says it; the published game has no listener.
   */
  [EngineEvent.ITEM_MISSING]: { itemId: string }
  /**
   * A `take-item` action asked for `qty` of an item out of a bag.
   * `InventorySystem` is the one writer; the bag may hold less, so what
   * actually left is reported by {@link EngineEvent.INVENTORY_CHANGED}.
   */
  [EngineEvent.ITEM_TAKEN]: { itemId: string; qty: number; playerId?: string }
  /**
   * A placement is gone for the whole playthrough: a pickup taken, an enemy beaten for good, somebody who
   * went away (`go-away`). `ItemPickupSystem`, `DefeatSystem`, `EventActionSystem` and, for a list that had to
   * wait, `TriggerSystem` emit it and take the body away themselves. `PresenceSystem` is the one writer of
   * `world.removedThings`, and nobody builds the id again in this playthrough (`services/presence.ts`).
   */
  [EngineEvent.THING_REMOVED]: { placementId: string }
  /**
   * A player threw a thing over `steps` tiles. It is on the tile where it lands already (`CarrySystem`).
   * `aim`: it flies at an enemy there and not to its own tile. `into`: it is water there, and that
   * becomes of the thing.
   */
  [EngineEvent.THING_THROWN]: {
    playerId: string
    placementId: string
    steps: number
    aim?: TileCoord
    into?: WaterEnd
  }
  /** A thrown thing fell into water there, as this device shows it. Each says it for itself (`CarriedLookSystem`). */
  [EngineEvent.THING_SPLASHED]: { placementId: string; tileX: number; tileY: number }
  /** What `playerId` threw met `target` in the air. It comes down now, and `ThrownHitSystem` says what they feel. */
  [EngineEvent.THING_HIT]: { playerId: string; placementId: string; target: BodyName; hit: 'heart' | 'stars' }
  /** A thrown thing went to pieces where it landed. Its body is on its way out (`services/breaking.ts`). */
  [EngineEvent.THING_BROKE]: { placementId: string }
  /** A `change-gold` action asked for `amount` (signed) to be added to a player's gold. */
  [EngineEvent.GOLD_CHANGE_REQUESTED]: { amount: number; playerId?: string }
  /**
   * A `heal` action asked for hit points back: `amount` hearts, or `'full'`.
   * `StatsSystem` is the reader and heals the player actor, capped at its maximum.
   */
  [EngineEvent.HEAL_REQUESTED]: { amount: number | 'full'; playerId?: string }
  /**
   * `InventorySystem` changed a bag. `qty` is the SIGNED amount that
   * actually moved after the stack and zero clamps (never `0`: a write
   * that changed nothing emits nothing); `total` is what the player now
   * holds of the item. `handed`: it went from one player to another, as
   * {@link EngineEvent.THINGS_CHANGED_HANDS} says as a whole.
   */
  [EngineEvent.INVENTORY_CHANGED]: {
    playerId: string
    itemId: string
    qty: number
    total: number
    handed?: HandedWay
  }
  /** Whoever builds changed these items of the game while somebody plays. For what is worn and held. */
  [EngineEvent.ITEMS_RENEWED]: { itemIds: readonly string[] }
  /** `LeftThingsSystem` moved the things of a player who stopped, or who is back. For the line of news alone. */
  [EngineEvent.THINGS_CHANGED_HANDS]: LeftThingsNews
  /** `StateSystem` opened a gate during a run. `x` and `y` are the middle of its tile, in world pixels. */
  [EngineEvent.WAY_OPENED]: { x: number; y: number }
  /** `InventorySystem` changed a player's gold: the signed `amount` that moved and the new `total`. */
  [EngineEvent.GOLD_CHANGED]: { playerId: string; amount: number; total: number; handed?: HandedWay }
  /**
   * An `equip` action (or a host) asked for an item to be held or worn.
   * `EquipmentSystem` is the one writer and refuses what the bag does not
   * hold, what has no slot, and an unknown player.
   */
  [EngineEvent.EQUIP_REQUESTED]: { itemId: string; playerId?: string }
  /** An `unequip` action asked for a slot to be emptied; the item stays in the bag. */
  [EngineEvent.UNEQUIP_REQUESTED]: { slot: SlotId; playerId?: string }
  /**
   * `EquipmentSystem` changed what a player is using. `itemId: null` =
   * the slot was emptied. `auto` marks the pickup that equipped itself, so
   * the host can word one toast instead of two. `StatsSystem` re-sums on
   * this and on nothing else.
   */
  [EngineEvent.EQUIPMENT_CHANGED]: { playerId: string; slot: SlotId; itemId: string | null; auto?: boolean }
  /**
   * A hit landed. Emitted by `combat-action`'s damage sources
   * (`MeleeAttackSystem` for a swing, `HostileAiSystem` for contact) and
   * folded into live hit points by `stats`' `StatsSystem`.
   *
   * `amount` is the RAW damage — attacker's weapon plus its `attack`
   * stat. Mitigation by the target's `defense` happens in `StatsSystem`,
   * because `defense` is a `stats` field and `stats` is the system that
   * gets to say what it means.
   *
   * `target` and `source` are {@link BodyName}s, so whoever only looks on
   * finds the same bodies.
   */
  [EngineEvent.DAMAGE_DEALT]: { target: BodyName; amount: number; source?: BodyName }
  /**
   * An actor's hit points reached zero. Emitted by `StatsSystem`, which
   * owns hit points; acted on by `combat-action`'s `DefeatSystem`, which
   * decides what a defeated body does (drop, reward, respawn).
   *
   * The split is deliberate: "hp hit zero" is a stats fact and stays true
   * whichever combat system is on, while "it drops a heart and comes back
   * in five seconds" is one combat system's rule.
   *
   * `playerId` = whose hero struck the last blow, absent when no hero did.
   */
  [EngineEvent.ENTITY_DEFEATED]: { who: BodyName; playerId?: string }
  /**
   * Experience awarded to the hero of `playerId` — emitted by `DefeatSystem` when a
   * hostile pays out, folded by `StatsSystem` into `exp` / `level`.
   */
  [EngineEvent.EXPERIENCE_GAINED]: { playerId: string; amount: number }
  /**
   * Emitted by `StatsSystem` when accumulated experience crossed
   * `expToNext`. The maker host surfaces it as a playtest toast, the same
   * treatment `FLAG_SET` and `ITEM_PICKED_UP` get.
   */
  [EngineEvent.LEVEL_UP]: { playerId: string; level: number }
  /**
   * Emitted by `EventActionSystem` for a `show-text` action. `DialogueSystem`
   * opens the in-game text box for it; the sequencer's step waits for
   * {@link EngineEvent.DIALOGUE_CLOSED}. `hold` keeps the box open past its
   * last page (an `ask` prompt): it closes on `ASK_ANSWERED` instead. The words
   * are in all their languages, here and in `ASK_REQUESTED` and `ENDING_REACHED`:
   * whoever shows them picks one, so two who play together each read their own.
   * `number` runs on through a scene, for texts and questions together: whoever
   * replies names the one they mean. `isOwn`: whoever reads it here closes it, and
   * nobody else hears of that; no list says so, and it crosses no line.
   */
  [EngineEvent.SHOW_TEXT_REQUESTED]: {
    text: LocalizedText
    speaker?: LocalizedText
    hold?: boolean
    number?: number
    isOwn?: boolean
  }
  /**
   * "I have read that text to the end." The box closes when it is still
   * the open one and it is the turn of `playerId` (`isTheirTurn`). Emitted by
   * `DialogueSystem` for the hands at this device, absent `playerId` = it is nobody's turn.
   */
  [EngineEvent.TEXT_READ]: { number: number; playerId?: string }
  /** Emitted by `DialogueSystem` once the last page of a text box was dismissed (or the text had none). */
  [EngineEvent.DIALOGUE_CLOSED]: Record<string, never>
  /** Emitted by `EventActionSystem` when a skip passes over the open text box: `DialogueSystem` closes it unread. */
  [EngineEvent.DIALOGUE_DISMISS_REQUESTED]: Record<string, never>
  /**
   * Somebody wants to skip the running scene. `EventActionSystem` answers it
   * for the blocking run, whoever started it; with no such run, or while a
   * question is open, nothing happens. Whoever plays along from another device asks
   * the one that leads (`SkipWord`). The rules are in
   * `docs/concepts/action-sequencer.md` § Skip.
   */
  [EngineEvent.SKIP_REQUESTED]: Record<string, never>
  /** Nobody is there for what is under way on the map: end it at once, questions and all (`services/end-scene.ts`). */
  [EngineEvent.SCENE_END_REQUESTED]: { choice: SceneChoice }
  /**
   * A skip passes over one frame of the scene while somebody is on a move
   * route. Emitted by `EventActionSystem` many times within one real frame.
   * A system whose per-frame look decides how a walk ends takes that look
   * now (`StateSystem`, `MoveRouteSystem`, `PlayerSystem`); the rest of the
   * world does not get this time.
   */
  [EngineEvent.FRAME_SKIPPED]: { elapsedMs: number }
  /**
   * Emitted by `EventActionSystem` for an `ask` action: the prompt and the
   * 2-4 answers. `DialogueSystem`
   * shows the prompt, `AskSystem` the rows. `cancelId` is the option a
   * cancel press picks; absent = the player cannot back out.
   */
  [EngineEvent.ASK_REQUESTED]: {
    prompt: LocalizedText
    options: { id: string; label: LocalizedText }[]
    cancelId?: string
    /** Who asks, where the box says so. */
    speaker?: LocalizedText
    /** As in `SHOW_TEXT_REQUESTED`. */
    number?: number
  }
  /** "My answer to that question is `optionId`." Taken like {@link EngineEvent.TEXT_READ}; `AskSystem` emits it for the hands at this device. */
  [EngineEvent.ANSWER_PICKED]: { number: number; optionId: string; playerId?: string }
  /** Emitted by `AskSystem` once an answer was taken; the sequencer enters that option's list. */
  [EngineEvent.ASK_ANSWERED]: { optionId: string }
  /** A host asks to back out of the open question; `AskSystem` picks its cancel option, if any. */
  [EngineEvent.ASK_LEAVE_REQUESTED]: Record<string, never>
  /** A menu is on screen from now. `page` is the id of its lowest page; a page put on it later is no new menu. */
  [EngineEvent.MENU_OPENED]: { page: string }
  /**
   * The player picked a row that can be picked. Emitted by `MenuSystem` before
   * it does what that row does; a row it does not know is for the listeners alone.
   */
  [EngineEvent.MENU_ROW_PICKED]: { page: string; row: string }
  /** The menu that began with `page` is gone, with every page on it. */
  [EngineEvent.MENU_CLOSED]: { page: string }
  /**
   * Somebody asks for the menu in a run another device leads, where a pause is not theirs to
   * begin: `MenuSystem` opens it over the run, or closes it with all its pages.
   */
  [EngineEvent.MENU_REQUESTED]: Record<string, never>
  /** A host's back gesture: `MenuSystem` does what a cancel does on the page that is open. */
  [EngineEvent.MENU_LEAVE_REQUESTED]: Record<string, never>
  /**
   * A run has begun that is meant for several, and somebody has no seat yet:
   * `PlayAlongSystem` asks who plays along, before the first step with time.
   */
  [EngineEvent.COMPANY_WANTED]: Record<string, never>
  /**
   * The player wants to stop playing and has confirmed it. The run is still
   * there, paused: the host ends it, the way it ends every run. Only sent
   * where the host said it can (`Engine.setCanQuit`).
   */
  [EngineEvent.QUIT_REQUESTED]: Record<string, never>
  /**
   * The player wants the game to fill the whole screen, or not any more. Only sent
   * where the host can do that, and it says what came of it (`Engine.setFullScreen`).
   */
  [EngineEvent.FULL_SCREEN_REQUESTED]: { on: boolean }
  /**
   * `playerId` picked something on the bag page of the pause menu: `row` is an
   * id of `bagRows`. `EventActionSystem` runs what the answer of an `open-bag`
   * would, on that player's hero.
   */
  [EngineEvent.BAG_ROW_PICKED]: { row: string; playerId: string }
  /**
   * Emitted by `EventActionSystem` for a `set-flag` action — the write
   * side of the game-flags store that gates entity states.
   *
   * `thing` is the stable `ObjectPlacement.id` of the placement whose
   * action list ran the step, when there is one. A `scope: 'thing'` flag
   * is stored under it, so two chests sharing one flag remember
   * separately; a `scope: 'game'` flag ignores it. See
   * `docs/concepts/save-record.md`.
   */
  [EngineEvent.FLAG_SET]: { flag: string; value: boolean | number | string; thing?: string }
  /**
   * Emitted by `EventActionSystem` for a `change-counter` action: add
   * `amount` (negative subtracts) to a number flag. `FlagSystem` folds it
   * and then announces the new total as `FLAG_SET`. `thing` carries the
   * owning placement, exactly as for {@link EngineEvent.FLAG_SET}.
   */
  [EngineEvent.COUNTER_CHANGED]: { flag: string; amount: number; thing?: string }
  /** The person changed one of their options (`PlayerOptions`), in the game or in the host. The new ones are in force. */
  [EngineEvent.PLAYER_OPTIONS_CHANGED]: Record<string, never>
  /** The browser took the graphics context away: nothing can be drawn, everything else goes on. */
  [EngineEvent.GRAPHICS_LOST]: Record<string, never>
  /** The graphics context is back, and the next frame is a whole picture again. */
  [EngineEvent.GRAPHICS_RESTORED]: Record<string, never>
  /**
   * The run of the hero this device plays cannot go on. Emitted by whoever
   * decides that, heard by `GameOverSystem`.
   */
  [EngineEvent.GAME_OVER]: Record<string, never>
  /**
   * An `end-game` action ran: the story is over. An empty `text` stands for the
   * game's own words. Heard by `EndingSystem`.
   */
  [EngineEvent.ENDING_REACHED]: { text: LocalizedText }
  /** The player wants back to the title page: the engine calls `openGame`. */
  [EngineEvent.TITLE_REQUESTED]: Record<string, never>
  /** The player wants to begin anew: the engine calls `newGame`, or `restart` with `here`: where this run began. */
  [EngineEvent.NEW_GAME_REQUESTED]: { here?: boolean }
  /** The player wants to go on from this slot. Answered by `SAVE_LOADED` or `SAVE_LOAD_FAILED`. */
  [EngineEvent.LOAD_REQUESTED]: { slotId: SaveSlotId }
  /**
   * Somebody wants the game saved in this slot. `SaveSystem` answers with
   * `SAVE_WRITTEN` or `SAVE_FAILED`. `replace` is the answer of an earlier try
   * that the player has agreed to write over. `rested`: whoever goes on from it has all their hearts.
   */
  [EngineEvent.SAVE_REQUESTED]: { slotId: SaveSlotId; replace?: SaveReplace; rested?: true }
  /** A `save-game` action ran: save by itself, once the list it is in is over. */
  [EngineEvent.SAVE_POINT_REACHED]: Record<string, never>
  /** The page is hidden or closed: `MomentSaveSystem` saves at once, if this is a moment to come back to. */
  [EngineEvent.PLAYER_LEAVES]: Record<string, never>
  /** `TaskSystem` saw the local player finish something. */
  [EngineEvent.TASK_DONE]: Record<string, never>
  /** The save is on the disk. `savedAt` is the time in its `header`. `byStep`: a `save-game` action asked for it. */
  [EngineEvent.SAVE_WRITTEN]: { slotId: SaveSlotId; savedAt: string; header: SaveHeader; byStep?: true }
  /** The slot is as it was. Also for a save the game wanted by itself. */
  [EngineEvent.SAVE_FAILED]: { slotId: SaveSlotId; reason: SaveFailure; byStep?: true }
  /** What is known of the slots is new: `RuntimeSnapshot.saves`. Follows every save, load and restored copy, and a refusal whose reason is over. */
  [EngineEvent.SAVE_SLOTS_READ]: Record<string, never>
  /** A run goes on from a save. `place` other than `saved` means the hero is not where they were. */
  [EngineEvent.SAVE_LOADED]: { mapId: string; place: SavePlace; slotId?: SaveSlotId }
  /** A save was not loaded, and nothing has changed. */
  [EngineEvent.SAVE_LOAD_FAILED]: { reason: SaveLoadFailure; slotId?: SaveSlotId }
  /** Emitted by `EventActionSystem` for a `play-sfx` action. */
  [EngineEvent.PLAY_SFX_REQUESTED]: { sound: string }
  /** A `show-sign` action ran: `HeadSignSystem` shows it over the head of `who`. `picture` is the one of an `own` sign. */
  [EngineEvent.SIGN_REQUESTED]: { who: BodyName; sign: HeadSign; picture?: SpriteRef }
  /** A `leave-trace` action ran: `LeaveTraceSystem` has the player leave `picture` on the next `tiles` they walk off. */
  [EngineEvent.TRACE_REQUESTED]: { playerId: string; picture: SpriteRef; tiles: number }
  /** A `change-music` action ran: `null` = no music, `'map'` = what the map itself has. `AudioSystem` remembers it. */
  [EngineEvent.MUSIC_CHANGE_REQUESTED]: { music: MapMusic | null | 'map' }
  /** A `change-mood` action ran; `'map'` = what the map itself has. `MoodSystem` remembers it. */
  [EngineEvent.MOOD_CHANGE_REQUESTED]: { mood: MapMood | 'map' }
  /** Somebody who builds gave the map other music or another mood: what is heard and seen of it follows at once. */
  [EngineEvent.MAP_AIR_CHANGED]: Record<string, never>
  /** An edit was done to a map whose world is alive, in either direction and by whoever. */
  [EngineEvent.MAP_BUILT]: { command: Command }
  /** The run has other sounds from now on, or the file of one has come: the music of each map may be another one. */
  [EngineEvent.SOUNDS_CHANGED]: Record<string, never>
  /**
   * The hero swung a weapon, whether or not it hit. Emitted by
   * `MeleeAttackSystem` once per swing; `AudioSystem` plays `sound` (the
   * weapon's `sound` id) when the `audio` system is on.
   */
  [EngineEvent.ATTACK_SWUNG]: { playerId: string; sound?: string }
  /**
   * High-level "click without drag" emitted by `PointerGestureSystem`
   * on pointer-up when the press never crossed the drag threshold.
   * Consumers (e.g. `TileEditorSystem`'s paint trigger) should NOT
   * listen to raw `pointer.on('down')` — that fires before drag
   * intent is known and would paint on every camera-pan attempt.
   *
   * `screenPos` is the original press position (not the release
   * position) so the tap lands where the user pressed, even if a
   * sub-threshold finger wobble shifted the release slightly.
   * `source` is missing where nobody pressed, as in a spec.
   */
  [EngineEvent.POINTER_TAP]: { screenPos: { x: number; y: number }; source?: DragSource }
  /** The same with the right button of the mouse, outside a run. */
  [EngineEvent.POINTER_RIGHT_TAP]: { screenPos: { x: number; y: number }; source?: DragSource }
  /**
   * "Press and hold" — the touch equivalent of a right-click, fed IN by
   * the host rather than derived here: `PointerGestureSystem` sees no
   * clock, and the hold timing plus its drag/tap arbitration belong to
   * the platform's own recogniser (`Gtk.GestureLongPress` in the GJS
   * host, whose delay follows the desktop's HIG). The host calls
   * `Engine.longPressAt` and `TileEditorSystem` resolves the tile the
   * same way it resolves a tap.
   *
   * `screenPos` is the press position, which for a long press is the
   * only position that exists — the recogniser cancels on movement.
   */
  [EngineEvent.POINTER_LONG_PRESS]: { screenPos: { x: number; y: number } }
  /**
   * Drag intent confirmed — the pointer crossed the drag threshold
   * after a press. `screenPos` is the ORIGINAL press position (the
   * anchor), not where the threshold was crossed, so pan/select
   * gestures can compute their delta from a stable origin. `source` is
   * what drags: the middle button always moves the view, and a finger that
   * was held still first means something else than one that did not.
   */
  [EngineEvent.POINTER_DRAG_START]: { screenPos: { x: number; y: number }; source: DragSource }
  /**
   * Subsequent pointer-move while a drag is in progress. `deltaX` /
   * `deltaY` are the screen-space delta since the previous
   * `pointer-drag-{start,move}` event (NOT the cumulative delta from
   * the anchor) — matches how `CameraControlSystem` already chains
   * incremental pans. `screenPos` is the current pointer position.
   */
  [EngineEvent.POINTER_DRAG_MOVE]: {
    screenPos: { x: number; y: number }
    deltaX: number
    deltaY: number
  }
  /**
   * Drag finished: no further deltas will arrive, clean up drag state.
   *
   * `cancelled` separates the two ways it can end, because one consumer
   * must treat them differently: a brush stroke (TERRAIN.md §6.3)
   * COMMITS on a release and REVERTS on a cancel — a second finger
   * landing for a pinch is a cancel, and it means "I wanted to zoom,
   * not to paint". `screenPos` is the release position, or the last
   * known one on a cancel (which does not say where the finger was).
   * Consumers that only tear down drag-local state can keep ignoring
   * the flag.
   */
  [EngineEvent.POINTER_DRAG_END]: { screenPos: { x: number; y: number }; cancelled: boolean }
  /**
   * Fired by `Engine.executeCommand` after a local command applies
   * + lands on the undo stack, AND by `Engine.redo` after the local
   * apply + cursor advance. The {@link SessionController} listens
   * here to relay the command as an `Operation` over the active
   * peer session (direction `'apply'`). **Not** fired for remote
   * commands applied via `Engine.applyRemote` — that would
   * create a feedback loop.
   *
   * `origin` is the initiating actor when it isn't the local human
   * user — e.g. `ASSISTANT_PEER_ID` for AI-collaborator edits driven
   * via Control/MCP. The SessionController copies it onto the
   * outgoing `Operation.origin` so remote peers can attribute the
   * edit to the AI instead of the hosting user. Absent = the local
   * user initiated the command.
   *
   * `mapId` is the map the command changed. Set only for a part of a step
   * that can lie on another map; absent = the map on screen.
   *
   * `redo`: it was done before and taken back. `lift` puts back what it
   * changed, see `commands/lift.ts`. `abandoned`: undone steps that can no
   * longer be done again, because this one took their place. `partOf`: the
   * step before that this one is undone together with.
   */
  [EngineEvent.COMMAND_EXECUTED]: {
    command: Command
    origin?: string
    mapId?: string
    redo?: true
    lift?: Command
    abandoned?: readonly Command[]
    partOf?: Command
  }
  /**
   * These tile edits can no longer be undone or done again here. A friend has
   * to hear of it, to forget them too. Comes before the `COMMAND_EXECUTED` of
   * the edit that made it so.
   */
  [EngineEvent.EDITS_SETTLED]: { mapId: string; edits: readonly string[] }
  /**
   * An edit was not done: it waits until the friends stop playing
   * (`mayChangeInRun`). `kind` is `Command.kind`. For a host that
   * has tools, to say so; nothing was changed and nothing crossed.
   */
  [EngineEvent.EDIT_WAITS]: { kind: string }
  /**
   * What was made reaches friends with the next run: a picture or a sound larger than a run sends, or
   * a new map somebody came to the door of. Said once in a run for each.
   */
  [EngineEvent.WAITS_FOR_NEXT_RUN]: { what: 'picture' | 'sound' | 'map' }
  /**
   * Fired by `Engine.undo` after the local command reverts + cursor
   * decrement. The {@link SessionController} relays the command as
   * an `Operation` with `direction: 'revert'` so the receiving peer
   * runs `command.revert` (mirroring the originator's undo).
   * **Not** fired for remote reverts applied via
   * `Engine.applyRemote`.
   *
   * `origin` mirrors `COMMAND_EXECUTED`'s — the initiating actor
   * when it isn't the local user. `mapId` and `lift` as in `COMMAND_EXECUTED`.
   */
  [EngineEvent.COMMAND_REVERTED]: { command: Command; origin?: string; mapId?: string; lift?: Command }
  /**
   * Fired by `Engine.applyRemote` after a REMOTE peer's operation mutated the local scene — the
   * receive-side counterpart of `COMMAND_EXECUTED` (which is local-
   * only to avoid relay loops). `origin` is the remote op's
   * attribution field: `ASSISTANT_PEER_ID` when the sending peer's
   * AI collaborator initiated the edit, absent for that peer's own
   * human edits. This is the hook UI attribution (an "AI painted
   * here" flash) subscribes to.
   */
  [EngineEvent.REMOTE_COMMAND_APPLIED]: {
    command: Command
    direction: CommandDirection
    origin?: string
  }
  /**
   * A layer's `visible` / `locked` flag changed on the active map —
   * UI-sync event for the host's Layers page. Fired by the Engine on
   * EVERY application path of a `SetLayerVisibilityCommand` /
   * `SetLayerLockedCommand`: local execute, undo, redo, AND remote
   * apply/revert (unlike `COMMAND_EXECUTED`, which deliberately
   * skips remote ops). `value` is the flag's effective value AFTER
   * the change. Carries the stable `LayerData.id`.
   */
  [EngineEvent.LAYER_FLAG_CHANGED]: {
    layerId: string
    flag: 'visible' | 'locked'
    value: boolean
  }
  /**
   * The active map's layer LIST changed — a layer was added, moved
   * inside its plane or moved to another plane — so the host's Layers
   * tab has to re-read `mapData.layers`. Same contract as
   * `LAYER_FLAG_CHANGED`: fired on EVERY application path of
   * `AddLayerCommand` / `ReorderLayerCommand` / `SetLayerPlaneCommand`
   * (local execute, undo, redo, remote apply/revert). Carries the
   * stable id of the layer the command targeted; the list itself is
   * read back from the map, which is the single owner of the order.
   */
  [EngineEvent.LAYER_LIST_CHANGED]: { layerId: string }
  /**
   * A thing was placed, changed or removed on the active map, so a host
   * that lists things by name has to read them again. Same every-path
   * contract as `LAYER_LIST_CHANGED`. `isWhole`: any of them may be another
   * one or gone, since a friend's copy took the place of the map.
   */
  [EngineEvent.PLACEMENTS_CHANGED]: { placementId: string; byPeer: boolean; isWhole?: true }
  /**
   * An undo or redo of the person at this screen was over when an edit of the
   * friend came that had crossed it: what the friend worked on is there again.
   */
  [EngineEvent.FRIENDS_WORK_KEPT]: { work: FriendsWork }
  /** The look of the in-game windows is a different one now, by an edit here or a peer's; also during a run. */
  [EngineEvent.UI_SKIN_CHANGED]: { skin: ResolvedUiSkin }
}
