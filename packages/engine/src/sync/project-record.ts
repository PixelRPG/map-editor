import type { GameProjectData } from '../types/data/index.ts'
import { type OnOverruled, sameJsonValue } from '../utils/json-edit.ts'
import { isOwnMovement, type SheetMoves } from '../utils/picture-movement.ts'
import { fingerprint, stableText } from './map-digest.ts'
import {
  applyCreditsSet,
  applyEntityRemove,
  applyEntityUpsert,
  applyFlagRemove,
  applyFlagUpsert,
  applyGameSystemsSet,
  applyItemRemove,
  applyItemUpsert,
  applyLanguagesSet,
  applyMoreHeroesSet,
  applyPlayerSet,
  applyProjectMetaUpdate,
  applyRoutineRemove,
  applyRoutineUpsert,
  applySoundsSet,
  applyTaskOrder,
  applyTaskRemove,
  applyTaskUpsert,
  applyUiSet,
  CREDITS_SET_KIND,
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  FLAG_REMOVE_KIND,
  FLAG_UPSERT_KIND,
  GAME_SYSTEMS_SET_KIND,
  isStepStroke,
  ITEM_REMOVE_KIND,
  ITEM_UPSERT_KIND,
  LANGUAGES_SET_KIND,
  MAP_RENAME_KIND,
  type MapRemoveOp,
  type MapRenameOp,
  MORE_HEROES_SET_KIND,
  PLAYER_SET_KIND,
  PROJECT_META_UPDATE_KIND,
  type ProjectOp,
  ROUTINE_REMOVE_KIND,
  ROUTINE_UPSERT_KIND,
  SOUNDS_SET_KIND,
  SPRITESET_MOVES_KIND,
  SPRITESET_PIXELS_KIND,
  type SpriteSetPixelsOp,
  TASK_ORDER_KIND,
  TASK_REMOVE_KIND,
  TASK_UPSERT_KIND,
  UI_SET_KIND,
} from './project-operations.ts'
import { isValueOp, type ValueOp, ValueOrder, type ValueRef, valueRefOf } from './project-values.ts'
import { EditsUnderway, isSameTarget, type LostEdit, type PassedOn } from './removed-under.ts'

/**
 * What two people edit in the project file without any side effect on other
 * files. Maps, sheets and the start map have files or places of their own: see
 * `project-values.ts`.
 */
const FIELDS = [
  'name',
  'properties',
  'gameSystems',
  'credits',
  'sounds',
  'languages',
  'plainTextLanguage',
  'ui',
  'flags',
  'items',
  'routines',
  'tasks',
  'entityLibrary',
  'playerActorId',
  'moreHeroes',
] as const satisfies readonly (keyof GameProjectData)[]

const KINDS = [
  ENTITY_UPSERT_KIND,
  ENTITY_REMOVE_KIND,
  PLAYER_SET_KIND,
  MORE_HEROES_SET_KIND,
  PROJECT_META_UPDATE_KIND,
  GAME_SYSTEMS_SET_KIND,
  CREDITS_SET_KIND,
  SOUNDS_SET_KIND,
  LANGUAGES_SET_KIND,
  UI_SET_KIND,
  FLAG_UPSERT_KIND,
  FLAG_REMOVE_KIND,
  ITEM_UPSERT_KIND,
  ITEM_REMOVE_KIND,
  ROUTINE_UPSERT_KIND,
  ROUTINE_REMOVE_KIND,
  TASK_UPSERT_KIND,
  TASK_REMOVE_KIND,
  TASK_ORDER_KIND,
] as const

/** An edit of the project record. */
export type RecordOp = Extract<ProjectOp, { kind: (typeof KINDS)[number] }>

/** The part of the project that {@link RecordOp}s edit. */
export type ProjectRecord = Partial<Pick<GameProjectData, (typeof FIELDS)[number]>>

export function isRecordOp(op: ProjectOp): op is RecordOp {
  return (KINDS as readonly string[]).includes(op.kind)
}

/**
 * Do what `op` says to `data`. `false` when that changed nothing. `tell` hears
 * of each value of somebody else that the edit wrote over.
 */
export function applyRecordOp(data: GameProjectData, op: RecordOp, tell?: OnOverruled): boolean {
  switch (op.kind) {
    case ENTITY_UPSERT_KIND:
      return applyEntityUpsert(data, op.payload.entity, op.payload.before, tell) !== null
    case ENTITY_REMOVE_KIND:
      applyEntityRemove(data, op.payload.entityId)
      return true
    case PLAYER_SET_KIND:
      applyPlayerSet(data, op.payload.playerActorId, op.payload.before, tell)
      return true
    case MORE_HEROES_SET_KIND:
      return applyMoreHeroesSet(data, op.payload, tell)
    case PROJECT_META_UPDATE_KIND:
      applyProjectMetaUpdate(data, op.payload, tell)
      return true
    case GAME_SYSTEMS_SET_KIND:
      applyGameSystemsSet(data, op.payload.gameSystems, op.payload.before, tell)
      return true
    case CREDITS_SET_KIND:
      applyCreditsSet(data, op.payload.credits, op.payload.before, tell)
      return true
    case SOUNDS_SET_KIND:
      applySoundsSet(data, op.payload.sounds, op.payload.before, tell)
      return true
    case LANGUAGES_SET_KIND: {
      const { languages, plainTextLanguage, before } = op.payload
      return applyLanguagesSet(data, languages, plainTextLanguage, before, tell)
    }
    case UI_SET_KIND:
      return applyUiSet(data, op.payload, tell)
    case FLAG_UPSERT_KIND:
      return applyFlagUpsert(data, op.payload.flag, op.payload.before, tell) !== null
    case FLAG_REMOVE_KIND:
      return applyFlagRemove(data, op.payload.flagId)
    case ITEM_UPSERT_KIND:
      return applyItemUpsert(data, op.payload.item, op.payload.before, tell) !== null
    case ITEM_REMOVE_KIND:
      return applyItemRemove(data, op.payload.itemId)
    case ROUTINE_UPSERT_KIND:
      return applyRoutineUpsert(data, op.payload.routine, op.payload.before, tell) !== null
    case ROUTINE_REMOVE_KIND:
      return applyRoutineRemove(data, op.payload.routineId)
    case TASK_UPSERT_KIND:
      return applyTaskUpsert(data, op.payload.task, op.payload.before, tell) !== null
    case TASK_REMOVE_KIND:
      return applyTaskRemove(data, op.payload.taskId)
    case TASK_ORDER_KIND:
      return applyTaskOrder(data, op.payload.taskIds)
  }
}

/** A copy of the project record that shares nothing with `data`. */
export function copyRecord(data: ProjectRecord): ProjectRecord {
  return copy(Object.fromEntries(FIELDS.map((field) => [field, data[field]])))
}

/**
 * A short fingerprint of the project record. An empty list and none at all
 * count as the same. The sounds are left out: a side may refuse the name of a
 * file it did not get from the other, and knows that already.
 */
export function projectDigest(data: ProjectRecord): string {
  const said = FIELDS.filter((field) => field !== 'sounds').flatMap((field) => {
    const value = data[field]
    const isEmpty = value === undefined || value === null || (typeof value === 'object' && !Object.keys(value).length)
    return isEmpty ? [] : [`${field}:${stableText(value)}`]
  })
  return fingerprint(said.join('\n'))
}

/** So many edits of ours without a word from the host: an older one, that never says what it has seen. */
const MAX_UNCONFIRMED = 1000

/** How many record edits of each side are in, by the number of the next one. */
export interface RecordCounts {
  own: number
  peer: number
}

/**
 * Gives the project edits of two people one order, the one the host saw them
 * in, as `Operation.seen` does for map edits. The host does nothing but say
 * how many of the guest's edits it had when it made its own. The guest keeps
 * the record as the host has it, and its own edits the host has not confirmed;
 * what it shows is the one with the others on top.
 *
 * A map puts the guest's edits on top a second time instead. That is not
 * enough here: a new task has a place in a list, and would keep the wrong one.
 */
export class RecordOrder {
  private confirmed: GameProjectData | null = null
  private unconfirmed: RecordOp[] = []
  /** On the host's side too. */
  private readonly underway = new EditsUnderway<RecordOp | ValueOp | SpriteSetPixelsOp>()
  private readonly count: RecordCounts = { own: 0, peer: 0 }
  private start = 0
  private readonly values: ValueOrder

  constructor(private readonly isGuest: boolean) {
    this.values = new ValueOrder(isGuest)
  }

  get counts(): Readonly<RecordCounts> {
    return this.count
  }

  /**
   * The project was opened, or another one.
   * @param start everything of the peer below this number is in it already.
   */
  open(data: ProjectRecord | null, start = 0): void {
    this.start = start
    this.count.peer = Math.max(this.count.peer, start)
    this.confirmed = this.isGuest && data ? asProject(copyRecord(data)) : null
    this.unconfirmed = []
    this.underway.clear()
    this.values.restart()
  }

  /** The guest gets a copy of the project as it is now. Answers the number of our next edit. */
  shared(): number {
    this.values.restart()
    return this.count.own
  }

  /** The fingerprint of the project: the record, and each value beside it that was edited. */
  digest(data: ProjectRecord, read: (ref: ValueRef) => unknown): string {
    return fingerprint(`${projectDigest(data)}\n${this.values.text(read)}`)
  }

  /**
   * An edit that is already in our project: our own, or one the host passes on
   * that came `from` another line. Answers it as it has to be sent.
   */
  sent(op: ProjectOp, from?: PassedOn): ProjectOp {
    if (isRecordOp(op)) {
      this.count.own = op.seq + 1
      this.underway.sent(copy(op), from)
      if (this.confirmed) this.unconfirmed.push(copy(op))
      if (this.unconfirmed.length > MAX_UNCONFIRMED) this.confirm(this.unconfirmed[0].seq + 1)
    } else if (isValueOp(op)) {
      this.count.own = op.seq + 1
      this.values.sent(copy(op))
      this.underway.sent(copy(op), from)
    } else if (isStepStroke(op)) {
      this.count.own = op.seq + 1
      this.underway.sent(op, from)
    }
    return { ...op, seen: this.count.peer }
  }

  /** Our edits that the sender of `op` had not seen, oldest first. */
  unseenBy(op: RecordOp): readonly RecordOp[] {
    return this.underway.unseenBy(op).filter(isRecordOp)
  }

  /**
   * What we drew on steps of these pictures that are gone with `op`, and its
   * sender had not seen. Empty for any other edit.
   */
  strokesUnder(op: ValueOp, now: unknown, next: unknown): readonly SpriteSetPixelsOp[] {
    if (op.kind !== SPRITESET_MOVES_KIND) return []
    const [before, after] = [now, next] as SheetMoves[]
    const { spriteSetId, moves } = op.payload
    return this.underway.unseenBy(op).filter((edit): edit is SpriteSetPixelsOp => {
      if (edit.kind !== SPRITESET_PIXELS_KIND || edit.payload.spriteSetId !== spriteSetId) return false
      const { spriteId, step = '', isOn } = edit.payload
      const isGone = hasStep(before[spriteId], step) && !hasStep(after[spriteId], step)
      return spriteId in moves && isOn !== false && isGone
    })
  }

  /** See {@link EditsUnderway.firstUnseen}. */
  firstUnseen(op: ProjectOp, line: string): number | undefined {
    return this.underway.firstUnseen(op, line)
  }

  /**
   * Whether it is our loss when `op` writes over something its sender had not
   * seen. With several guests it can be another one's, who hears it there: the
   * host passes the edit on with `knew`.
   */
  isOurLoss(op: RecordOp | ValueOp): boolean {
    if (this.isGuest && op.knew === undefined) return false
    const isOurs = this.underway.isLastOurs(op, (edit) => isAboutTheSame(edit, op))
    return isOurs ?? !this.isGuest
  }

  /** The name we gave the map that `op` deletes, when its sender had not seen it. */
  renamedUnder(op: MapRemoveOp & { seen?: number; knew?: number }): LostEdit | null {
    const own = this.underway
      .unseenBy(op)
      .filter((edit): edit is MapRenameOp => edit.kind === MAP_RENAME_KIND && edit.payload.mapId === op.payload.mapId)
    const last = own.at(-1)?.payload
    if (!last) return null
    const { before: name, beforeNames: names } = own[0].payload
    return {
      what: { name: last.name },
      changes: [{ before: { name, names }, after: { name: last.name, names: last.names } }],
    }
  }

  /**
   * An edit of the peer: put it into `data` where it belongs. `false` when
   * nothing changed. `tell` hears of what it wrote over; see
   * {@link isOurLoss}. Against the host itself a guest loses nothing, because
   * its edit is the later one of the two.
   */
  receive(data: GameProjectData, op: RecordOp, tell?: OnOverruled): boolean {
    if (op.seq < this.start) return false
    this.count.peer = Math.max(this.count.peer, op.seq + 1)
    if (!this.confirmed) return applyRecordOp(data, op, tell)
    if (op.seen === undefined) {
      // An older host does not say what it has seen, so all we can do is take edits as they come.
      this.confirmed = null
      this.unconfirmed = []
      return applyRecordOp(data, op)
    }
    this.confirm(op.seen)
    const isChanged = applyRecordOp(this.confirmed, copy(op), tell)
    if (this.unconfirmed.length === 0) return applyRecordOp(data, op)
    if (isChanged) this.show(data)
    return isChanged
  }

  /**
   * An edit of the peer on a value beside the record, `now` being the value as
   * it is here. Answers what it has to be; `tell` as in {@link receive}.
   */
  receiveValue(now: unknown, op: ValueOp, tell?: OnOverruled): unknown {
    if (op.seq < this.start) return now
    this.count.peer = Math.max(this.count.peer, op.seq + 1)
    return this.values.receive(now, op, tell)
  }

  /**
   * The peer drew on a step. What it looks like is worked out elsewhere, but it
   * counts: the file of the sheet is another one.
   */
  receiveStroke(op: SpriteSetPixelsOp & { seen?: number }): void {
    if (op.seq < this.start) return
    this.count.peer = Math.max(this.count.peer, op.seq + 1)
    if (this.isGuest && op.seen !== undefined) this.confirm(op.seen)
  }

  /** The host has all our edits below `seen`. */
  confirm(seen: number): void {
    this.values.confirm(seen)
    if (!this.confirmed) return
    while (this.unconfirmed.length > 0 && this.unconfirmed[0].seq < seen) {
      applyRecordOp(this.confirmed, this.unconfirmed.shift() as RecordOp)
    }
  }

  private show(data: GameProjectData): void {
    const next = asProject(copyRecord(this.confirmed as GameProjectData))
    for (const op of this.unconfirmed) applyRecordOp(next, copy(op))
    for (const field of FIELDS) {
      if (sameJsonValue(data[field], next[field])) continue
      if (next[field] === undefined) delete data[field]
      else Object.assign(data, { [field]: next[field] })
    }
  }
}

/** Whether both sides count this edit, to know of each other what they have seen. */
export const isCounted = (op: ProjectOp): op is RecordOp | ValueOp | (SpriteSetPixelsOp & { seen?: number }) =>
  isRecordOp(op) || isValueOp(op) || isStepStroke(op)

function isAboutTheSame(one: RecordOp | ValueOp | SpriteSetPixelsOp, other: RecordOp | ValueOp): boolean {
  if (one.kind === SPRITESET_PIXELS_KIND) return false
  if (isRecordOp(one)) return isRecordOp(other) && isSameTarget(one, other)
  if (!isValueOp(other)) return false
  const [ours, theirs] = [valueRefOf(one), valueRefOf(other)]
  return ours.what === theirs.what && ours.id === theirs.id && hasSharedTile(one, other)
}

/** Two who choose how a ground moves write over each other only where it is the same tile. */
function hasSharedTile(one: ValueOp, other: ValueOp): boolean {
  if (one.kind !== SPRITESET_MOVES_KIND || other.kind !== SPRITESET_MOVES_KIND) return true
  return Object.keys(one.payload.moves).some((id) => id in other.payload.moves)
}

const hasStep = (moves: unknown, step: string): boolean =>
  isOwnMovement(moves) && moves.steps.some(({ id }) => id === step)

/** The record functions take a whole project and touch nothing outside the record. */
function asProject(record: ProjectRecord): GameProjectData {
  return record as GameProjectData
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
