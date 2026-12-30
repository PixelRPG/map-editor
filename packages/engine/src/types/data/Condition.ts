import { type FlagValue, isFlagValue } from './EntityDefinition.ts'

/**
 * What a state asks of the game before it switches on: a typed union,
 * not an expression language. Leaves compare one thing; `all` / `any` /
 * `not` combine leaves, one level deep (a group holds leaves, never
 * another group), which keeps the editor a list of rows and the data
 * easy to validate.
 */

/** The six ways a counter can be compared. */
export const COUNTER_OPERATORS = ['=', '≠', '<', '≤', '>', '≥'] as const
export type CounterOperator = (typeof COUNTER_OPERATORS)[number]

/**
 * The first condition shape ever stored: one flag against one value,
 * `equals` defaulting to `true`. Projects hold it as is; it reads as a
 * `flag-is` leaf, so nothing about the author's data is rewritten.
 */
export interface StateCondition {
  /** Flag id in `GameSaveStateComponent.flags`. */
  flag: string
  /** Value the flag must hold. Absent = `true`. */
  equals?: FlagValue
}

/** A yes/no or text flag holds exactly this value (`equals` absent = `true`). */
export interface FlagIsCondition {
  type: 'flag-is'
  flag: string
  equals?: FlagValue
}

/** A number flag compares to a number. */
export interface CounterCondition {
  type: 'counter'
  flag: string
  op: CounterOperator
  value: number
}

/**
 * Somebody in the session carries at least `qty` of an item (default 1).
 * An id the project does not declare simply never holds.
 */
export interface HasItemCondition {
  type: 'has-item'
  itemId: string
  /** How many are needed; a whole number of at least 1. Absent = 1. */
  qty?: number
}

/** Somebody comes along with the hero, or (`equals: false`) does not. */
export interface ComesAlongCondition {
  type: 'comes-along'
  /**
   * The person: the definition they are made from, never the place they stand
   * at. One whom the project does not have simply never comes along.
   */
  entityId: string
  /** Absent = `true`. */
  equals?: boolean
}

/** The player has talked to somebody, or (`equals: false`) has not yet. */
export interface TalkedToCondition {
  type: 'talked-to'
  /** The person, as in {@link ComesAlongCondition}: talking to them on one map counts for all. */
  entityId: string
  /** Absent = `true`. */
  equals?: boolean
}

/** A condition about a person. */
export type PersonCondition = ComesAlongCondition | TalkedToCondition

/** The player has done a task of the project, or (`equals: false`) not yet. */
export interface TaskDoneCondition {
  type: 'task-done'
  taskId: string
  /** Absent = `true`. */
  equals?: boolean
}

/**
 * Who asks a question. An id is unique per kind only, and an action id in one
 * list only, so a question is found by all of this together.
 *
 * `thing`: its library entry asks, whichever map it stands on. `placement`:
 * only that one place asks it (a thing made there, or one whose list was changed
 * there). `routine`: a scene asks it, whoever plays it. `state`: it is in the
 * list of that state.
 */
export type AskedBy =
  | { kind: 'thing'; id: string; state?: string }
  | { kind: 'placement'; mapId: string; id: string; state?: string }
  | { kind: 'routine'; id: string }

/** What the player last answered to a question of the game. */
export interface AnsweredCondition {
  type: 'answered'
  askedBy: AskedBy
  /** The id of the `ask` action. */
  askId: string
  /** The answer's id. `null` = the player has not been asked yet. */
  optionId: string | null
}

/** So many play now or more, or (`equals: false`) fewer. */
export interface PlayersCondition {
  type: 'players'
  /** A whole number of at least 1. */
  atLeast: number
  /** Absent = `true`. */
  equals?: boolean
}

/**
 * So many coins in a purse or more, or (`equals: false`) fewer. Whose purse is
 * said in `docs/concepts/game-systems.md` § Whom a step or a condition means.
 */
export interface HasGoldCondition {
  type: 'has-gold'
  /** A whole number of at least 1. */
  amount: number
  /** Absent = `true`. */
  equals?: boolean
}

/** One comparison: a typed leaf, or the original flag shorthand. */
export type ConditionLeaf =
  | FlagIsCondition
  | CounterCondition
  | HasItemCondition
  | HasGoldCondition
  | PersonCondition
  | TaskDoneCondition
  | AnsweredCondition
  | PlayersCondition
  | StateCondition

/** Several leaves combined. `not` negates exactly one. */
export type ConditionGroup =
  | { type: 'all'; of: ConditionLeaf[] }
  | { type: 'any'; of: ConditionLeaf[] }
  | { type: 'not'; of: ConditionLeaf }

export type Condition = ConditionLeaf | ConditionGroup

/** What a condition reads: flag values, and what the bag holds. */
export interface ConditionState {
  flags: Readonly<Record<string, FlagValue>>
  /** Item id → how many are carried. */
  bag: Readonly<Record<string, number>>
  /** What is in the purse that is asked. */
  gold: number
  /** Who comes along, by definition id; absent = nobody. */
  friends?: readonly string[]
  /** Whom somebody has talked to, by definition id; absent = nobody. */
  talkedTo?: readonly string[]
  /** What somebody has done, by task id; absent = nothing. */
  doneTasks?: readonly string[]
  /** What was last answered to a question, by {@link questionKey}; one answer of each player who gave one. */
  answers?: Readonly<Record<string, readonly string[]>>
  /** How many play now; absent = one. Never in a save: whoever goes on with it may be alone. */
  playing?: number
}

/** The name an answer is remembered by. */
export function questionKey(askedBy: AskedBy, askId: string): string {
  const map = askedBy.kind === 'placement' ? [askedBy.mapId] : []
  const state = askedBy.kind !== 'routine' && askedBy.state !== undefined ? [askedBy.state] : []
  return [askedBy.kind, ...map, askedBy.id, ...state, askId].join('/')
}

function isAskedBy(value: unknown): value is AskedBy {
  if (!isRecord(value) || !isFlagId(value.id)) return false
  if (value.kind === 'routine') return hasOnlyKeys(value, ['kind', 'id'])
  if (value.state !== undefined && !isFlagId(value.state)) return false
  if (value.kind === 'thing') return hasOnlyKeys(value, ['kind', 'id', 'state'])
  return value.kind === 'placement' && isFlagId(value.mapId) && hasOnlyKeys(value, ['kind', 'mapId', 'id', 'state'])
}

function hasOnlyKeys(v: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(v).every((k) => keys.includes(k))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

function isFlagId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/** The original `{ flag, equals }` shorthand. */
function isStateCondition(value: unknown): value is StateCondition {
  if (!isRecord(value)) return false
  if (!isFlagId(value.flag)) return false
  if (value.equals !== undefined && !isFlagValue(value.equals)) return false
  // An unknown sibling key means a richer vocabulary this build does not
  // know; matching on half a condition would be worse than not matching.
  return hasOnlyKeys(value, ['flag', 'equals'])
}

function isConditionLeaf(value: unknown): value is ConditionLeaf {
  if (!isRecord(value)) return false
  switch (value.type) {
    case undefined:
      return isStateCondition(value)
    case 'flag-is':
      return (
        isFlagId(value.flag) &&
        (value.equals === undefined || isFlagValue(value.equals)) &&
        hasOnlyKeys(value, ['type', 'flag', 'equals'])
      )
    case 'counter':
      return (
        isFlagId(value.flag) &&
        typeof value.op === 'string' &&
        (COUNTER_OPERATORS as readonly string[]).includes(value.op) &&
        typeof value.value === 'number' &&
        Number.isFinite(value.value) &&
        hasOnlyKeys(value, ['type', 'flag', 'op', 'value'])
      )
    case 'has-item':
      return (
        isFlagId(value.itemId) &&
        (value.qty === undefined || (typeof value.qty === 'number' && Number.isInteger(value.qty) && value.qty >= 1)) &&
        hasOnlyKeys(value, ['type', 'itemId', 'qty'])
      )
    case 'has-gold':
      return (
        Number.isInteger(value.amount) &&
        (value.amount as number) >= 1 &&
        (value.equals === undefined || typeof value.equals === 'boolean') &&
        hasOnlyKeys(value, ['type', 'amount', 'equals'])
      )
    case 'comes-along':
    case 'talked-to':
      return (
        isFlagId(value.entityId) &&
        (value.equals === undefined || typeof value.equals === 'boolean') &&
        hasOnlyKeys(value, ['type', 'entityId', 'equals'])
      )
    case 'task-done':
      return (
        isFlagId(value.taskId) &&
        (value.equals === undefined || typeof value.equals === 'boolean') &&
        hasOnlyKeys(value, ['type', 'taskId', 'equals'])
      )
    case 'answered':
      return (
        isAskedBy(value.askedBy) &&
        isFlagId(value.askId) &&
        (value.optionId === null || isFlagId(value.optionId)) &&
        hasOnlyKeys(value, ['type', 'askedBy', 'askId', 'optionId'])
      )
    case 'players':
      return (
        Number.isInteger(value.atLeast) &&
        (value.atLeast as number) >= 1 &&
        (value.equals === undefined || typeof value.equals === 'boolean') &&
        hasOnlyKeys(value, ['type', 'atLeast', 'equals'])
      )
    default:
      return false
  }
}

/** Whether `leaf` asks about a person. */
export function isPersonCondition(leaf: ConditionLeaf): leaf is PersonCondition {
  return 'entityId' in leaf
}

/** Type guard for every supported condition shape; anything else is "not understood". */
export function isCondition(value: unknown): value is Condition {
  if (!isRecord(value)) return false
  if (value.type === 'all' || value.type === 'any') {
    return Array.isArray(value.of) && value.of.every(isConditionLeaf) && hasOnlyKeys(value, ['type', 'of'])
  }
  if (value.type === 'not') return isConditionLeaf(value.of) && hasOnlyKeys(value, ['type', 'of'])
  return isConditionLeaf(value)
}

/**
 * {@link isCondition}, or one a person is still filling in: a flag, an item, a
 * person, a task, a question or an answer not picked yet (`''`). The editor saves such a condition like any other
 * half-written step, so a project holding one has to open again;
 * {@link evaluateCondition} still answers `false` for it.
 */
export function isDraftCondition(value: unknown): boolean {
  return isCondition(withPickedIds(value))
}

const PICKED_KEYS: readonly string[] = ['flag', 'itemId', 'entityId', 'taskId', 'askId', 'optionId', 'id']

/** `value` with every empty id filled, so the strict guard judges only the rest. */
function withPickedIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withPickedIds)
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => {
      if (key === 'of' || key === 'askedBy') return [key, withPickedIds(entry)]
      return [key, PICKED_KEYS.includes(key) && entry === '' ? '?' : entry]
    }),
  )
}

function compare(actual: number, op: CounterOperator, expected: number): boolean {
  switch (op) {
    case '=':
      return actual === expected
    case '≠':
      return actual !== expected
    case '<':
      return actual < expected
    case '≤':
      return actual <= expected
    case '>':
      return actual > expected
    case '≥':
      return actual >= expected
  }
}

function isAmong(people: readonly string[] | undefined, { entityId, equals = true }: PersonCondition): boolean {
  return (people ?? []).includes(entityId) === equals
}

function leafHolds(leaf: ConditionLeaf, state: ConditionState): boolean {
  const l = leaf as unknown as Record<string, unknown>
  switch (l.type) {
    case 'has-item': {
      const { itemId, qty } = leaf as HasItemCondition
      const held = Object.hasOwn(state.bag, itemId) ? state.bag[itemId] : 0
      return typeof held === 'number' && held >= (qty ?? 1)
    }
    case 'has-gold': {
      const { amount, equals = true } = leaf as HasGoldCondition
      return state.gold >= amount === equals
    }
    case 'comes-along':
      return isAmong(state.friends, leaf as PersonCondition)
    case 'talked-to':
      return isAmong(state.talkedTo, leaf as PersonCondition)
    case 'task-done': {
      const { taskId, equals = true } = leaf as TaskDoneCondition
      return (state.doneTasks ?? []).includes(taskId) === equals
    }
    case 'answered': {
      const { askedBy, askId, optionId } = leaf as AnsweredCondition
      const given = state.answers?.[questionKey(askedBy, askId)] ?? []
      return optionId === null ? given.length === 0 : given.includes(optionId)
    }
    case 'players': {
      const { atLeast, equals = true } = leaf as PlayersCondition
      return (state.playing ?? 1) >= atLeast === equals
    }
    case 'counter': {
      const actual = state.flags[(leaf as CounterCondition).flag]
      if (typeof actual !== 'number') return false
      return compare(actual, (leaf as CounterCondition).op, (leaf as CounterCondition).value)
    }
    default: {
      const { flag, equals } = leaf as StateCondition
      return state.flags[flag] === (equals ?? true)
    }
  }
}

/**
 * Does `condition` hold? Pure and total: a flag nobody has set, a number
 * compared with a word, and a shape this build does not know all answer
 * `false`. An unknown shape is `false` even under `not`, so a state written
 * by a newer editor stays off rather than flipping on.
 */
export function evaluateCondition(condition: unknown, state: ConditionState): boolean {
  if (!isCondition(condition)) return false
  const c = condition as Record<string, unknown>
  switch (c.type) {
    case 'all':
      return (c.of as ConditionLeaf[]).every((leaf) => leafHolds(leaf, state))
    case 'any':
      return (c.of as ConditionLeaf[]).some((leaf) => leafHolds(leaf, state))
    case 'not':
      return !leafHolds(c.of as ConditionLeaf, state)
    default:
      return leafHolds(condition as ConditionLeaf, state)
  }
}

/** Every flag id a condition reads, in order, with the leaf that names it. */
export function conditionLeaves(condition: Condition): ConditionLeaf[] {
  const c = condition as unknown as Record<string, unknown>
  if (c.type === 'all' || c.type === 'any') return [...(c.of as ConditionLeaf[])]
  if (c.type === 'not') return [c.of as ConditionLeaf]
  return [condition as ConditionLeaf]
}
