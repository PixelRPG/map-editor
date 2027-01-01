import {
  emptyPlayerRecord,
  emptySaveRecord,
  type FlagValues,
  type GameSaveRecord,
  migrateSaveRecord,
  type PlayerRecord,
} from '../format/save-record.ts'
import { NO_TRACES, type Traces } from '../services/traces.ts'

/** Where a player is: the part of their record that changes with each step. */
export type PlayerPlace = Pick<PlayerRecord, 'mapId' | 'tileX' | 'tileY' | 'facing'>

/** Source of {@link RunRecord.revision}; shared so no two records ever agree. */
let revisionClock = 0

/**
 * What a run remembers: its save record, and how many play. One for all maps
 * of a run. Each of them has a `GameSaveStateComponent` that points here, so
 * what somebody does on one map is seen on the others without a word.
 */
export class RunRecord {
  private _record: GameSaveRecord
  private _revision = ++revisionClock
  private _playing = 1
  private _traces = NO_TRACES

  /**
   * Built from a record (normally `initialSaveRecord`), or empty. What an
   * earlier build may have written goes through {@link migrateSaveRecord}
   * first, so nobody ever sees a half-shaped record.
   */
  constructor(record?: GameSaveRecord | FlagValues) {
    this._record = record === undefined ? emptySaveRecord() : migrateSaveRecord(record)
  }

  get record(): GameSaveRecord {
    return this._record
  }

  /**
   * Which version of the record a reader last looked at. It changes on
   * every accepted write but a step ({@link placePlayer}) and is drawn from a clock shared by all records,
   * so one that was replaced (a restart) never repeats a value an entity has
   * already seen. Runtime only — never part of {@link GameSaveRecord}.
   */
  get revision(): number {
    return this._revision
  }

  /** How many play now. Runtime only, like {@link revision}: a save may be gone on with alone. */
  get playing(): number {
    return this._playing
  }

  /**
   * What lies on the floors. Runtime only: no condition reads it, so {@link revision}
   * stays, and who shows it sees by the object that it is another one.
   */
  get traces(): Traces {
    return this._traces
  }

  leaveTraces(traces: Traces): void {
    this._traces = traces
  }

  /** Go on from `record`: a new game, a save, a door. Whoever points here sees it. Only a door hands on the `traces`. */
  begin(record: GameSaveRecord, traces = NO_TRACES): void {
    this._record = migrateSaveRecord(record)
    this._traces = traces
    this._revision = ++revisionClock
  }

  /**
   * The same memory as it is now, for a scene that is about to be left: it may
   * play some frames more, and what it writes then must not get into what comes after.
   */
  leftBehind(): RunRecord {
    const left = new RunRecord()
    left._record = this._record
    left._revision = this._revision
    left._playing = this._playing
    left._traces = this._traces
    // The two go separate ways from here.
    this._record = structuredClone(this._record)
    return left
  }

  /**
   * The one way to change the record, but for a step ({@link placePlayer}). Applies `change`, compares the
   * record before and after, and moves {@link revision} only when
   * something actually differs — so a writer cannot forget to raise it,
   * and a write of an equal value costs its readers nothing.
   *
   * @returns whether the record changed.
   */
  commit(change: (record: GameSaveRecord) => void): boolean {
    const before = JSON.stringify(this._record)
    change(this._record)
    if (JSON.stringify(this._record) === before) return false
    this._revision = ++revisionClock
    return true
  }

  /** What a condition belongs to was changed, so whoever waits for another {@link revision} looks again. */
  lookAgain(): void {
    this._revision = ++revisionClock
  }

  /**
   * So many play from now on. Moves {@link revision}, for a condition may ask it.
   *
   * @returns whether that is another number than before.
   */
  countPlaying(count: number): boolean {
    if (count === this._playing) return false
    this._playing = count
    this._revision = ++revisionClock
    return true
  }

  /**
   * Where a player stands and which way they look. Another map counts as a
   * change like any other. A step or a turn does not: it is in the record, and
   * so in the next save, but no condition reads it, and it happens several
   * times a second, so {@link revision} stays and nobody looks again.
   *
   * @returns whether it counted.
   */
  placePlayer(playerId: string, place: PlayerPlace): boolean {
    const known = this._record.players[playerId]
    if (known && known.mapId === place.mapId) {
      Object.assign(known, place)
      return false
    }
    return this.commit(({ players }) => {
      players[playerId] ??= emptyPlayerRecord()
      Object.assign(players[playerId], place)
    })
  }

  /** `players[playerId]`, created empty on first ask. */
  playerRecord(playerId: string): PlayerRecord {
    const existing = this._record.players[playerId]
    if (existing) return existing
    // Creating the record is a write like any other: it goes through `commit`.
    this.commit(({ players }) => {
      players[playerId] = emptyPlayerRecord()
    })
    return this._record.players[playerId]
  }
}
