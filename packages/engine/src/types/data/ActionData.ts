import { type Condition, isDraftCondition } from './Condition.ts'
import { isLocalizedText, type LocalizedText } from './LocalizedText.ts'
import type { MapMood } from './MapMood.ts'
import { type MoveStep, moveStepsError } from './move-route.ts'
import { isSlotId, type SlotId } from './slots.ts'

/**
 * One entry in an event's ordered action list — the reduced
 * "event page" body. Discriminated on `type`; each entry carries a stable
 * `id` so the editor can reorder / address entries and peers converge on
 * the same list (transport rule: stable ids as keys).
 *
 * Stored inside an {@link EntityDefinition} as the `actions` component's
 * data (`{ type: 'actions', actions: ActionData[] }`), paired with a
 * `trigger` component that decides WHEN the list runs. Kept intentionally
 * small + JSON-serialisable — the runtime {@link EventActionSystem} maps
 * each entry onto an engine event.
 */
export type ActionData = ActionBody & {
  /**
   * Runs the first time the list gets to it, and is passed over from then on:
   * a gift that is given once. Kept in the save for each thing on the map
   * (`WorldRecord.doneOnce`); a list no thing owns (an item's use) does it every time.
   * On a `take-item` in the "then" of an `if` that asks for the item it also answers the `if` from then on.
   */
  once?: boolean
}

type ActionBody =
  | { id: string; type: 'show-text'; text: LocalizedText; speaker?: LocalizedText }
  /** Takes the hero to a tile of a map. `''` is a step nobody picked a map for yet: it loads and does nothing. */
  | { id: string; type: 'teleport'; targetMapId: string; targetTileX: number; targetTileY: number; facing?: string }
  | { id: string; type: 'give-item'; itemId: string; qty?: number }
  | { id: string; type: 'take-item'; itemId: string; qty?: number }
  | { id: string; type: 'change-gold'; amount: number }
  | { id: string; type: 'set-flag'; flag: string; value: boolean | number | string }
  | { id: string; type: 'change-counter'; flag: string; amount: number }
  | { id: string; type: 'play-sfx'; sound: string }
  /**
   * Other music on the map the run is on, from here on and for the whole
   * playthrough, until another such step. An area with music of its own keeps
   * it. With no sound picked yet (`''`) it loads and does nothing.
   */
  | {
      id: string
      type: 'change-music'
      to: MusicChange
      /** The sound of the bank when `to` is `'sound'`. */
      soundId?: string
    }
  /**
   * Another mood on the map the run is on, as `change-music` has other music.
   * A mood of a newer version stays in the file and does nothing.
   */
  | { id: string; type: 'change-mood'; mood: MapMood | typeof AS_THE_MAP }
  /**
   * A small picture over somebody's head for about a second, like a sound one
   * sees. The list goes on at once, and nothing of it is kept. With nobody or no
   * picture picked yet it loads and does nothing, as does a sign of a newer version.
   */
  | {
      id: string
      type: 'show-sign'
      target: SignTarget
      /** Over whom when `target` is `'placement'`, on the map the run is on. */
      targetPlacementId?: string
      sign: HeadSign
      /** The picture when `sign` is `'own'`. */
      spriteSetId?: string
      spriteId?: number
    }
  /**
   * The player who started it leaves a picture on each of the next `tiles` they
   * walk off: flour, mud, wet feet. The list goes on at once. It is in no save, so
   * a floor is clean after a load. With no picture picked yet it does nothing.
   */
  | { id: string; type: 'leave-trace'; spriteSetId?: string; spriteId?: number; tiles: number }
  | { id: string; type: 'wait'; ms: number }
  | { id: string; type: 'heal'; amount: number | 'full' }
  | { id: string; type: 'open-bag' }
  /** A rest point: the game saves itself once the whole list is over. */
  | { id: string; type: 'save-game' }
  | { id: string; type: 'equip'; itemId: string; playerId?: string }
  | { id: string; type: 'unequip'; slot: SlotId; playerId?: string }
  | {
      id: string
      type: 'ask'
      prompt: LocalizedText
      options: AskOption[]
      /** The option a cancel press (Escape / back / controller B) picks; no cancel when absent. */
      cancelOptionId?: string
    }
  | {
      id: string
      type: 'if'
      /** The same union an {@link EntityState} asks — leaves plus one level of all / any / not. */
      condition: Condition
      then: ActionData[]
      /**
       * What runs when the condition does not hold; absent means "and
       * nothing if not". Spelled `otherwise` because `else` is a reserved
       * word and this shape is read by hand in TS and in JSON alike.
       */
      otherwise?: ActionData[]
    }
  | { id: string; type: 'repeat'; times: number; actions: ActionData[] }
  | { id: string; type: 'stop' }
  /**
   * The story is over: `text` (absent or empty = "The End"), then who made the
   * game, then the title page. Nothing after it runs, in no list of the run.
   */
  | { id: string; type: 'end-game'; text?: LocalizedText }
  /**
   * Runs a routine of the project (`GameProjectData.routines`) here and
   * carries on after it. `''` is a call nobody picked a routine for yet:
   * it loads and does nothing.
   */
  | { id: string; type: 'call-routine'; routineId: string }
  /**
   * Points the play camera at something, then carries on. A look with no
   * target picked yet (`''` or no tile) loads and does nothing.
   */
  | {
      id: string
      type: 'camera-look-at'
      target: CameraLookTarget
      /** The thing to look at when `target` is `'placement'`, on the map the run is on. */
      targetPlacementId?: string
      /** The tile to look at when `target` is `'tile'`. */
      tileX?: number
      tileY?: number
      /** How long the camera takes to get there; absent = {@link CAMERA_EASE_DEFAULT_MS}. */
      easeMs?: number
      /** How long the list waits once it is there; absent = {@link CAMERA_HOLD_DEFAULT_MS}. */
      holdMs?: number
    }
  /**
   * Makes somebody walk. With no target picked yet (`''`) or no steps it
   * loads and does nothing.
   */
  | {
      id: string
      type: 'move-route'
      target: MoveRouteTarget
      /** Who walks when `target` is `'placement'`, on the map the run is on. */
      targetPlacementId?: string
      steps: MoveStep[]
      /** Whether the list waits until the walk is over; absent = it does. */
      wait?: boolean
      /** Walk through walls, things and people; absent = they are in the way. */
      throughWalls?: boolean
    }
  /**
   * Somebody is gone from here on, for the whole playthrough, like a chest that
   * was taken: any thing on the map, not only people. With nobody picked yet
   * (`''`) it loads and does nothing.
   */
  | {
      id: string
      type: 'go-away'
      target: GoAwayTarget
      /** Who goes when `target` is `'placement'`, on the map the run is on. */
      targetPlacementId?: string
    }
  /**
   * Somebody comes along with the player who started the run, through doors
   * too, behind those who do already. With nobody picked yet (`''`) it
   * loads and does nothing, as it does while the `companion` system is off.
   */
  | {
      id: string
      type: 'friend-join'
      target: FriendTarget
      /** Who comes along when `target` is `'placement'`, on the map the run is on. */
      targetPlacementId?: string
      /** Whether they help in a fight; absent = no, as before there was this choice. */
      helps?: boolean
    }
  /** Who came along goes home: they stand there again after the next door. */
  | {
      id: string
      type: 'friend-leave'
      /** Absent = everybody. */
      target?: GoodbyeTarget
      /** Who goes home when `target` is `'person'`, by definition id: they may live on another map. */
      entityId?: string
    }

/** What a step says that gives a map back its own music or mood. */
export const AS_THE_MAP = 'map'

/** What a `change-music` asks for: a sound, no music at all, or what the map itself has. */
export type MusicChange = 'sound' | 'silence' | typeof AS_THE_MAP

export const MUSIC_CHANGES: readonly MusicChange[] = ['sound', 'silence', AS_THE_MAP]

/** Who a `go-away` takes off the map: whoever has the list, or a thing picked on the map. */
export type GoAwayTarget = 'this' | 'placement'

export const GO_AWAY_TARGETS: readonly GoAwayTarget[] = ['this', 'placement']

/** Who a `friend-join` brings along: whoever has the list, or a thing picked on the map. */
export type FriendTarget = 'this' | 'placement'

/** Who a `friend-leave` sends home, other than everybody: whoever has the list, or a chosen person. */
export type GoodbyeTarget = 'this' | 'person'

export const GOODBYE_TARGETS: readonly GoodbyeTarget[] = ['this', 'person']

export const FRIEND_TARGETS: readonly FriendTarget[] = ['this', 'placement']

/** For how many tiles a `leave-trace` can last, and how many a new one does. */
export const TRACE_MAX_TILES = 20
export const TRACE_DEFAULT_TILES = 8

/** Over whose head a `show-sign` is: the thing whose list runs, the player who started it, or another thing. */
export type SignTarget = 'this' | 'player' | 'placement'

export const SIGN_TARGETS: readonly SignTarget[] = ['this', 'player', 'placement']

/** The signs every game has, and `own` for a picture of one of its sheets. */
export const HEAD_SIGNS = ['heart', 'note', 'exclamation', 'question', 'bubble', 'own'] as const

export type HeadSign = (typeof HEAD_SIGNS)[number]

export function isHeadSign(value: unknown): value is HeadSign {
  return (HEAD_SIGNS as readonly unknown[]).includes(value)
}

/** Who a `move-route` walks: the thing whose list runs, the player who started it, or another thing. */
export type MoveRouteTarget = 'this' | 'player' | 'placement'

export const MOVE_ROUTE_TARGETS: readonly MoveRouteTarget[] = ['this', 'player', 'placement']

/** What a `camera-look-at` points at: a thing on the map, a tile, or the hero again. */
export type CameraLookTarget = 'placement' | 'tile' | 'player'

export const CAMERA_LOOK_TARGETS: readonly CameraLookTarget[] = ['placement', 'tile', 'player']

/** Travel time of a `camera-look-at` that names none, and the longest it may name. */
export const CAMERA_EASE_DEFAULT_MS = 400
export const CAMERA_EASE_MAX_MS = 2000

/** Standing time of a `camera-look-at` that names none, and the longest it may name. */
export const CAMERA_HOLD_DEFAULT_MS = 600
export const CAMERA_HOLD_MAX_MS = 10000

/** One answer of an `ask`: the row's label and the list that runs when it is picked. */
export interface AskOption {
  id: string
  label: LocalizedText
  actions: ActionData[]
}

/** Fewest and most answers an `ask` may offer. */
export const ASK_MIN_OPTIONS = 2
export const ASK_MAX_OPTIONS = 4

/**
 * How deep lists may nest: the root list is depth 0, the body of a block
 * in it is depth 1. Eight is far past what a scene a child writes needs
 * and shallow enough that a validator message stays readable.
 */
export const BLOCK_MAX_DEPTH = 8

/** Most turns a `repeat` may take; a whole number from 0 up, so no authored loop can hang. */
export const REPEAT_MAX_TIMES = 99

/**
 * Most steps one run may execute before the sequencer ends it. Far past
 * any hand-authored scene and well inside a `repeat` of `repeat`s —
 * reaching it is a bug in the list, and it ends with a log rather than a
 * frozen tick. Distinct from the per-tick budget, which only decides
 * when a run yields to the next frame.
 */
export const MAX_STEPS_PER_RUN = 20000

/** An action that holds another list; everything else is a step. */
export type BlockAction = Extract<ActionData, { type: 'if' | 'repeat' | 'ask' }>

/** Whether this action holds lists of its own — the one place the block set is named. */
export function isBlockAction(action: ActionData): action is BlockAction {
  return action.type === 'if' || action.type === 'repeat' || action.type === 'ask'
}

/**
 * Every list a block holds, in authoring order. One reader for the
 * validator, the usage scans and the editor, so a block type added later
 * cannot be forgotten by half of them.
 */
export function blockBodies(action: ActionData): ActionData[][] {
  switch (action.type) {
    case 'if':
      return action.otherwise === undefined ? [action.then] : [action.then, action.otherwise]
    case 'repeat':
      return [action.actions]
    case 'ask':
      return action.options.map((option) => option.actions)
    default:
      return []
  }
}

/** One nested list of a raw action, by the name a path gives it. */
export interface RawBlockBody {
  /** `then` / `otherwise` of an `if`, `actions` of a `repeat`, an answer's id of an `ask`. */
  body: string
  /** The list as read; may be anything. */
  list: unknown
}

/**
 * Every nested list of a RAW action, as read from a project file that may
 * hold anything. {@link blockBodies} is for data that has already passed
 * {@link isActionData}; the format walkers (flag and item usages, the
 * text scan, the flag-name migration) run before that and must not throw
 * on half a shape, so they share this reader rather than each naming the
 * block types themselves. Entries that are not lists are returned as they
 * are — every caller already checks.
 */
export function rawBlockBodies(value: unknown): unknown[] {
  return rawNamedBodies(value).map(({ list }) => list)
}

/** {@link rawBlockBodies} with the name of each body, for a walker that reports a path. */
export function rawNamedBodies(value: unknown): RawBlockBody[] {
  if (value == null || typeof value !== 'object') return []
  const a = value as Record<string, unknown>
  switch (a.type) {
    case 'if':
      return [
        { body: 'then', list: a.then },
        { body: 'otherwise', list: a.otherwise },
      ]
    case 'repeat':
      return [{ body: 'actions', list: a.actions }]
    case 'ask':
      return Array.isArray(a.options)
        ? a.options.map((raw: { id?: unknown; actions?: unknown } | null) => ({
            body: typeof raw?.id === 'string' ? raw.id : '',
            list: raw?.actions,
          }))
        : []
    default:
      return []
  }
}

/** The condition a raw `if` asks, or `undefined` for anything else — the walkers' other half of {@link rawBlockBodies}. */
export function rawBlockCondition(value: unknown): unknown {
  if (value == null || typeof value !== 'object') return undefined
  const a = value as Record<string, unknown>
  return a.type === 'if' ? a.condition : undefined
}

/**
 * All action `type` discriminants the editor's "Add action" menu offers,
 * in the order it lists them (the editor groups them into sections but
 * keeps this order inside each one).
 */
export const ACTION_TYPES: readonly ActionData['type'][] = [
  'show-text',
  'ask',
  'set-flag',
  'change-counter',
  'give-item',
  'take-item',
  'change-gold',
  'heal',
  'equip',
  'unequip',
  'open-bag',
  'save-game',
  'teleport',
  'play-sfx',
  'show-sign',
  'leave-trace',
  'change-music',
  'change-mood',
  'wait',
  'camera-look-at',
  'move-route',
  'go-away',
  'friend-join',
  'friend-leave',
  'end-game',
  'if',
  'repeat',
  'stop',
  'call-routine',
]

/**
 * Whether a list may hold `value`. An action of a type this version does not
 * know passes: a newer one wrote it, so it is kept, a run goes past it, and
 * `unknownActionTypes` names it. One of a known type has to be well formed.
 */
export function isActionData(value: unknown): value is ActionData {
  if (value == null || typeof value !== 'object') return false
  const a = value as Record<string, unknown>
  if (typeof a.id !== 'string' || typeof a.type !== 'string') return false
  if (a.once !== undefined && typeof a.once !== 'boolean') return false
  switch (a.type) {
    case 'show-text':
      return isLocalizedText(a.text) && (a.speaker === undefined || isLocalizedText(a.speaker))
    case 'teleport':
      return typeof a.targetMapId === 'string' && typeof a.targetTileX === 'number' && typeof a.targetTileY === 'number'
    case 'give-item':
    case 'take-item':
      return typeof a.itemId === 'string'
    case 'change-gold':
      return typeof a.amount === 'number' && Number.isFinite(a.amount)
    case 'set-flag':
      return (
        typeof a.flag === 'string' &&
        (typeof a.value === 'boolean' || typeof a.value === 'number' || typeof a.value === 'string')
      )
    case 'change-counter':
      return typeof a.flag === 'string' && typeof a.amount === 'number' && Number.isFinite(a.amount)
    case 'play-sfx':
      return typeof a.sound === 'string'
    case 'change-music':
      return MUSIC_CHANGES.includes(a.to as MusicChange) && (a.soundId === undefined || typeof a.soundId === 'string')
    case 'change-mood':
      return typeof a.mood === 'string'
    case 'show-sign':
      return (
        SIGN_TARGETS.includes(a.target as SignTarget) &&
        (a.targetPlacementId === undefined || typeof a.targetPlacementId === 'string') &&
        typeof a.sign === 'string' &&
        (a.spriteSetId === undefined || typeof a.spriteSetId === 'string') &&
        (a.spriteId === undefined || typeof a.spriteId === 'number')
      )
    case 'leave-trace':
      return (
        typeof a.tiles === 'number' &&
        (a.spriteSetId === undefined || typeof a.spriteSetId === 'string') &&
        (a.spriteId === undefined || typeof a.spriteId === 'number')
      )
    case 'wait':
      return typeof a.ms === 'number'
    case 'heal':
      return a.amount === 'full' || (typeof a.amount === 'number' && Number.isFinite(a.amount) && a.amount > 0)
    case 'open-bag':
    case 'save-game':
      return true
    case 'equip':
      return typeof a.itemId === 'string' && (a.playerId === undefined || typeof a.playerId === 'string')
    case 'unequip':
      return isSlotId(a.slot) && (a.playerId === undefined || typeof a.playerId === 'string')
    case 'ask':
      return (
        isLocalizedText(a.prompt) &&
        Array.isArray(a.options) &&
        a.options.every(isAskOption) &&
        (a.cancelOptionId === undefined || typeof a.cancelOptionId === 'string')
      )
    case 'if':
      // A branch that is not a list of valid actions fails the whole
      // block: half a shape would run its `then` and silently skip the
      // rest, which is worse than refusing to load it.
      return (
        isDraftCondition(a.condition) &&
        isActionList(a.then) &&
        (a.otherwise === undefined || isActionList(a.otherwise))
      )
    case 'repeat':
      return isRepeatTimes(a.times) && isActionList(a.actions)
    case 'stop':
      return true
    case 'go-away':
      return (
        GO_AWAY_TARGETS.includes(a.target as GoAwayTarget) &&
        (a.targetPlacementId === undefined || typeof a.targetPlacementId === 'string')
      )
    case 'friend-leave':
      return (
        (a.target === undefined || GOODBYE_TARGETS.includes(a.target as GoodbyeTarget)) &&
        (a.entityId === undefined || typeof a.entityId === 'string')
      )
    case 'friend-join':
      return (
        FRIEND_TARGETS.includes(a.target as FriendTarget) &&
        (a.helps === undefined || typeof a.helps === 'boolean') &&
        (a.targetPlacementId === undefined || typeof a.targetPlacementId === 'string')
      )
    case 'end-game':
      return a.text === undefined || isLocalizedText(a.text)
    case 'call-routine':
      // Any text, like an item id: an unpicked or removed routine must not
      // make the project unopenable, and the sequencer skips both.
      return typeof a.routineId === 'string'
    case 'camera-look-at':
      // The target may still be unpicked; the sequencer skips such a look.
      return (
        CAMERA_LOOK_TARGETS.includes(a.target as CameraLookTarget) &&
        (a.targetPlacementId === undefined || typeof a.targetPlacementId === 'string') &&
        (a.tileX === undefined || Number.isInteger(a.tileX)) &&
        (a.tileY === undefined || Number.isInteger(a.tileY)) &&
        isOptionalMs(a.easeMs, CAMERA_EASE_MAX_MS) &&
        isOptionalMs(a.holdMs, CAMERA_HOLD_MAX_MS)
      )
    case 'move-route':
      // The target may still be unpicked and the steps empty; the sequencer skips both.
      return (
        MOVE_ROUTE_TARGETS.includes(a.target as MoveRouteTarget) &&
        (a.targetPlacementId === undefined || typeof a.targetPlacementId === 'string') &&
        moveStepsError(a.steps) === null &&
        (a.wait === undefined || typeof a.wait === 'boolean') &&
        (a.throughWalls === undefined || typeof a.throughWalls === 'boolean')
      )
    default:
      return a.type !== '' && !(ACTION_TYPES as readonly string[]).includes(a.type)
  }
}

function isOptionalMs(value: unknown, max: number): boolean {
  return value === undefined || (typeof value === 'number' && value >= 0 && value <= max)
}

function isActionList(value: unknown): value is ActionData[] {
  return Array.isArray(value) && value.every((entry) => isActionData(entry))
}

/** A whole number of turns inside the cap; a `repeat` of 0 is legal and runs nothing. */
function isRepeatTimes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= REPEAT_MAX_TIMES
}

function isAskOption(value: unknown): value is AskOption {
  if (value == null || typeof value !== 'object') return false
  const o = value as Record<string, unknown>
  return (
    typeof o.id === 'string' &&
    isLocalizedText(o.label) &&
    Array.isArray(o.actions) &&
    o.actions.every((entry) => isActionData(entry))
  )
}
