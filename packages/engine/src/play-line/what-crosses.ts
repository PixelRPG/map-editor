import { WATER_ENDS, type WaterEnd } from '../services/into-water.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { isMapMood, mapMusicError, type MapMusic } from '../types/data/index.ts'
import type { HandedWay } from '../types/left-things.ts'
import { isHeadSign } from '../types/data/ActionData.ts'
import { isSlotId } from '../types/data/slots.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import {
  bodyNameIn,
  countIn,
  listIn,
  maybe,
  nameIn,
  numberIn,
  type Raw,
  rawOf,
  spriteIn,
  textIn,
  tileIn,
} from './read.ts'

/**
 * Which events cross the line when one device leads a run and others show it, and
 * which do not, each with the reason. The list names all there are: a new event does
 * not compile before somebody has decided. `how-state-crosses.ts` has the same for
 * what is state.
 * The model is in `docs/concepts/collaboration-and-multiplayer.md` § What crosses.
 */

/** Something a device keeps to itself. */
export interface Stays {
  readonly crosses: false
  readonly because: string
}

/** An event the others hear, in the order it was said. */
export interface Crosses<E extends EngineEvent> {
  readonly crosses: true
  /** What it does on a device that looks on. */
  readonly there: string
  /** An event of this kind that stays all the same. */
  readonly except?: (event: EngineEventMap[E]) => boolean
  /** The event out of what came over the line, with nothing in it that does not belong there; `null` when it is none. */
  readonly read: (raw: Raw) => EngineEventMap[E] | null
}

/** More answers than any question has room for. */
const MAX_ANSWERS = 64

const waterEndIn = (value: unknown): WaterEnd | null => WATER_ENDS.find((end) => end === value) ?? null

const nothing = () => ({}) as Record<string, never>

/** `itemId`s and how many, or gold: what a player got, and has now. */
const gained = (raw: Raw) => {
  const [playerId, total] = [nameIn(raw.playerId), numberIn(raw.total)]
  const handed = maybe(raw, 'handed', handedIn)
  return playerId === null || total === null || !handed ? null : { playerId, total, ...handed }
}

const handedIn = (value: unknown): HandedWay | null => (value === 'over' || value === 'back' ? value : null)

const heldIn = (value: unknown) => {
  const raw = rawOf(value)
  const [itemId, qty] = [nameIn(raw?.itemId), countIn(raw?.qty)]
  return itemId === null || qty === null ? null : { itemId, qty }
}

/** `entityId` as a number is the running engine's own and means nothing elsewhere, so such an event cannot cross. */
type EventAnswer<E extends EngineEvent> = EngineEventMap[E] extends { entityId: number } ? Stays : Stays | Crosses<E>

const stays = (because: string): Stays => ({ crosses: false, because })

const EDITING = stays('editing: a run that is played has no editor')
const EDIT = stays(
  'an edit: what may change in a run the leader says in words of its own (`play/edit`), anything else waits for the end of it',
)
const HAND = stays('the pointer of this device')
const OWN_ENGINE = stays('about the engine of this device')
const LEADER_ACTS = stays('asks a system that decides; what comes of it is in the save record or the state')
const NEW_SCENE = stays('the scene that comes of it crosses, whole and with a number of its own')
const OWN_PAGE = stays('a page of the device that leads; the others only hear that it is open')
const OWN_SAVE = stays('the game is saved on the device that leads')
const FOR_THE_AUTHOR = stays('a gap for the author, told in the test run of the maker')
const FROM_THE_PLACE = stays('follows from where a body is, which every device sees for itself')

export const EVENTS: { readonly [E in EngineEvent]: EventAnswer<E> } = {
  [EngineEvent.STATUS_CHANGED]: OWN_ENGINE,
  [EngineEvent.PROJECT_LOADED]: OWN_ENGINE,
  [EngineEvent.MAP_LOADED]: OWN_ENGINE,
  [EngineEvent.ERROR]: OWN_ENGINE,
  [EngineEvent.GRAPHICS_LOST]: OWN_ENGINE,
  [EngineEvent.GRAPHICS_RESTORED]: OWN_ENGINE,
  [EngineEvent.PLAYER_OPTIONS_CHANGED]: stays('what a person sets is for their own device'),
  [EngineEvent.UI_SKIN_CHANGED]: stays('the look is in the files of the game, which everybody has'),

  [EngineEvent.TILE_CLICKED]: EDITING,
  [EngineEvent.TILE_HOVERED]: EDITING,
  [EngineEvent.TILE_PLACED]: EDITING,
  [EngineEvent.TILE_PICKED]: EDITING,
  [EngineEvent.PIECE_TAKEN]: EDITING,
  [EngineEvent.PIECE_SHEETS_WANTED]: EDITING,
  [EngineEvent.PIECE_LAID]: EDITING,
  [EngineEvent.LAYER_WANTED]: EDITING,
  [EngineEvent.STEP_BACK_WANTED]: EDITING,
  [EngineEvent.THING_NOT_ERASED]: EDITING,
  [EngineEvent.MAP_EDGE_DRAGGED]: EDITING,
  [EngineEvent.HOUSE_MARKED]: EDITING,
  [EngineEvent.HOUSE_ASKED]: EDITING,
  [EngineEvent.HOUSE_ROOM_WANTED]: EDITING,
  [EngineEvent.NEEDED_THINGS_WANTED]: EDITING,
  [EngineEvent.HOUSE_MOVED]: EDITING,
  [EngineEvent.HOUSE_COPIED]: EDITING,
  [EngineEvent.HOUSE_DELETED]: EDITING,
  [EngineEvent.HOUSE_STAYS]: EDITING,
  [EngineEvent.SHEET_BUILDINGS_WANTED]: EDITING,
  [EngineEvent.PLACEMENT_SELECTED]: EDITING,
  [EngineEvent.FRIENDS_HERO_TAPPED]: EDITING,
  [EngineEvent.HERO_FOLLOWED]: EDITING,
  [EngineEvent.PLACEMENT_CONTEXT_REQUESTED]: EDITING,
  [EngineEvent.GROUND_CONTEXT_REQUESTED]: EDITING,
  [EngineEvent.PLACEMENT_MOVE_REQUESTED]: EDITING,
  [EngineEvent.PLACEMENT_PUT_BACK_REQUESTED]: EDITING,
  [EngineEvent.PLACEMENT_GRIP_CHANGED]: EDITING,
  [EngineEvent.FRIEND_MOVED]: EDITING,
  [EngineEvent.MAP_CURSOR_KEY]: EDITING,
  [EngineEvent.ARRIVAL_PICK_REQUESTED]: EDITING,
  [EngineEvent.ROUND_STOP_REQUESTED]: EDITING,
  [EngineEvent.WAY_TILE_REQUESTED]: EDITING,
  [EngineEvent.COMMAND_EXECUTED]: EDIT,
  [EngineEvent.COMMAND_REVERTED]: EDIT,
  [EngineEvent.EDITS_SETTLED]: EDITING,
  [EngineEvent.EDIT_WAITS]: stays('an edit that was not done, said to whoever tried it'),
  [EngineEvent.WAITS_FOR_NEXT_RUN]: stays('what does not cross, said to whoever made it'),
  [EngineEvent.MAP_BUILT]: EDIT,
  [EngineEvent.MAP_AIR_CHANGED]: stays('crosses as an edit of the map (`MAP_AIR`), also to those on another one'),
  [EngineEvent.SOUNDS_CHANGED]: stays(
    'the sounds cross as an edit of the project, and every device says it for itself',
  ),
  [EngineEvent.REMOTE_COMMAND_APPLIED]: EDIT,
  [EngineEvent.LAYER_FLAG_CHANGED]: EDITING,
  [EngineEvent.LAYER_LIST_CHANGED]: EDITING,
  [EngineEvent.PLACEMENTS_CHANGED]: EDITING,
  [EngineEvent.FRIENDS_WORK_KEPT]: EDITING,

  [EngineEvent.POINTER_TAP]: HAND,
  [EngineEvent.POINTER_RIGHT_TAP]: HAND,
  [EngineEvent.POINTER_LONG_PRESS]: HAND,
  [EngineEvent.POINTER_DRAG_START]: HAND,
  [EngineEvent.POINTER_DRAG_MOVE]: HAND,
  [EngineEvent.POINTER_DRAG_END]: HAND,
  [EngineEvent.FREE_GAMEPAD_PRESSED]: stays('a pad at this device'),

  [EngineEvent.PLAYER_TILE_CHANGED]: FROM_THE_PLACE,
  [EngineEvent.PLAYER_FACING_CHANGED]: FROM_THE_PLACE,
  [EngineEvent.PLAYER_ARRIVED]: FROM_THE_PLACE,
  [EngineEvent.PLAYER_BACK]: stays('what comes of it is that nothing hurts them for a moment, which is a state'),
  [EngineEvent.TILE_LET_GO]: FROM_THE_PLACE,
  [EngineEvent.NPC_TILE_CHANGED]: FROM_THE_PLACE,
  [EngineEvent.WALKED_ONTO_TILE]: FROM_THE_PLACE,
  [EngineEvent.WAY_BLOCKED]: FOR_THE_AUTHOR,
  [EngineEvent.TARGET_MISSING]: FOR_THE_AUTHOR,
  [EngineEvent.WORDS_MISSING]: FOR_THE_AUTHOR,
  [EngineEvent.ITEM_MISSING]: FOR_THE_AUTHOR,
  [EngineEvent.LEVEL_UP]: FOR_THE_AUTHOR,

  [EngineEvent.PLAYER_ACTION_PRESSED]: LEADER_ACTS,
  [EngineEvent.TRIGGER_FIRED]: LEADER_ACTS,
  [EngineEvent.EVERYBODY_WANTED]: LEADER_ACTS,
  [EngineEvent.MOVE_ROUTE_FINISHED]: LEADER_ACTS,
  [EngineEvent.FRIEND_JOIN_REQUESTED]: LEADER_ACTS,
  [EngineEvent.FRIEND_LEAVE_REQUESTED]: LEADER_ACTS,
  [EngineEvent.LIST_HALTED]: LEADER_ACTS,
  [EngineEvent.TALK_FINISHED]: LEADER_ACTS,
  [EngineEvent.QUESTION_ANSWERED]: LEADER_ACTS,
  [EngineEvent.ITEM_TAKEN]: LEADER_ACTS,
  [EngineEvent.GOLD_CHANGE_REQUESTED]: LEADER_ACTS,
  [EngineEvent.HEAL_REQUESTED]: LEADER_ACTS,
  [EngineEvent.EQUIP_REQUESTED]: LEADER_ACTS,
  [EngineEvent.UNEQUIP_REQUESTED]: LEADER_ACTS,
  [EngineEvent.EXPERIENCE_GAINED]: LEADER_ACTS,
  [EngineEvent.BAG_ROW_PICKED]: stays('a guest says it as `BagWord`; what comes of it is in the save record'),
  [EngineEvent.FLAG_SET]: LEADER_ACTS,
  [EngineEvent.TRACE_REQUESTED]: LEADER_ACTS,
  [EngineEvent.COUNTER_CHANGED]: LEADER_ACTS,
  [EngineEvent.SKIP_REQUESTED]: stays('a guest says it as `SkipWord`; what comes of it is the state after it'),
  [EngineEvent.SCENE_END_REQUESTED]: stays('nobody sees the map it is said on'),
  [EngineEvent.FRAME_SKIPPED]: stays('the state after a skip says that nobody glides there'),
  [EngineEvent.THING_REMOVED]: stays('the save record names it, and the state says which body is gone'),
  [EngineEvent.ENTITY_DEFEATED]: stays(
    'the hit crosses, the hearts and the bodies are state, and a lost game has an event',
  ),
  [EngineEvent.WAY_OPENED]: stays('`StateSystem` sees the gate open wherever the save record is'),
  [EngineEvent.TASK_DONE]: stays('`TaskSystem` reads it out of the save record'),

  [EngineEvent.TELEPORT_REQUESTED]: NEW_SCENE,
  [EngineEvent.TITLE_REQUESTED]: NEW_SCENE,
  [EngineEvent.NEW_GAME_REQUESTED]: NEW_SCENE,
  [EngineEvent.LOAD_REQUESTED]: NEW_SCENE,
  [EngineEvent.SAVE_LOADED]: NEW_SCENE,

  [EngineEvent.MENU_OPENED]: OWN_PAGE,
  [EngineEvent.MENU_ROW_PICKED]: OWN_PAGE,
  [EngineEvent.MENU_CLOSED]: OWN_PAGE,
  [EngineEvent.MENU_REQUESTED]: OWN_PAGE,
  [EngineEvent.MENU_LEAVE_REQUESTED]: OWN_PAGE,
  [EngineEvent.COMPANY_WANTED]: OWN_PAGE,
  [EngineEvent.QUIT_REQUESTED]: stays('whoever leads says goodbye on the line'),
  [EngineEvent.FULL_SCREEN_REQUESTED]: stays('the screen of this device'),
  [EngineEvent.PLAYER_LEAVES]: OWN_SAVE,
  [EngineEvent.SAVE_REQUESTED]: OWN_SAVE,
  [EngineEvent.SAVE_POINT_REACHED]: OWN_SAVE,
  [EngineEvent.SAVE_WRITTEN]: OWN_SAVE,
  [EngineEvent.SAVE_FAILED]: OWN_SAVE,
  [EngineEvent.SAVE_SLOTS_READ]: OWN_SAVE,
  [EngineEvent.SAVE_LOAD_FAILED]: OWN_SAVE,

  [EngineEvent.SHOW_TEXT_REQUESTED]: {
    crosses: true,
    there: 'opens the box, which each reads at their own pace in their own language',
    except: ({ hold }) => hold === true, // The box of a question: the question opens it on each device.
    read: (raw) => {
      const [text, speaker] = [textIn(raw.text), maybe(raw, 'speaker', textIn)]
      const number = maybe(raw, 'number', countIn)
      return text === null || !speaker || !number ? null : { text, ...speaker, ...number }
    },
  },
  [EngineEvent.DIALOGUE_CLOSED]: {
    crosses: true,
    there: 'closes the box, read or not: the picture goes on',
    read: nothing,
  },
  [EngineEvent.TEXT_READ]: stays('a guest says it as `ReplyWord`; that the box closes crosses'),
  [EngineEvent.DIALOGUE_DISMISS_REQUESTED]: stays('the box that closes says so itself'),
  [EngineEvent.ASK_REQUESTED]: {
    crosses: true,
    there: 'shows the question and its answers',
    read: (raw) => {
      const [prompt, speaker, cancelId] = [
        textIn(raw.prompt),
        maybe(raw, 'speaker', textIn),
        maybe(raw, 'cancelId', nameIn),
      ]
      const options = listIn(raw.options, answerIn, MAX_ANSWERS)
      const number = maybe(raw, 'number', countIn)
      return prompt === null || !options?.length || !speaker || !cancelId || !number
        ? null
        : { prompt, options, ...speaker, ...cancelId, ...number }
    },
  },
  [EngineEvent.ANSWER_PICKED]: stays('a guest says it as `ReplyWord`; the answer that counts crosses'),
  [EngineEvent.ASK_ANSWERED]: {
    crosses: true,
    there: 'marks the answer for a moment and closes the question',
    read: ({ optionId }) => (nameIn(optionId) === null ? null : { optionId: optionId as string }),
  },
  [EngineEvent.ASK_LEAVE_REQUESTED]: stays('a back press of this device; the answer it gives crosses'),
  [EngineEvent.GAME_OVER]: {
    crosses: true,
    there: 'the hero falls, and the page says who decides how it goes on',
    read: nothing,
  },
  [EngineEvent.ENDING_REACHED]: {
    crosses: true,
    there: 'shows the words of the end',
    read: (raw) => {
      const text = textIn(raw.text)
      return text === null ? null : { text }
    },
  },
  [EngineEvent.ITEM_PICKED_UP]: {
    crosses: true,
    there: 'sounds',
    read: (raw) => {
      const [itemId, qty] = [nameIn(raw.itemId), numberIn(raw.qty)]
      const [pickupSound, playerId] = [maybe(raw, 'pickupSound', nameIn), maybe(raw, 'playerId', nameIn)]
      return itemId === null || qty === null || !pickupSound || !playerId
        ? null
        : { itemId, qty, ...pickupSound, ...playerId }
    },
  },
  [EngineEvent.PLAY_SFX_REQUESTED]: {
    crosses: true,
    there: 'sounds',
    read: ({ sound }) => (nameIn(sound) === null ? null : { sound: sound as string }),
  },
  [EngineEvent.SIGN_REQUESTED]: {
    crosses: true,
    there: 'shows it over that head',
    read: (raw) => {
      const [who, picture] = [bodyNameIn(raw.who), maybe(raw, 'picture', spriteIn)]
      return who === null || !isHeadSign(raw.sign) || !picture ? null : { who, sign: raw.sign, ...picture }
    },
  },
  [EngineEvent.ATTACK_SWUNG]: {
    crosses: true,
    there: 'shows the swing and sounds',
    read: (raw) => {
      const [playerId, sound] = [nameIn(raw.playerId), maybe(raw, 'sound', nameIn)]
      return playerId === null || !sound ? null : { playerId, ...sound }
    },
  },
  [EngineEvent.THING_THROWN]: {
    crosses: true,
    there: 'shows it in the air and how it falls into water; where it lands, and that it is gone, is state',
    read: (raw) => {
      const [playerId, placementId, steps] = [nameIn(raw.playerId), nameIn(raw.placementId), countIn(raw.steps)]
      const [aim, into] = [maybe(raw, 'aim', tileIn), maybe(raw, 'into', waterEndIn)]
      if (playerId === null || placementId === null || steps === null || !aim || !into) return null
      return { playerId, placementId, steps, ...aim, ...into }
    },
  },
  [EngineEvent.THING_SPLASHED]: stays('every device says it for itself when it has shown the flight'),
  [EngineEvent.THING_HIT]: {
    crosses: true,
    there: 'ends its flight and shows the stars; the heart and that the enemy stands still come by themselves',
    read: (raw) => {
      const [playerId, placementId, target] = [nameIn(raw.playerId), nameIn(raw.placementId), bodyNameIn(raw.target)]
      const hit = raw.hit === 'heart' || raw.hit === 'stars' ? raw.hit : null
      return playerId === null || placementId === null || !target || !hit
        ? null
        : { playerId, placementId, target, hit }
    },
  },
  [EngineEvent.THING_BROKE]: {
    crosses: true,
    there: 'shows the pieces; that it is gone, and what was in it, is state',
    read: (raw) => {
      const placementId = nameIn(raw.placementId)
      return placementId === null ? null : { placementId }
    },
  },
  [EngineEvent.DAMAGE_DEALT]: {
    crosses: true,
    there: 'blinks, shows the hearts of an enemy and sounds; takes none away',
    read: (raw) => {
      const [target, amount, source] = [bodyNameIn(raw.target), numberIn(raw.amount), maybe(raw, 'source', bodyNameIn)]
      return target === null || amount === null || !source ? null : { target, amount, ...source }
    },
  },
  [EngineEvent.ITEMS_RENEWED]: stays('every device of the run is told of the items themselves, and says it at home'),
  [EngineEvent.INVENTORY_CHANGED]: {
    crosses: true,
    there: 'tells what the player one watches got',
    read: (raw) => {
      const [whose, itemId, qty] = [gained(raw), nameIn(raw.itemId), numberIn(raw.qty)]
      return !whose || itemId === null || qty === null ? null : { ...whose, itemId, qty }
    },
  },
  [EngineEvent.THINGS_CHANGED_HANDS]: {
    crosses: true,
    there: 'tells in one line who gave what to whom',
    read: (raw) => {
      const [way, number, gold] = [handedIn(raw.way), countIn(raw.number), countIn(raw.gold)]
      const [items, to] = [listIn(raw.items, heldIn), maybe(raw, 'to', countIn)]
      const name = maybe(raw, 'name', nameIn)
      if (way === null || number === null || gold === null || items === null || !to || !name) return null
      return { way, number, gold, items, ...to, ...name, ...(raw.isLess === true && { isLess: true }) }
    },
  },
  [EngineEvent.GOLD_CHANGED]: {
    crosses: true,
    there: 'tells what the player one watches got',
    read: (raw) => {
      const [whose, amount] = [gained(raw), numberIn(raw.amount)]
      return !whose || amount === null ? null : { ...whose, amount }
    },
  },
  [EngineEvent.EQUIPMENT_CHANGED]: {
    crosses: true,
    there: 'puts it into the hand and adds up the gear',
    read: ({ playerId, slot, itemId, auto }) => {
      if (nameIn(playerId) === null || !isSlotId(slot) || (itemId !== null && nameIn(itemId) === null)) return null
      return { playerId: playerId as string, slot, itemId: itemId as string | null, ...(auto === true && { auto }) }
    },
  },
  [EngineEvent.MUSIC_CHANGE_REQUESTED]: {
    crosses: true,
    there: 'looks into the save record again, which came before',
    read: ({ music }) => {
      if (music !== null && music !== 'map' && mapMusicError(music) !== null) return null
      return { music: music as MapMusic | null | 'map' }
    },
  },
  [EngineEvent.MOOD_CHANGE_REQUESTED]: {
    crosses: true,
    there: 'looks into the save record again, which came before',
    read: ({ mood }) => (mood === 'map' || isMapMood(mood) ? { mood } : null),
  },
}

function answerIn(value: unknown): { id: string; label: LocalizedText } | null {
  const [id, label] = [nameIn(rawOf(value)?.id), textIn(rawOf(value)?.label)]
  return id === null || label === null ? null : { id, label }
}

/** Something that was said, as it crosses. */
export type Said = { [E in EngineEvent]: readonly [type: E, event: EngineEventMap[E]] }[EngineEvent]

/** Whether the others hear this event. Of a word that is no event of the engine: no. */
export function crosses<E extends EngineEvent>(type: E, event: EngineEventMap[E]): boolean {
  const answer = Object.hasOwn(EVENTS, type) ? (EVENTS[type] as Stays | Crosses<E>) : null
  return answer?.crosses === true && !answer.except?.(event)
}

/** An event that came over the line; `null` for one that never crosses, and for one that is not as it has to be. */
export function saidIn(value: unknown): Said | null {
  if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== 'string') return null
  const type = value[0] as EngineEvent
  const answer = Object.hasOwn(EVENTS, type) ? EVENTS[type] : null
  const raw = rawOf(value[1])
  const event = answer?.crosses && raw ? answer.read(raw) : null
  return event && ([type, event] as unknown as Said)
}
