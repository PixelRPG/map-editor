import { type Condition, type ConditionLeaf, type CounterOperator, isCondition } from '@pixelrpg/engine'

import { Asked } from '../asked.ts'
import { eachOf, isRecord, refuse, shown } from './faults.ts'
import type { Names } from './names.ts'

const COMPARE: Readonly<Record<string, CounterOperator>> = {
  is: '=',
  is_not: '≠',
  at_least: '≥',
  at_most: '≤',
  more_than: '>',
  less_than: '<',
}
const OPPOSITE: Readonly<Record<CounterOperator, CounterOperator>> = {
  '=': '≠',
  '≠': '=',
  '≥': '<',
  '<': '≥',
  '>': '≤',
  '≤': '>',
}
const PEOPLE = { with: 'comes-along', talked_to: 'talked-to' } as const

/** Every question by its word, with what may stand beside it. */
const QUESTIONS = {
  has: ['amount'],
  gold: [],
  memory: ['is'],
  count: Object.keys(COMPARE),
  done: [],
  talked_to: [],
  with: [],
  players: [],
  any: [],
  not: [],
  condition: [],
} as const satisfies Record<string, readonly string[]>
type Question = keyof typeof QUESTIONS
const WORDS = Object.keys(QUESTIONS) as Question[]

/**
 * When something is so, in words: `"gate is open"` for what the game remembers,
 * `{"has": "flour"}`, `{"not": …}`, a list where all have to be so.
 */
export function readWhen(value: unknown, at: string, names: Names): Condition {
  if (typeof value === 'string') return { type: 'flag-is', flag: names.memory(value, at), equals: true }
  if (Array.isArray(value)) return groupOf('all', value, at, names)
  const word = isRecord(value) ? WORDS.find((key) => value[key] !== undefined) : undefined
  if (word === undefined) {
    return refuse(
      at,
      `expected what the game remembers, "gate is open", or one of ${WORDS.join(', ')}, not ${shown(value)}`,
    )
  }
  const asked = new Asked(value, [word, ...QUESTIONS[word]], at)
  const [what, path] = [asked.value(word), asked.nameOf(word)]
  switch (word) {
    case 'has': {
      const qty = asked.has('amount') ? { qty: asked.numberFrom('amount', 1, 999) } : {}
      return { type: 'has-item', itemId: names.get('item', what, path), ...qty }
    }
    case 'gold':
      return { type: 'has-gold', amount: asked.numberFrom('gold', 1, 1_000_000) }
    case 'memory': {
      const is = asked.value('is') ?? true
      if (typeof is !== 'boolean' && typeof is !== 'number' && typeof is !== 'string')
        return asked.refuse('is', 'is no value')
      return { type: 'flag-is', flag: names.memory(what, path, is), equals: is }
    }
    case 'count': {
      const [how, ...more] = Object.keys(COMPARE).filter((key) => asked.has(key))
      if (!how || more.length > 0) return refuse(at, `"count" needs one of ${Object.keys(COMPARE).join(', ')}`)
      const number = asked.numberFrom(how, -1_000_000, 1_000_000)
      return { type: 'counter', flag: names.memory(what, path, 0), op: COMPARE[how], value: number }
    }
    case 'done':
      return { type: 'task-done', taskId: names.get('task', what, path) }
    case 'talked_to':
    case 'with':
      return { type: PEOPLE[word], entityId: names.get('person', what, path) }
    case 'players':
      return { type: 'players', atLeast: asked.numberFrom('players', 1, 4) }
    case 'any':
      return groupOf('any', asked.list('any') ?? [], path, names)
    case 'not':
      return opposite(readWhen(what, path, names), path)
    case 'condition':
      return isCondition(what) ? what : refuse(path, `is no condition of the engine: ${shown(what)}`)
  }
}

function groupOf(type: 'all' | 'any', list: readonly unknown[], at: string, names: Names): Condition {
  if (list.length === 0) return refuse(at, 'the list is empty')
  const of = eachOf(list, (entry, i): ConditionLeaf => {
    const one = readWhen(entry, `${at}[${i}]`, names)
    if (isLeaf(one)) return one
    return refuse(
      `${at}[${i}]`,
      'only single questions fit in here, no list and no "not" of "has". Give it a row of its own above',
    )
  })
  return of.length === 1 ? of[0] : { type, of }
}

const isLeaf = (condition: Condition): condition is ConditionLeaf =>
  !('type' in condition) || !['all', 'any', 'not'].includes(condition.type)

/** A flag is always said to be true, all else is it when nothing is said: as the editor writes them. */
const isTrue = (leaf: ConditionLeaf) => (!('type' in leaf) || leaf.type === 'flag-is' ? { equals: true } : {})

/** Whether only a "not" around it can turn it round. */
const knowsNoNo = (leaf: ConditionLeaf): boolean => {
  if (!('type' in leaf) || leaf.type === 'flag-is') return typeof (leaf.equals ?? true) !== 'boolean'
  return leaf.type === 'has-item' || leaf.type === 'answered'
}

function opposite(condition: Condition, at: string): Condition {
  if (!isLeaf(condition)) return refuse(at, '"not" takes one question')
  if (knowsNoNo(condition)) return { type: 'not', of: condition }
  if ('type' in condition && condition.type === 'counter') return { ...condition, op: OPPOSITE[condition.op] }
  const { equals = true, ...asks } = condition as { equals?: boolean }
  return (equals ? { ...asks, equals: false } : { ...asks, ...isTrue(condition) }) as ConditionLeaf
}

/** `condition` in the words {@link readWhen} takes. */
export function writeWhen(condition: Condition, names: Names): unknown {
  if (isLeaf(condition)) return writeLeaf(condition, names)
  if (condition.type === 'not') {
    return knowsNoNo(condition.of) ? { not: writeLeaf(condition.of, names) } : { condition }
  }
  // A list of one would come back without its list.
  if (condition.of.length < 2) return { condition }
  const of = condition.of.map((leaf) => writeLeaf(leaf, names))
  return condition.type === 'all' ? of : { any: of }
}

function writeLeaf(leaf: ConditionLeaf, names: Names): unknown {
  if (!('type' in leaf) || leaf.type === 'flag-is') {
    const { flag, equals = true } = leaf
    const memory = names.nameOf('memory', flag)
    if (typeof equals !== 'boolean') return { memory, is: equals }
    return equals ? memory : { not: memory }
  }
  const words = saidOf(leaf, names)
  return 'equals' in leaf && leaf.equals === false ? { not: words } : words
}

function saidOf(leaf: Exclude<Extract<ConditionLeaf, { type: string }>, { type: 'flag-is' }>, names: Names): unknown {
  switch (leaf.type) {
    case 'has-item':
      return { has: names.nameOf('item', leaf.itemId), ...(leaf.qty === undefined ? {} : { amount: leaf.qty }) }
    case 'has-gold':
      return { gold: leaf.amount }
    case 'counter': {
      const how = Object.keys(COMPARE).find((key) => COMPARE[key] === leaf.op) ?? 'is'
      return { count: names.nameOf('memory', leaf.flag), [how]: leaf.value }
    }
    case 'task-done':
      return { done: names.nameOf('task', leaf.taskId) }
    case 'talked-to':
      return { talked_to: names.nameOf('person', leaf.entityId) }
    case 'comes-along':
      return { with: names.nameOf('person', leaf.entityId) }
    case 'players':
      return { players: leaf.atLeast }
    case 'answered':
      return { condition: leaf }
  }
}
