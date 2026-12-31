import type { FlagValue } from '../types/data/EntityDefinition.ts'
import { type MapMusic, mapMusicError } from '../types/data/MapData.ts'
import type { MapMood } from '../types/data/MapMood.ts'
import type { SlotId } from '../types/data/slots.ts'

/**
 * The record's shape version. Bumped when a reader would need to know
 * which build wrote it; `1` is the world/player split itself, `2` adds
 * the component data of `ComponentSpec.saved` to both halves.
 */
export const SAVE_RECORD_VERSION = 2

/**
 * The player id a host that supplies none gets. One local player is
 * still a player: the browser host and every headless spec land here,
 * and a record with one key is the same shape as a record with four.
 */
export const LOCAL_PLAYER_ID = 'local'

/** Game-scoped flag values, by flag id: one memory for everyone. */
export type FlagValues = Record<string, FlagValue>

/**
 * What components asked to have remembered: component type → whatever that
 * type's `save.read` gave. `unknown` on purpose — only `save.apply` of the
 * same spec knows the shape, and a type this build does not know is kept as
 * it is.
 */
export type SavedComponents = Record<string, unknown>

/**
 * What belongs to the game rather than to a person — and therefore what
 * the host owns in a session with peers (see
 * `docs/concepts/collaboration-and-multiplayer.md`).
 */
export interface WorldRecord {
  /** `scope: 'game'` flag values, by flag id. */
  flags: FlagValues
  /**
   * `scope: 'thing'` flag values: placement id → flag id → value. Keyed
   * by `ObjectPlacement.id` (the {@link PlacementIdComponent} id), so
   * two chests built from one definition are two memories under one
   * flag — which is the whole point of the scope.
   */
  things: Record<string, FlagValues>
  /** Placement ids the world no longer shows (a chest taken, a rock smashed). */
  removedThings: string[]
  /**
   * Placement ids whose list on a defeat ran and has `once` set: they may come
   * back, their list does not. Absent = none. Written only by `TriggerSystem`.
   */
  defeatedOnce?: string[]
  /**
   * The actions with `once` that ran: `<placement id>/<action id>`, with the
   * routine between them where the action is a routine's. A `<placement id>`
   * alone is a whole list that began on entering the map. Absent = none.
   * Written by `EventActionSystem`, and by `TriggerSystem` for the lists.
   */
  doneOnce?: string[]
  /**
   * Map id → what cannot go off again on this visit to it: placement ids of the
   * `auto` things whose list has begun, and of `once` triggers that fired.
   * A load goes on with the visit; whoever comes to a map nobody plays on begins
   * another. Of a map that was left it is the last one. Written only by `TriggerSystem`.
   */
  wentOff?: Record<string, string[]>
  /**
   * Map id → the music an action gave it instead of its own; `null` = none is
   * to play. Absent = every map has its own. Written only by `AudioSystem`.
   */
  mapMusic?: Record<string, MapMusic | null>
  /** Map id → the mood an action gave it instead of its own. Written only by `MoodSystem`. */
  mapMood?: Record<string, MapMood>
  /**
   * Placement id → component data, for specs with `saved: 'world'`. Written only by `captureSnapshot`, but for
   * `carriable`: where a thing was left that can be carried away, see `services/moved-things.ts`.
   */
  components: Record<string, SavedComponents>
}

/** Somebody who comes along: the placed person, by the map they live on and what they are made from. */
export interface FriendRecord {
  mapId: string
  placementId: string
  /** The definition that stood there. Another one there now is somebody else. */
  entityId: string
  /** Whether they help in a fight, as the step said that brought them along; absent = no. */
  helps?: boolean
}

/**
 * What belongs to one person: where they stand, what they carry, what
 * they hold and how they are.
 */
export interface PlayerRecord {
  /** The map this player is on; `null` before the first spawn. */
  mapId: string | null
  tileX: number | null
  tileY: number | null
  facing: string | null
  /**
   * What this player carries: item id → how many. A record, not a list —
   * order is no game fact, and a repeated grant of the same item folds
   * into one entry. An id with none left is absent, never `0`. Written
   * only by `InventorySystem`.
   */
  bag: Record<string, number>
  /** What this player holds, never negative. Written only by `InventorySystem`. */
  gold: number
  /**
   * What this player is using: slot → item id. A slot never holds a copy,
   * it names an id that must be in this player's `bag`; an absent key is
   * an empty slot. A slot id a newer build wrote stays in the object
   * untouched through load and save. Written only by `EquipmentSystem`.
   */
  equipped: Partial<Record<SlotId, string>>
  /**
   * Component data of this player's hero, for specs with `saved: 'player'`
   * (hit points, level, experience). Written only by `captureSnapshot`:
   * while the game runs the live component is the truth, and this is what
   * it was at the last capture.
   */
  components: SavedComponents
  /** Who comes along with this player; absent = nobody. Written only by `CompanionSystem`. */
  friend?: FriendRecord
  /**
   * Who comes along beside {@link friend}, in the order they came. Apart from
   * them, because an app from before there were several reads the one and keeps
   * this as it is. Without a `friend` it says nothing: such an app has said
   * goodbye. Read both with {@link friendsOf}.
   */
  moreFriends?: FriendRecord[]
  /**
   * Whom this player has talked to, by definition id, each one once; absent =
   * nobody yet. Written only by `FlagSystem`.
   */
  talkedTo?: string[]
  /**
   * Ids of the tasks this player has done, each one once; absent = none yet.
   * They stay done, whatever they asked for later. Written only by `TaskSystem`.
   */
  doneTasks?: string[]
  /**
   * What this player last answered to each question, by `questionKey`; absent =
   * nothing yet. Written only by `FlagSystem`.
   */
  answers?: Record<string, string>
  /**
   * What whoever plays on has got from this player since they stopped; absent =
   * nothing. They get back what is still there. Written only by `LeftThingsSystem`.
   */
  leftThings?: LeftThings
}

/** Things one player gave to another: like in a bag, a purse and the slots. */
export interface LeftThings {
  bag: Record<string, number>
  gold: number
  /** What they were using of it. */
  equipped: Partial<Record<SlotId, string>>
}

/**
 * The playthrough's save record: one world, many players.
 *
 * Design: `docs/concepts/save-record.md`.
 */
export interface GameSaveRecord {
  schemaVersion: number
  world: WorldRecord
  players: Record<string, PlayerRecord>
}

/** A player record before that player has ever spawned. */
export function emptyPlayerRecord(): PlayerRecord {
  return {
    mapId: null,
    tileX: null,
    tileY: null,
    facing: null,
    bag: {},
    gold: 0,
    equipped: {},
    components: {},
  }
}

/** A record with nothing remembered yet. */
export function emptySaveRecord(): GameSaveRecord {
  return {
    schemaVersion: SAVE_RECORD_VERSION,
    world: { flags: {}, things: {}, removedThings: [], components: {} },
    players: {},
  }
}

/** A parsed value nobody has checked: an object with any keys. */
type Raw = Record<string, unknown>

/** `value` as an object with keys, or `null` for everything else, arrays included. */
export function asObject(value: unknown): Raw | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null
}

/** The entries of an object, or none. `__proto__` is no name anybody gave a thing, so it is not one of them. */
function entriesOf(value: unknown): [string, unknown][] {
  return Object.entries(asObject(value) ?? {}).filter(([key]) => key !== '__proto__')
}

/** A whole number from 0 up that a sum stays exact with. */
function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0
}

/** Whether `value` can be the version of a record some build wrote. */
export function isRecordVersion(value: unknown): value is number {
  return isCount(value) && value >= 1
}

/**
 * One step per version: what a record of version `n` needs to be one of
 * `n + 1`. A step is pure, takes a record nobody has checked, keeps every
 * key it does not handle and never throws. Version 0 is the flat bag
 * `{ flags }` from before the record had a version.
 */
const MIGRATIONS: Readonly<Record<number, (raw: Raw) => Raw>> = {
  0: ({ flags, ...rest }) => {
    const world = asObject(rest.world) ?? {}
    // The same values under two names; a record with both prefers `world`.
    return { ...rest, world: { ...world, flags: { ...asObject(flags), ...asObject(world.flags) } } }
  },
  1: (raw) => ({
    ...raw,
    world: { components: {}, ...asObject(raw.world) },
    players: Object.fromEntries(
      entriesOf(raw.players).map(([id, player]) => [id, { components: {}, ...asObject(player) }]),
    ),
  }),
}

/**
 * Read any record this, an older or a newer build wrote into the shape
 * this build works with.
 *
 * Lossless and idempotent, the contract `format/migrate-flags.ts` holds
 * for the flag-name → flag-id bridge. The steps of {@link MIGRATIONS} run
 * in order up to {@link SAVE_RECORD_VERSION}; a higher version keeps its
 * number. A key this build does not know stays where it is, in the record,
 * the world and every player. Of a key it does know, a value that makes no
 * sense is left out. Total: junk reads as an empty record.
 */
export function migrateSaveRecord(value: unknown): GameSaveRecord {
  let raw = asObject(value) ?? {}
  const written = isRecordVersion(raw.schemaVersion) ? raw.schemaVersion : 0
  for (let version = written; version < SAVE_RECORD_VERSION; version++) raw = MIGRATIONS[version](raw)
  return {
    ...Object.fromEntries(entriesOf(raw)),
    schemaVersion: Math.max(written, SAVE_RECORD_VERSION),
    world: worldRecordOf(withVisitsOfPlayers(raw)),
    players: Object.fromEntries(entriesOf(raw.players).map(([id, player]) => [id, playerRecordOf(player)])),
  }
}

/**
 * The world of `raw`, with what went off on each map. An older build kept it with the players, each for the map
 * they were on, and knows no other place: where a player has a list, that build wrote the record last.
 */
function withVisitsOfPlayers({ world, players }: Raw): Raw | null {
  const visits: Record<string, string[]> = {}
  for (const [, player] of entriesOf(players)) {
    const { mapId, wentOff } = asObject(player) ?? {}
    if (typeof mapId === 'string' && wentOff !== undefined) {
      visits[mapId] = [...new Set([...(visits[mapId] ?? []), ...idsOf(wentOff)])]
    }
  }
  const known = asObject(world)
  if (Object.keys(visits).length === 0) return known
  return { ...known, wentOff: { ...asObject(known?.wentOff), ...visits } }
}

function visitsOf(value: unknown): Record<string, string[]> {
  return Object.fromEntries(entriesOf(value).map(([mapId, ids]) => [mapId, idsOf(ids)]))
}

function worldRecordOf(value: unknown): WorldRecord {
  const raw = Object.fromEntries(entriesOf(value))
  return {
    ...raw,
    flags: flagValuesOf(raw.flags),
    things: Object.fromEntries(entriesOf(raw.things).map(([id, values]) => [id, flagValuesOf(values)])),
    removedThings: idsOf(raw.removedThings),
    ...('defeatedOnce' in raw ? { defeatedOnce: idsOf(raw.defeatedOnce) } : {}),
    ...('doneOnce' in raw ? { doneOnce: idsOf(raw.doneOnce) } : {}),
    ...('wentOff' in raw ? { wentOff: visitsOf(raw.wentOff) } : {}),
    ...('mapMusic' in raw ? { mapMusic: mapMusicOf(raw.mapMusic) } : {}),
    ...('mapMood' in raw ? { mapMood: mapMoodOf(raw.mapMood) } : {}),
    components: Object.fromEntries(entriesOf(raw.components).map(([id, data]) => [id, savedComponentsOf(data)])),
  }
}

function playerRecordOf(value: unknown): PlayerRecord {
  const { friend: savedFriend, moreFriends: savedMore, wentOff: _, ...raw } = Object.fromEntries(entriesOf(value))
  const friend = friendOf(savedFriend)
  const moreFriends = friend ? othersOf(friend, savedMore) : []
  return {
    ...raw,
    mapId: typeof raw.mapId === 'string' ? raw.mapId : null,
    tileX: isCount(raw.tileX) ? raw.tileX : null,
    tileY: isCount(raw.tileY) ? raw.tileY : null,
    facing: typeof raw.facing === 'string' ? raw.facing : null,
    bag: bagOf(raw.bag),
    gold: isCount(raw.gold) ? raw.gold : 0,
    equipped: equippedOf(raw.equipped),
    components: savedComponentsOf(raw.components),
    ...(friend && { friend }),
    ...(moreFriends.length > 0 && { moreFriends }),
    ...('talkedTo' in raw && { talkedTo: idsOf(raw.talkedTo) }),
    ...('doneTasks' in raw && { doneTasks: idsOf(raw.doneTasks) }),
    ...('answers' in raw && { answers: answersOf(raw.answers) }),
    ...('leftThings' in raw && { leftThings: leftThingsOf(raw.leftThings) }),
  }
}

function leftThingsOf(value: unknown): LeftThings {
  const raw = Object.fromEntries(entriesOf(value))
  return { ...raw, bag: bagOf(raw.bag), gold: isCount(raw.gold) ? raw.gold : 0, equipped: equippedOf(raw.equipped) }
}

/** A friend with all three names, and whatever a newer build wrote beside them. */
function friendOf(value: unknown): FriendRecord | null {
  const raw = Object.fromEntries(entriesOf(value))
  const isWhole = [raw.mapId, raw.placementId, raw.entityId].every((id) => typeof id === 'string' && id !== '')
  return isWhole ? (raw as unknown as FriendRecord) : null
}

/** Everybody else in the line, each once: an older app may have made one of them the `friend`. */
function othersOf(first: FriendRecord, value: unknown): FriendRecord[] {
  const others: FriendRecord[] = []
  for (const friend of Array.isArray(value) ? value.map(friendOf) : []) {
    if (friend && ![first, ...others].some((known) => isSameFriend(known, friend))) others.push(friend)
  }
  return others
}

/** Whether both are the same placed person. */
export function isSameFriend(a: FriendRecord, b: FriendRecord): boolean {
  return a.mapId === b.mapId && a.placementId === b.placementId
}

/** Everybody who comes along with `player`, in the order they came. */
export function friendsOf({ friend, moreFriends = [] }: PlayerRecord): readonly FriendRecord[] {
  return friend ? [friend, ...moreFriends] : []
}

function answersOf(value: unknown): Record<string, string> {
  return Object.fromEntries(entriesOf(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
}

function idsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []
}

function mapMusicOf(value: unknown): Record<string, MapMusic | null> {
  const isMusic = (entry: [string, unknown]): entry is [string, MapMusic | null] =>
    entry[1] === null || mapMusicError(entry[1]) === null
  return Object.fromEntries(entriesOf(value).filter(isMusic))
}

/** A mood of a newer build stays, as it does in a map. */
function mapMoodOf(value: unknown): Record<string, MapMood> {
  return Object.fromEntries(entriesOf(value).filter(([, mood]) => typeof mood === 'string')) as Record<string, MapMood>
}

/** Every entry as it is, whatever its type is called: the check belongs to the spec that applies it. */
function savedComponentsOf(value: unknown): SavedComponents {
  return Object.fromEntries(entriesOf(value))
}

function flagValuesOf(value: unknown): FlagValues {
  const isFlagValue = (v: unknown) => typeof v === 'boolean' || typeof v === 'string' || Number.isFinite(v)
  return Object.fromEntries(entriesOf(value).filter(([, v]) => isFlagValue(v))) as FlagValues
}

/**
 * Keep every slot that names an item id, whatever the slot is called: a
 * key this build does not know is a newer build's slot, and dropping it
 * here would lose the player's gear on the next save.
 */
function equippedOf(value: unknown): Partial<Record<SlotId, string>> {
  return Object.fromEntries(entriesOf(value).filter(([, id]) => typeof id === 'string' && id.length > 0))
}

/** Keep the entries of a stored bag that are whole counts above zero; anything else is not a bag. */
function bagOf(value: unknown): Record<string, number> {
  return Object.fromEntries(
    entriesOf(value).filter((entry): entry is [string, number] => isCount(entry[1]) && entry[1] > 0),
  )
}
