import { EngineEvent, type EngineEventMap } from '../types/engine-events.ts'

/**
 * Whom an event concerns, for several maps of one run may be alive at a time.
 * The model is in `docs/concepts/object-system.md` § Whom an event concerns.
 *
 * - `map`: what happens on one map. Its own systems hear it and nobody else's.
 * - `player`: what is asked for or happens to a player, wherever they are: the map their hero is on hears it.
 * - `run`: what is true everywhere. Every map hears it.
 *
 * Whoever listens from outside, on the {@link EngineBus} itself, hears what
 * is of the run, and of the rest what the map on the screen hears.
 */
export type Reach = 'map' | 'player' | 'run'

/** Only an event that says which player it is about can go where they are. */
type ReachOf<E extends EngineEvent> = 'playerId' extends keyof EngineEventMap[E] ? Reach : Exclude<Reach, 'player'>

/** Every event there is: a new one does not compile before somebody has decided. */
export const REACH = {
  // The engine, the project and the one device they run on.
  [EngineEvent.STATUS_CHANGED]: 'run',
  [EngineEvent.PROJECT_LOADED]: 'run',
  [EngineEvent.ERROR]: 'run',
  [EngineEvent.GRAPHICS_LOST]: 'run',
  [EngineEvent.GRAPHICS_RESTORED]: 'run',
  [EngineEvent.PLAYER_OPTIONS_CHANGED]: 'run',
  [EngineEvent.UI_SKIN_CHANGED]: 'run',
  [EngineEvent.FULL_SCREEN_REQUESTED]: 'run',
  // Of the map that stands now; its own systems save after a door.
  [EngineEvent.MAP_LOADED]: 'map',

  // Editing knows one open map, and an edit may be of one that is closed.
  [EngineEvent.COMMAND_EXECUTED]: 'run',
  [EngineEvent.COMMAND_REVERTED]: 'run',
  [EngineEvent.EDITS_SETTLED]: 'run',
  [EngineEvent.EDIT_WAITS]: 'run',
  [EngineEvent.WAITS_FOR_NEXT_RUN]: 'run',
  [EngineEvent.REMOTE_COMMAND_APPLIED]: 'run',
  [EngineEvent.LAYER_FLAG_CHANGED]: 'run',
  [EngineEvent.LAYER_LIST_CHANGED]: 'run',
  [EngineEvent.PLACEMENTS_CHANGED]: 'run',
  [EngineEvent.FRIENDS_WORK_KEPT]: 'run',
  [EngineEvent.FRIEND_MOVED]: 'run',
  [EngineEvent.TILE_PLACED]: 'run',
  [EngineEvent.THING_NOT_ERASED]: 'run',
  // They go from map to map, and the camera stays.
  [EngineEvent.HERO_FOLLOWED]: 'run',
  [EngineEvent.PIECE_SHEETS_WANTED]: 'run',
  [EngineEvent.PIECE_LAID]: 'run',
  [EngineEvent.LAYER_WANTED]: 'run',
  [EngineEvent.STEP_BACK_WANTED]: 'run',

  // What the hand does on the map under it.
  [EngineEvent.TILE_CLICKED]: 'map',
  [EngineEvent.TILE_HOVERED]: 'map',
  [EngineEvent.TILE_PICKED]: 'map',
  [EngineEvent.PIECE_TAKEN]: 'map',
  [EngineEvent.MAP_EDGE_DRAGGED]: 'map',
  [EngineEvent.HOUSE_MARKED]: 'map',
  [EngineEvent.HOUSE_ASKED]: 'map',
  [EngineEvent.HOUSE_ROOM_WANTED]: 'map',
  [EngineEvent.NEEDED_THINGS_WANTED]: 'map',
  [EngineEvent.HOUSE_MOVED]: 'map',
  [EngineEvent.HOUSE_COPIED]: 'map',
  [EngineEvent.HOUSE_DELETED]: 'map',
  [EngineEvent.HOUSE_STAYS]: 'map',
  [EngineEvent.SHEET_BUILDINGS_WANTED]: 'map',
  [EngineEvent.PLACEMENT_SELECTED]: 'map',
  [EngineEvent.FRIENDS_HERO_TAPPED]: 'map',
  [EngineEvent.PLACEMENT_CONTEXT_REQUESTED]: 'map',
  [EngineEvent.GROUND_CONTEXT_REQUESTED]: 'map',
  [EngineEvent.PLACEMENT_MOVE_REQUESTED]: 'map',
  [EngineEvent.PLACEMENT_PUT_BACK_REQUESTED]: 'map',
  [EngineEvent.PLACEMENT_GRIP_CHANGED]: 'map',
  [EngineEvent.MAP_CURSOR_KEY]: 'map',
  [EngineEvent.ARRIVAL_PICK_REQUESTED]: 'map',
  [EngineEvent.ROUND_STOP_REQUESTED]: 'map',
  [EngineEvent.WAY_TILE_REQUESTED]: 'map',
  [EngineEvent.POINTER_TAP]: 'map',
  [EngineEvent.POINTER_RIGHT_TAP]: 'map',
  [EngineEvent.POINTER_LONG_PRESS]: 'map',
  [EngineEvent.POINTER_DRAG_START]: 'map',
  [EngineEvent.POINTER_DRAG_MOVE]: 'map',
  [EngineEvent.POINTER_DRAG_END]: 'map',
  [EngineEvent.FREE_GAMEPAD_PRESSED]: 'map',

  // Who is where. A tile is one of this map, whoever steps on it.
  [EngineEvent.PLAYER_TILE_CHANGED]: 'map',
  [EngineEvent.PLAYER_FACING_CHANGED]: 'map',
  [EngineEvent.PLAYER_ARRIVED]: 'map',
  [EngineEvent.PLAYER_BACK]: 'map',
  [EngineEvent.TILE_LET_GO]: 'map',
  [EngineEvent.NPC_TILE_CHANGED]: 'map',
  [EngineEvent.WALKED_ONTO_TILE]: 'map',
  [EngineEvent.WAY_BLOCKED]: 'map',
  [EngineEvent.MOVE_ROUTE_FINISHED]: 'map',
  [EngineEvent.TELEPORT_REQUESTED]: 'map',

  // Things, lists and talks of this map.
  [EngineEvent.PLAYER_ACTION_PRESSED]: 'map',
  [EngineEvent.TRIGGER_FIRED]: 'map',
  [EngineEvent.EVERYBODY_WANTED]: 'map',
  [EngineEvent.FRIEND_JOIN_REQUESTED]: 'map',
  [EngineEvent.FRIEND_LEAVE_REQUESTED]: 'map',
  [EngineEvent.LIST_HALTED]: 'map',
  [EngineEvent.TARGET_MISSING]: 'map',
  [EngineEvent.WORDS_MISSING]: 'map',
  [EngineEvent.ITEM_MISSING]: 'map',
  [EngineEvent.THING_REMOVED]: 'map',
  [EngineEvent.THING_THROWN]: 'map',
  [EngineEvent.THING_SPLASHED]: 'map',
  [EngineEvent.THING_HIT]: 'map',
  [EngineEvent.THING_BROKE]: 'map',
  [EngineEvent.WAY_OPENED]: 'map',
  [EngineEvent.SHOW_TEXT_REQUESTED]: 'map',
  [EngineEvent.TEXT_READ]: 'map',
  [EngineEvent.DIALOGUE_CLOSED]: 'map',
  [EngineEvent.DIALOGUE_DISMISS_REQUESTED]: 'map',
  [EngineEvent.ASK_REQUESTED]: 'map',
  [EngineEvent.ANSWER_PICKED]: 'map',
  [EngineEvent.ASK_ANSWERED]: 'map',
  [EngineEvent.ASK_LEAVE_REQUESTED]: 'map',
  [EngineEvent.SKIP_REQUESTED]: 'map',
  [EngineEvent.SCENE_END_REQUESTED]: 'map',
  [EngineEvent.FRAME_SKIPPED]: 'map',
  [EngineEvent.PLAY_SFX_REQUESTED]: 'map',
  [EngineEvent.SIGN_REQUESTED]: 'map',
  [EngineEvent.TRACE_REQUESTED]: 'player',
  // Other music and another mood are of the map they were asked on; it writes them down for itself.
  [EngineEvent.MUSIC_CHANGE_REQUESTED]: 'map',
  [EngineEvent.MOOD_CHANGE_REQUESTED]: 'map',
  [EngineEvent.MAP_AIR_CHANGED]: 'map',
  [EngineEvent.MAP_BUILT]: 'map',
  [EngineEvent.SOUNDS_CHANGED]: 'map',

  // Each of these is written into the record by one system. Said to every map it would be written once for each.
  [EngineEvent.TALK_FINISHED]: 'map',
  [EngineEvent.QUESTION_ANSWERED]: 'map',
  [EngineEvent.COUNTER_CHANGED]: 'map',
  // A flag has one value, so writing it twice changes nothing.
  [EngineEvent.FLAG_SET]: 'run',
  [EngineEvent.TASK_DONE]: 'map',

  // A fight is where the bodies are.
  [EngineEvent.ATTACK_SWUNG]: 'map',
  [EngineEvent.DAMAGE_DEALT]: 'map',
  [EngineEvent.ENTITY_DEFEATED]: 'map',

  // Each map of the run is told for itself, like the things on it.
  [EngineEvent.ITEMS_RENEWED]: 'map',

  // What a player gets, has and wears; a list may be for everybody, wherever they are.
  [EngineEvent.ITEM_PICKED_UP]: 'player',
  [EngineEvent.ITEM_TAKEN]: 'player',
  [EngineEvent.INVENTORY_CHANGED]: 'player',
  [EngineEvent.GOLD_CHANGE_REQUESTED]: 'player',
  [EngineEvent.GOLD_CHANGED]: 'player',
  [EngineEvent.EQUIP_REQUESTED]: 'player',
  [EngineEvent.UNEQUIP_REQUESTED]: 'player',
  [EngineEvent.EQUIPMENT_CHANGED]: 'player',
  [EngineEvent.HEAL_REQUESTED]: 'player',
  [EngineEvent.EXPERIENCE_GAINED]: 'player',
  [EngineEvent.LEVEL_UP]: 'player',
  // Two players, and a line for everybody.
  [EngineEvent.THINGS_CHANGED_HANDS]: 'run',

  // The menu is a page over one map.
  [EngineEvent.MENU_OPENED]: 'map',
  [EngineEvent.MENU_ROW_PICKED]: 'map',
  [EngineEvent.MENU_CLOSED]: 'map',
  [EngineEvent.MENU_REQUESTED]: 'map',
  [EngineEvent.MENU_LEAVE_REQUESTED]: 'map',
  [EngineEvent.COMPANY_WANTED]: 'map',
  [EngineEvent.BAG_ROW_PICKED]: 'map',

  // One map takes the save when it is asked; that there is one is news for all.
  [EngineEvent.SAVE_REQUESTED]: 'map',
  [EngineEvent.SAVE_POINT_REACHED]: 'map',
  [EngineEvent.PLAYER_LEAVES]: 'map',
  [EngineEvent.SAVE_LOADED]: 'map',
  [EngineEvent.SAVE_SLOTS_READ]: 'map',
  [EngineEvent.SAVE_WRITTEN]: 'run',
  [EngineEvent.SAVE_FAILED]: 'run',
  [EngineEvent.SAVE_LOAD_FAILED]: 'run',

  // How a run ends and another begins.
  [EngineEvent.GAME_OVER]: 'run',
  [EngineEvent.ENDING_REACHED]: 'run',
  [EngineEvent.TITLE_REQUESTED]: 'run',
  [EngineEvent.NEW_GAME_REQUESTED]: 'run',
  [EngineEvent.LOAD_REQUESTED]: 'run',
  [EngineEvent.QUIT_REQUESTED]: 'run',
} as const satisfies { readonly [E in EngineEvent]: ReachOf<E> }

/** What can be said without a map. */
export type RunEvent = { [E in EngineEvent]: (typeof REACH)[E] extends 'run' ? E : never }[EngineEvent]

/** A name that is no event of the engine has no reach; saying it is a mistake as well. */
export function reachOf(type: string): Reach | undefined {
  return Object.hasOwn(REACH, type) ? REACH[type as EngineEvent] : undefined
}
