import { Component } from 'excalibur'
import {
  emptySaveRecord,
  type FlagValues,
  friendsOf,
  type GameSaveRecord,
  type PlayerRecord,
  type WorldRecord,
} from '../format/save-record.ts'
import type { Traces } from '../services/traces.ts'
import type { ConditionState } from '../types/data/Condition.ts'
import type { FlagData } from '../types/data/FlagData.ts'
import { type PlayerPlace, RunRecord } from '../utils/run-record.ts'

// The record's shape is a file format of its own; whoever holds the store works with both.
export * from '../format/save-record.ts'

/** What a scene with no save record resolves against: every flag at its `initial`. */
export const EMPTY_WORLD: Readonly<WorldRecord> = { flags: {}, things: {}, removedThings: [], components: {} }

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
  /** Who comes along, by definition id; absent = nobody. */
  friends?: readonly string[]
  /** Whom anybody of the group has talked to, by definition id; absent = nobody. */
  talkedTo?: readonly string[]
  /** What the group has done, by task id; absent = nothing. */
  doneTasks?: readonly string[]
  /** What was last answered, by `questionKey`; absent = nothing. More than one only in a save made before the last one counted. */
  answers?: Readonly<Record<string, readonly string[]>>
  /** How many play now; absent = one. */
  playing?: number
}

/** What a run knows that a condition may ask: its save record, and beside it how many play now. */
export interface RunMemory {
  readonly world: WorldRecord
  readonly players: Readonly<Record<string, PlayerRecord>>
  /** Absent = one, as in a bare save record. */
  readonly playing?: number
}

/** What a scene with no save record holds. */
export const EMPTY_HELD: Readonly<HeldView> = { bag: {}, gold: 0 }

/**
 * What the group has together: every player's bag added up, the highest gold,
 * and everybody's friends, talks, done tasks and answers. Nobody can hand an
 * item over, so three here and two there have to count as five. Whoever has
 * stopped playing counts too, or the key would go home with them. A door does
 * not flicker as players move.
 */
export function heldView(players: Readonly<Record<string, PlayerRecord>>): HeldView {
  const bag: Record<string, number> = {}
  let gold = 0
  for (const player of Object.values(players)) {
    for (const [id, qty] of Object.entries(player.bag)) bag[id] = (bag[id] ?? 0) + qty
    if (player.gold > gold) gold = player.gold
  }
  const all = Object.values(players)
  return {
    bag,
    gold,
    friends: all.flatMap(friendIdsOf),
    talkedTo: all.flatMap(({ talkedTo = [] }) => talkedTo),
    doneTasks: all.flatMap(({ doneTasks = [] }) => doneTasks),
    answers: answersOf(all),
  }
}

function answersOf(players: readonly PlayerRecord[]): Record<string, string[]> {
  const given: Record<string, string[]> = {}
  for (const [question, answer] of players.flatMap(({ answers = {} }) => Object.entries(answers))) {
    given[question] = [...(given[question] ?? []), answer]
  }
  return given
}

function friendIdsOf(player: PlayerRecord): string[] {
  return friendsOf(player).map(({ entityId }) => entityId)
}

/**
 * The session's held view for a store, or the empty one when the scene has
 * no record. The ONE place the union is built: a spawn and `StateSystem`
 * both call it, so a thing never resolves differently when it appears.
 */
export function heldViewOf(run: Omit<RunMemory, 'world'> | null | undefined): HeldView {
  return run ? { ...heldView(run.players), playing: run.playing ?? 1 } : EMPTY_HELD
}

/** The whole state a condition reads for one placement: its flag view plus what is held. */
export function conditionStateFor(world: WorldRecord, placementId: string | null, held: HeldView): ConditionState {
  return { flags: resolvedFlagView(world, placementId), ...held }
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
          ...(player.friend && { friend: { ...player.friend } }),
          ...(player.moreFriends && { moreFriends: player.moreFriends.map((friend) => ({ ...friend })) }),
          ...(player.talkedTo && { talkedTo: [...player.talkedTo] }),
          ...(player.doneTasks && { doneTasks: [...player.doneTasks] }),
          ...(player.answers && { answers: { ...player.answers } }),
          ...(player.leftThings && { leftThings: structuredClone(player.leftThings) }),
        },
      ]),
    ),
    localPlayerId,
  }
}

/**
 * The playthrough's save state, on the session singleton.
 *
 * It points to the one {@link RunRecord} all maps of a run share, and that holds the **save record**: `world` — the flag values `set-flag`
 * actions write and `EntityState.when` conditions read, the per-placement
 * values a `scope: 'thing'` flag resolves to, and the things the world no
 * longer shows — plus `players[playerId]`, where each person's position
 * lives. The split is what lets "the gate is open" be one fact for
 * everyone while "where I am standing" is one fact per person, and what
 * makes "who may write this" a question with an answer once peers join.
 *
 * A new game starts from the project's `initial` values; a loaded save hands
 * its record over. See `docs/concepts/save-record.md`.
 *
 * `players[id].bag` and `.gold` are written by `InventorySystem`, and by
 * `LeftThingsSystem` where they go from one player to another, `players[id].equipped` by `EquipmentSystem` alone, and both `components` containers by
 * `captureSnapshot`. See `docs/concepts/game-systems.md`.
 */
export class GameSaveStateComponent extends Component {
  private _run: RunRecord

  /** Of a run that other maps have as well ({@link RunRecord}), or of a record that is this scene's alone. */
  constructor(record?: RunRecord | GameSaveRecord | FlagValues) {
    super()
    this._run = record instanceof RunRecord ? record : new RunRecord(record)
  }

  /** What this scene shares with the other maps of the run. */
  public get run(): RunRecord {
    return this._run
  }

  /** The scene is about to be left. From here on it keeps what it remembers to itself. */
  public leaveRun(): void {
    this._run = this._run.leftBehind()
  }

  /** The scene is not left after all: `run` goes on from what it remembers, and is shared again. */
  public rejoin(run: RunRecord): void {
    run.begin(this.record, this.traces)
    this._run = run
  }

  public get record(): GameSaveRecord {
    return this._run.record
  }

  /** See {@link RunRecord.revision}. */
  public get revision(): number {
    return this._run.revision
  }

  /** See {@link RunRecord.playing}. */
  public get playing(): number {
    return this._run.playing
  }

  /** See {@link RunRecord.traces}. */
  public get traces(): Traces {
    return this._run.traces
  }

  /** See {@link RunRecord.traces}. */
  public leaveTraces(traces: Traces): void {
    this._run.leaveTraces(traces)
  }

  /** See {@link RunRecord.commit}. */
  public commit(change: (record: GameSaveRecord) => void): boolean {
    return this._run.commit(change)
  }

  /** See {@link RunRecord.countPlaying}. */
  public countPlaying(count: number): boolean {
    return this._run.countPlaying(count)
  }

  /** See {@link RunRecord.placePlayer}. */
  public placePlayer(playerId: string, place: PlayerPlace): boolean {
    return this._run.placePlayer(playerId, place)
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

  /** See {@link RunRecord.playerRecord}. */
  public playerRecord(playerId: string): PlayerRecord {
    return this._run.playerRecord(playerId)
  }
}
