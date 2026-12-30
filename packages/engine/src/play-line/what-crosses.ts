import type { Component } from 'excalibur'
import type * as components from '../components/index.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { isMapMood, mapMusicError, type MapMusic } from '../types/data/index.ts'
import type { HandedWay } from '../types/left-things.ts'
import { isSlotId } from '../types/data/slots.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { bodyNameIn, countIn, listIn, maybe, nameIn, numberIn, type Raw, rawOf, textIn } from './read.ts'

/**
 * What crosses the line when one device leads a run and others show it, and
 * what does not, each with the reason. Both lists name everything there is: a
 * new event or a new component does not compile before somebody has decided.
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
  [EngineEvent.THING_NOT_ERASED]: EDITING,
  [EngineEvent.MAP_EDGE_DRAGGED]: EDITING,
  [EngineEvent.PLACEMENT_SELECTED]: EDITING,
  [EngineEvent.PLACEMENT_CONTEXT_REQUESTED]: EDITING,
  [EngineEvent.PLACEMENT_MOVE_REQUESTED]: EDITING,
  [EngineEvent.PLACEMENT_PUT_BACK_REQUESTED]: EDITING,
  [EngineEvent.PLACEMENT_GRIP_CHANGED]: EDITING,
  [EngineEvent.FRIEND_MOVED]: EDITING,
  [EngineEvent.MAP_CURSOR_KEY]: EDITING,
  [EngineEvent.ARRIVAL_PICK_REQUESTED]: EDITING,
  [EngineEvent.ROUND_STOP_REQUESTED]: EDITING,
  [EngineEvent.WAY_TILE_REQUESTED]: EDITING,
  [EngineEvent.COMMAND_EXECUTED]: EDITING,
  [EngineEvent.COMMAND_REVERTED]: EDITING,
  [EngineEvent.EDITS_SETTLED]: EDITING,
  [EngineEvent.REMOTE_COMMAND_APPLIED]: EDITING,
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
  [EngineEvent.ATTACK_SWUNG]: {
    crosses: true,
    there: 'shows the swing and sounds',
    read: (raw) => {
      const [playerId, sound] = [nameIn(raw.playerId), maybe(raw, 'sound', nameIn)]
      return playerId === null || !sound ? null : { playerId, ...sound }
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

/**
 * How what a component says gets to a device that looks on:
 * - `state`: with the places, twenty times a second; the newest counts;
 * - `whole`: once when it changes, and to whoever comes in or comes back;
 * - `record`: it is the save record, or follows from it;
 * - `files`: every device builds it from the files of the game;
 * - `self`: not at all. Each device has its own, or only the one that leads needs it.
 */
export type Way = 'state' | 'whole' | 'record' | 'files' | 'self'

export interface StateAnswer {
  readonly by: Way
  readonly because: string
}

type ComponentNames<M> = {
  [K in keyof M]: M[K] extends abstract new (...args: never[]) => Component ? K : never
}[keyof M]

const by =
  (way: Way) =>
  (because: string): StateAnswer => ({ by: way, because })
const state = by('state')
const whole = by('whole')
const files = by('files')
const self = by('self')

const EDITOR = self('of the editor')
const DEVICE = self('the hands on this device')
const DRAWN = self('what this device draws, from an event or from another state')
const DECIDING = self('only a system that decides reads it')
const SAVED_THERE = self('the game is saved on the device that leads')
const AUTHORED = files('as the author made it')

export const STATE: { readonly [C in ComponentNames<typeof components>]: StateAnswer } = {
  ActiveLayerComponent: EDITOR,
  ActiveObjectComponent: EDITOR,
  ActiveTerrainComponent: EDITOR,
  ActiveTileComponent: EDITOR,
  ActiveToolComponent: EDITOR,
  ActiveZoneComponent: EDITOR,
  DragIntentComponent: EDITOR,
  EditorModeComponent: EDITOR,
  EditorViewModeComponent: EDITOR,
  MapCursorComponent: EDITOR,
  MapEditorComponent: EDITOR,
  PendingArrivalPickComponent: EDITOR,
  PendingPlacementMoveComponent: EDITOR,
  PendingStopsComponent: EDITOR,
  PendingWayComponent: EDITOR,
  RouteOverlayPoolComponent: EDITOR,
  SelectedPlacementsComponent: EDITOR,
  SelectionHighlightPoolComponent: EDITOR,
  UndoStackComponent: EDITOR,
  WalkPreviewComponent: EDITOR,

  MenuInputComponent: DEVICE,
  MenuHandComponent: DEVICE,
  MenuIntentComponent: DEVICE,
  MutedInputComponent: DEVICE,
  PauseControlComponent: DEVICE,
  PointerGestureSessionComponent: DEVICE,
  TapWalkComponent: DEVICE,
  TouchControlsComponent: DEVICE,
  TouchInputComponent: DEVICE,
  InputSourceComponent: self('what a player asks of a hero; somebody at another device tells it over `play/hands`'),

  BakedChunksComponent: DRAWN,
  CollisionRegionsComponent: DRAWN,
  DepthSortComponent: DRAWN,
  DrawnInFrontComponent: DRAWN,
  EnemyHeartsComponent: DRAWN,
  FigureLayersComponent: DRAWN,
  GainNewsComponent: DRAWN,
  GroundEffectComponent: DRAWN,
  HeroMarkComponent: DRAWN,
  HitBlinkComponent: DRAWN,
  HudStateComponent: DRAWN,
  LungeComponent: DRAWN,
  PlayCameraComponent: DRAWN,
  PlayerNewsComponent: DRAWN,
  SkipOfferComponent: DRAWN,
  SwingArcComponent: DRAWN,
  TalkPlaceComponent: DRAWN,
  TaskNewsComponent: DRAWN,
  WayMarkComponent: DRAWN,
  LearnedComponent: self('which hints the players at this device still need'),
  CombatSessionComponent: self('each device has a clock of its own; the time that is left crosses, not the hour'),
  LooksOnComponent: self('says that this device looks on, and whose eyes it has'),
  PlayerNumberComponent: self('comes from the number that crosses with who is there'),
  LedBodyComponent: self('says that the place of a body comes from the device that leads'),
  PlayerSessionComponent: self('what a system of this device remembers of the last frame'),
  StatsSessionComponent: self('what a system of this device remembers of the last frame'),
  RuntimeModeComponent: self('a scene that looks on is always in a run'),
  MenuStateComponent: self('a page of this device; that the one who leads has one open is `PausedComponent`'),

  AutoDueComponent: DECIDING,
  ReturningThingsComponent: DECIDING,
  DefeatListComponent: DECIDING,
  FriendFightComponent: DECIDING,
  HeroFightComponent: DECIDING,
  HostileRuntimeComponent: DECIDING,
  VisitBegunComponent: DECIDING,
  DoorTakenComponent: DECIDING,
  VisitGoesOnComponent: DECIDING,
  WaitedForComponent: DECIDING,
  ActionRunComponent: self(
    'what a list does is said by events, and that it holds the game up by `ControlLockComponent`',
  ),
  HomeTileComponent: self('where a body goes back to when the run ends, which nobody does who looks on'),
  SpawnOverrideComponent: self('where a hero begins; the places cross'),
  SaveCardsComponent: SAVED_THERE,
  SaveNewsComponent: SAVED_THERE,
  SaveSessionComponent: SAVED_THERE,
  KnockbackComponent: self('the place of a body shows how it is thrown back'),
  MoveRouteComponent: self('the place of a body shows how it is walked'),

  CollisionComponent: AUTHORED,
  CustomDataComponent: AUTHORED,
  DialogueComponent: AUTHORED,
  EntityStatesComponent: AUTHORED,
  EventActionsComponent: AUTHORED,
  HostileComponent: AUTHORED,
  HurtboxComponent: AUTHORED,
  InnComponent: AUTHORED,
  InvulnerableComponent: AUTHORED,
  MovementComponent: AUTHORED,
  NpcRouteComponent: AUTHORED,
  ScriptRefComponent: AUTHORED,
  ShopComponent: AUTHORED,
  SightComponent: AUTHORED,
  SpawnPointComponent: AUTHORED,
  SpriteRefComponent: AUTHORED,
  StatsComponent: AUTHORED,
  TeleportComponent: AUTHORED,
  TileMapPlaneComponent: AUTHORED,
  TriggerComponent: AUTHORED,
  WeaponComponent: AUTHORED,
  WontTalkComponent: AUTHORED,
  PlacementIdComponent: files('the name of a body; one that is dropped on the way says it when it comes'),
  ItemComponent: files('for one that is dropped on the way, item and tile come with the body'),

  GroupStepComponent: self('the edge of the picture on this screen; whoever only looks on is held by none'),

  GameSaveStateComponent: { by: 'record', because: 'it is the save record' },
  EquippedHandComponent: { by: 'record', because: 'what a player has in the hand' },
  CompanionComponent: { by: 'record', because: 'who comes along, and with whom' },

  TileTransformComponent: state('the place, and the tile a body holds for its next step'),
  PlayerActorComponent: state('where a hero looks and whether they walk'),
  FigureComponent: state('where somebody looks and whether they walk'),
  NpcWalkComponent: state('that somebody goes on foot, so that their steps are heard'),
  StatsRuntimeComponent: state('the hearts'),
  InvulnerableUntilComponent: state('how long a hero still blinks'),
  SitsOutComponent: state('how much longer a hero sits out, `leftMs`; what a device draws of it is all in that'),

  DroppedThingComponent: whole('what an enemy left behind, which is in no file'),
  PlayerComponent: whole('which heroes there are, and whose'),
  AskStateComponent: whole('the question that is open, for whoever comes in'),
  DialogueStateComponent: whole('the text that is open, for whoever comes in'),
  CameraFocusComponent: whole('what the camera looks at instead of the hero'),
  TurnComponent: whole('whose number stands on the box'),
  LedSkipComponent: self('what `View.skip` has said'),
  ControlLockComponent: whole('whether a scene is played, which takes the hints away'),
  GameOverStateComponent: whole('that it is over, for whoever comes in'),
  PausedComponent: whole('that whoever leads has paused, saves or has a menu open'),
  TriggerFiredComponent: whole('what goes off no more, so that nobody is told to press there'),
  TitleStateComponent: whole('that whoever leads is choosing a game'),
}
