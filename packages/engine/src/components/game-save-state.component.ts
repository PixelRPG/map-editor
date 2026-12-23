import { Component } from 'excalibur'
import type { ConditionState } from '../types/data/Condition.ts'
import type { FlagValue } from '../types/data/EntityDefinition.ts'
import type { FlagData } from '../types/data/FlagData.ts'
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

/** Source of {@link GameSaveStateComponent.revision}; shared so no two stores ever agree. */
let revisionClock = 0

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
  /** Placement id → component data, for specs with `saved: 'world'`. Written only by `captureSnapshot`. */
  components: Record<string, SavedComponents>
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

/** What a scene with no save record resolves against: every flag at its `initial`. */
export const EMPTY_WORLD: Readonly<WorldRecord> = { flags: {}, things: {}, removedThings: [], components: {} }

/** A player record before that player has ever spawned. */
export function emptyPlayerRecord(): PlayerRecord {
  return { mapId: null, tileX: null, tileY: null, facing: null, bag: {}, gold: 0, equipped: {}, components: {} }
}

/** A record with nothing remembered yet. */
export function emptySaveRecord(): GameSaveRecord {
  return {
    schemaVersion: SAVE_RECORD_VERSION,
    world: { flags: {}, things: {}, removedThings: [], components: {} },
    players: {},
  }
}

/**
 * The value of every declared flag at the start of a playthrough, by id.
 *
 * Thing-scoped flags are listed here too: the value is what a placement
 * that has never written falls back to, which is what
 * {@link resolvedFlagView} layers under a placement's own entry.
 */
export function initialFlagValues(flags: readonly FlagData[] | undefined): FlagValues {
  const out: FlagValues = {}
  for (const flag of flags ?? []) out[flag.id] = flag.initial
  return out
}

/** A fresh record for a project whose flags are `flags`. */
export function initialSaveRecord(flags: readonly FlagData[] | undefined): GameSaveRecord {
  const record = emptySaveRecord()
  record.world.flags = initialFlagValues(flags)
  return record
}

/**
 * The old flat shape: `{ flags: Record<flagId, FlagValue> }` — no
 * `world`, no `players`, no `schemaVersion`.
 */
interface LegacySaveRecord {
  flags?: unknown
}

/**
 * Read any record this or an older build wrote into the current shape.
 *
 * Lossless and idempotent, the contract `format/migrate-flags.ts` holds
 * for the flag-name → flag-id bridge: a flat bag becomes `world.flags`
 * verbatim, and version 1 becomes version 2 by gaining the two empty
 * `components` containers. Nothing is dropped and nothing
 * is renamed, so a reader never has to decide whether a value it does
 * not recognise was a flag.
 */
export function migrateSaveRecord(value: unknown): GameSaveRecord {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return emptySaveRecord()
  const raw = value as Partial<GameSaveRecord> & LegacySaveRecord
  const out = emptySaveRecord()
  // A newer build's record keeps its version: a reader reads what it
  // understands and leaves the rest alone rather than rewriting it down.
  if (Number.isInteger(raw.schemaVersion)) out.schemaVersion = Math.max(SAVE_RECORD_VERSION, Number(raw.schemaVersion))
  // The flat bag and the new `world.flags` are the same values under two
  // names; a record carrying both prefers `world`, which is the one this
  // build writes.
  out.world.flags = { ...flagValuesOf(raw.flags), ...flagValuesOf(raw.world?.flags) }
  const things = raw.world?.things
  if (things != null && typeof things === 'object' && !Array.isArray(things)) {
    for (const [placementId, values] of Object.entries(things as Record<string, unknown>)) {
      out.world.things[placementId] = flagValuesOf(values)
    }
  }
  if (Array.isArray(raw.world?.removedThings)) {
    out.world.removedThings = raw.world.removedThings.filter((id): id is string => typeof id === 'string')
  }
  out.world.components = Object.fromEntries(
    Object.entries(savedComponentsOf(raw.world?.components)).map(([id, data]) => [id, savedComponentsOf(data)]),
  )
  const players = raw.players
  if (players != null && typeof players === 'object' && !Array.isArray(players)) {
    for (const [playerId, record] of Object.entries(players as Record<string, unknown>)) {
      out.players[playerId] = playerRecordOf(record)
    }
  }
  return out
}

function flagValuesOf(value: unknown): FlagValues {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: FlagValues = {}
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    const t = typeof v
    if (t === 'boolean' || t === 'string' || (t === 'number' && Number.isFinite(v))) out[key] = v as FlagValue
  }
  return out
}

function playerRecordOf(value: unknown): PlayerRecord {
  const out = emptyPlayerRecord()
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return out
  const raw = value as Record<string, unknown>
  if (typeof raw.mapId === 'string') out.mapId = raw.mapId
  if (typeof raw.tileX === 'number' && Number.isFinite(raw.tileX)) out.tileX = raw.tileX
  if (typeof raw.tileY === 'number' && Number.isFinite(raw.tileY)) out.tileY = raw.tileY
  if (typeof raw.facing === 'string') out.facing = raw.facing
  out.bag = bagOf(raw.bag)
  out.equipped = equippedOf(raw.equipped)
  out.components = savedComponentsOf(raw.components)
  if (typeof raw.gold === 'number' && Number.isFinite(raw.gold)) out.gold = Math.max(0, Math.trunc(raw.gold))
  return out
}

/** Every entry as it is, whatever its type is called: the check belongs to the spec that applies it. */
function savedComponentsOf(value: unknown): SavedComponents {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value))
}

/**
 * Keep every slot that names an item id, whatever the slot is called: a
 * key this build does not know is a newer build's slot, and dropping it
 * here would lose the player's gear on the next save.
 */
function equippedOf(value: unknown): Partial<Record<SlotId, string>> {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, string> = {}
  for (const [slot, id] of Object.entries(value as Record<string, unknown>)) {
    if (typeof id === 'string' && id.length > 0) out[slot] = id
  }
  return out
}

/** Keep the entries of a stored bag that are whole counts above zero; anything else is not a bag. */
function bagOf(value: unknown): Record<string, number> {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, number> = {}
  for (const [id, qty] of Object.entries(value as Record<string, unknown>)) {
    if (typeof qty === 'number' && Number.isInteger(qty) && qty > 0) out[id] = qty
  }
  return out
}

/**
 * What one placement sees: the world's game-scoped values with that
 * placement's thing-scoped values layered on top.
 *
 * This is the view `StateSystem` hands the pure `evaluateCondition`, and
 * the reason that function stays ignorant of placements, scopes and the
 * ECS — it reads `state.flags` and nothing else, which is what keeps it
 * usable from the editor with no engine running.
 *
 * `placementId` `null` (an entity that is not a placement) yields the
 * world's values unlayered: a thing-scoped flag read with no owner falls
 * back to the shared value, which is what every build did before the
 * split.
 */
export function resolvedFlagView(world: WorldRecord, placementId: string | null): Readonly<FlagValues> {
  const own = placementId == null ? undefined : world.things[placementId]
  if (!own) return world.flags
  return { ...world.flags, ...own }
}

/** What the session carries, as a condition sees it. */
export interface HeldView {
  bag: Readonly<Record<string, number>>
  gold: number
}

/** What a scene with no save record holds. */
export const EMPTY_HELD: Readonly<HeldView> = { bag: {}, gold: 0 }

/**
 * What the whole session carries: every player's bag folded into one,
 * the highest quantity per item id, and the highest gold. A door opens
 * if someone in the session has the key, and it does not flicker as
 * players move. Built once per record revision, never per frame.
 */
export function heldView(players: Readonly<Record<string, PlayerRecord>>): HeldView {
  const bag: Record<string, number> = {}
  let gold = 0
  for (const player of Object.values(players)) {
    for (const [id, qty] of Object.entries(player.bag)) if (qty > (bag[id] ?? 0)) bag[id] = qty
    if (player.gold > gold) gold = player.gold
  }
  return { bag, gold }
}

/** What ONE player carries: the view a condition addressed to a person ("you may pass") reads. */
export function playerHeldView(players: Readonly<Record<string, PlayerRecord>>, playerId: string): HeldView {
  const own = players[playerId]
  return own ? { bag: own.bag, gold: own.gold } : EMPTY_HELD
}

/**
 * The session's held view for a store, or the empty one when the scene has
 * no record. The ONE place the union is built: a spawn and `StateSystem`
 * both call it, so a thing never resolves differently when it appears.
 */
export function heldViewOf(store: Pick<GameSaveStateComponent, 'players'> | null | undefined): HeldView {
  return store ? heldView(store.players) : EMPTY_HELD
}

/** The whole state a condition reads for one placement: its flag view plus what is held. */
export function conditionStateFor(world: WorldRecord, placementId: string | null, held: HeldView): ConditionState {
  return { flags: resolvedFlagView(world, placementId), bag: held.bag, gold: held.gold }
}

/**
 * The save half of a runtime snapshot: what a playtest driver reads back
 * over D-Bus `GetStatus` → `runtime`.
 *
 * Deliberately a copy all the way down. A driver holds a snapshot across
 * frames and compares it with the next one; handing out the live record
 * would make both reads the same object and every comparison pass.
 *
 * `flags` keeps the flat game-scoped shape every existing driver reads,
 * and the rest of the record sits beside it rather than inside it — see
 * `docs/concepts/save-record.md`.
 */
export interface SaveSnapshot {
  flags: FlagValues
  thingFlags: Record<string, FlagValues>
  removedThings: string[]
  players: Record<string, PlayerRecord>
  localPlayerId: string
}

/** Read {@link GameSaveRecord} out as a {@link SaveSnapshot}; `null` reads as empty. */
export function saveSnapshot(record: GameSaveRecord | undefined | null, localPlayerId: string): SaveSnapshot {
  const source = record ?? emptySaveRecord()
  return {
    flags: { ...source.world.flags },
    thingFlags: Object.fromEntries(Object.entries(source.world.things).map(([id, values]) => [id, { ...values }])),
    removedThings: [...source.world.removedThings],
    players: Object.fromEntries(
      Object.entries(source.players).map(([id, player]) => [
        id,
        {
          ...player,
          bag: { ...player.bag },
          equipped: { ...player.equipped },
          components: structuredClone(player.components),
        },
      ]),
    ),
    localPlayerId,
  }
}

/**
 * The playthrough's save state, on the session singleton.
 *
 * It holds the **save record**: `world` — the flag values `set-flag`
 * actions write and `EntityState.when` conditions read, the per-placement
 * values a `scope: 'thing'` flag resolves to, and the things the world no
 * longer shows — plus `players[playerId]`, where each person's position
 * lives. The split is what lets "the gate is open" be one fact for
 * everyone while "where I am standing" is one fact per person, and what
 * makes "who may write this" a question with an answer once peers join.
 *
 * Runtime state, deliberately not persisted: a playtest starts from the
 * project's `initial` values. Writing the record to disk is a separate
 * round — see `docs/concepts/save-record.md`.
 *
 * `players[id].bag` and `.gold` are written by `InventorySystem` and by
 * nothing else, `players[id].equipped` by `EquipmentSystem` alone, and both `components` containers by
 * `captureSnapshot`. See `docs/concepts/game-systems.md`.
 */
export class GameSaveStateComponent extends Component {
  public readonly record: GameSaveRecord

  /** See {@link revision}; only {@link commit} (and construction) writes it. */
  private _revision = ++revisionClock

  /**
   * Which version of the record a reader last looked at. It changes on
   * every accepted write and is drawn from a clock shared by every store,
   * so a REPLACED store (a restart) never repeats a value an entity has
   * already seen. Runtime only — never part of {@link GameSaveRecord}.
   */
  public get revision(): number {
    return this._revision
  }

  /**
   * The one way to change the record. Applies `change`, compares the
   * record before and after, and moves {@link revision} only when
   * something actually differs — so a writer cannot forget to raise it,
   * and a write of an equal value costs its readers nothing.
   *
   * @returns whether the record changed.
   */
  public commit(change: (record: GameSaveRecord) => void): boolean {
    const before = JSON.stringify(this.record)
    change(this.record)
    if (JSON.stringify(this.record) === before) return false
    this._revision = ++revisionClock
    return true
  }

  /**
   * Built from a record (normally {@link initialSaveRecord}), or empty.
   * Anything a previous build may have written goes through
   * {@link migrateSaveRecord} first, so the component never holds a
   * half-shaped record.
   */
  constructor(record?: GameSaveRecord | FlagValues) {
    super()
    this.record = record === undefined ? emptySaveRecord() : migrateSaveRecord(record)
  }

  /** The world half: everyone's memory. */
  public get world(): WorldRecord {
    return this.record.world
  }

  /** Every player's record, by player id. */
  public get players(): Record<string, PlayerRecord> {
    return this.record.players
  }

  /**
   * Game-scoped flag values. Kept as `flags` because that is what the
   * runtime snapshot, the playtest drivers and the condition docs have
   * always called this bag; it is `record.world.flags`, not a copy.
   */
  public get flags(): FlagValues {
    return this.record.world.flags
  }

  /** `players[playerId]`, created empty on first ask. */
  public playerRecord(playerId: string): PlayerRecord {
    const existing = this.record.players[playerId]
    if (existing) return existing
    // Creating the record is a write like any other: it goes through `commit`.
    this.commit((record) => {
      record.players[playerId] = emptyPlayerRecord()
    })
    return this.record.players[playerId]
  }
}
