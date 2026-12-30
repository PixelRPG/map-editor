import {
  type AnsweredCondition,
  type Condition,
  type ConditionLeaf,
  type CounterOperator,
  type FlagKind,
  type FlagValue,
  isDraftCondition,
  isPersonCondition,
  type PersonCondition,
  type PlayersCondition,
} from '@pixelrpg/engine'
import { personEntries } from './person-picker.model.ts'
import type { ThingChoice } from './thing-picker.model.ts'

/**
 * GTK-free logic of the condition editor: which shape a row is, how a
 * flag's kind picks the shape, the one-level group edits and the
 * child-readable summary. Like the action model it holds no gettext — the
 * sentences come in as a {@link ConditionText} from the widget side
 * (`condition-summary.ts`); {@link ENGLISH_CONDITION_TEXT} is what specs
 * and a caller without translations get.
 */

/** What the top row of a condition editor can be. */
export type ConditionKind = LeafKind | 'all' | 'any' | 'not'

/** The kinds a group's rows can be, what a child knows first; a group never holds a group. */
export const LEAF_KINDS: readonly LeafKind[] = [
  'has-item',
  'has-gold',
  'task-done',
  'talked-to',
  'answered',
  'comes-along',
  'flag-is',
  'counter',
  'players',
]

export const CONDITION_KINDS: readonly ConditionKind[] = [...LEAF_KINDS, 'all', 'any', 'not']

/** What a task mostly asks for: something to bring, or somebody to visit. */
const TASK_KINDS: readonly ConditionKind[] = ['has-item', 'talked-to']

/** What of a game a condition can ask about. */
export interface AskableGame {
  readonly flags?: readonly ConditionFlag[]
  readonly items?: readonly { readonly value: string }[]
  readonly tasks?: readonly { readonly value: string }[]
  readonly placements?: readonly ThingChoice[]
  readonly questions?: readonly { readonly value: string }[]
  readonly friendsOff?: boolean
  /** How many can play; absent = one. */
  readonly players?: number
  /** The flag that belongs to what is being edited, a task's own. */
  readonly ownFlag?: string | null
}

/** The first thing of `game` that a question of this kind can be about; `''` for none. */
function firstOf(
  kind: LeafKind,
  { flags = [], items, tasks, questions, placements = [], friendsOff }: AskableGame,
): string {
  switch (kind) {
    case 'has-item':
      return items?.[0]?.value ?? ''
    case 'task-done':
      return tasks?.[0]?.value ?? ''
    case 'answered':
      return questions?.[0]?.value ?? ''
    case 'comes-along':
    case 'talked-to':
      if (kind === 'comes-along' && friendsOff) return ''
      return personEntries(placements, kind, '')[0]?.value ?? ''
    case 'has-gold':
    case 'players':
      // Never what somebody means first, also in a game for several.
      return ''
    default:
      return flags.find((flag) => !flag.own && leafKindForFlag(flag.kind) === kind)?.value ?? ''
  }
}

/** `kinds` without what makes no sense in this game. `shown` stays, or one could not see what is asked. */
export function askableKinds(
  { players = 1 }: AskableGame,
  kinds: readonly ConditionKind[],
  shown: ConditionKind,
): readonly ConditionKind[] {
  return kinds.filter((kind) => kind !== 'players' || players > 1 || kind === shown)
}

/** `kinds` with those first that this game has something for, and the groups last. */
export function kindsFor(game: AskableGame, kinds: readonly ConditionKind[]): readonly ConditionKind[] {
  const isLeaf = (kind: ConditionKind): kind is LeafKind => (LEAF_KINDS as readonly string[]).includes(kind)
  const rank = (kind: ConditionKind) => (!isLeaf(kind) ? 2 : firstOf(kind, game) ? 0 : 1)
  return [...kinds].sort((a, b) => rank(a) - rank(b))
}

/**
 * What a new question begins with: a kind the game has something for. What it
 * is about is left open. The first there is would look chosen, and a person who
 * overlooks it has a game that asks for the wrong thing.
 */
export function firstQuestion(game: AskableGame): ConditionLeaf {
  const kind = LEAF_KINDS.find((known) => firstOf(known, game))
  return kind ? freshLeaf(kind, game) : defaultLeaf('flag-is')
}

/** What `entityId` can ask about itself: whether one has talked to it before. Anything else is left open. */
export function questionOf(entityId: string, game: AskableGame): ConditionLeaf {
  const canTell = personEntries(game.placements ?? [], 'talked-to', '').some(({ value }) => value === entityId)
  return canTell ? defaultLeaf('talked-to', entityId) : firstQuestion(game)
}

/** A new leaf of `kind`, still to be filled in unless what is being edited has a flag of its own. */
export function freshLeaf(kind: LeafKind, game: AskableGame): ConditionLeaf {
  const own = game.flags?.find(({ value }) => value === game.ownFlag)
  if (own && leafKindForFlag(own.kind) === kind) return defaultLeaf(kind, own.value, own.kind)
  return defaultLeaf(kind)
}

/** `kinds` in the order a task offers them. */
export function kindsForTask(kinds: readonly ConditionKind[]): readonly ConditionKind[] {
  return [...TASK_KINDS, ...kinds.filter((kind) => !TASK_KINDS.includes(kind))]
}

export type LeafKind =
  | 'flag-is'
  | 'counter'
  | 'has-item'
  | 'has-gold'
  | 'task-done'
  | 'answered'
  | 'players'
  | PersonCondition['type']

/** The sentences a condition summary is made of; the widget side translates each. */
export interface ConditionText {
  /** A flag that is switched on or off: "“Has Key” is yes". */
  flagIsYesNo(flag: string, on: boolean): string
  /** A flag that holds a word: "“Mood” is “happy”". */
  flagIsText(flag: string, value: string): string
  /** A number flag against a number: "“Coins” ≥ 3". */
  counter(flag: string, op: CounterOperator, value: number): string
  /** An item held: "“Key” is in the bag". */
  hasItem(item: string): string
  /** Several of an item held: "3 × “Coin” in the bag". */
  hasItems(item: string, qty: number): string
  /** At least so many coins in the purse, or fewer: "at least 5 coins in the purse". */
  hasGold(amount: number, yes: boolean): string
  /** Somebody is with the hero, or is not: "Ann comes along". */
  comesAlong(who: string, yes: boolean): string
  /** The player has talked to somebody, or has not yet: "Talked to Granny". */
  talkedTo(who: string, yes: boolean): string
  /** The player has done a task, or has not yet: "“Bring the fish” is done". */
  taskDone(task: string, yes: boolean): string
  /** What the player answered to a question; `null` = nobody has asked yet. */
  answered(question: string, answer: string | null): string
  /** At least so many play, or fewer: "at least 2 play". */
  players(count: number, yes: boolean): string
  all(parts: string[]): string
  any(parts: string[]): string
  not(part: string): string
  /** What stands in for a flag or item nobody picked yet. */
  noFlag: string
  /**
   * The same leaves as one WHOLE "When …" sentence each, for a state card:
   * a translation reorders the words, so none of these is built by
   * gluing {@link ConditionText.flagIsYesNo} and friends to a "When".
   */
  when: WhenText
}

/** The "When …" sentences of a state card. */
export interface WhenText {
  flagIsYesNo(flag: string, on: boolean): string
  flagIsText(flag: string, value: string): string
  counter(flag: string, op: CounterOperator, value: number): string
  hasItem(item: string): string
  hasItems(item: string, qty: number): string
  hasGold(amount: number, yes: boolean): string
  comesAlong(who: string, yes: boolean): string
  talkedTo(who: string, yes: boolean): string
  taskDone(task: string, yes: boolean): string
  answered(question: string, answer: string | null): string
  players(count: number, yes: boolean): string
  /** `parts` are the leaf sentences without a leading "When", joined by the caller. */
  all(parts: string): string
  any(parts: string): string
  not(part: string): string
  /** A state without a condition: switched on by hand only. */
  manual: string
}

const coinsText = (amount: number) => `${amount} ${amount === 1 ? 'coin' : 'coins'}`

export const ENGLISH_CONDITION_TEXT: ConditionText = {
  flagIsYesNo: (flag, on) => `“${flag}” is ${on ? 'yes' : 'no'}`,
  flagIsText: (flag, value) => `“${flag}” is “${value}”`,
  counter: (flag, op, value) => `“${flag}” ${op} ${value}`,
  hasItem: (item) => `“${item}” is in the bag`,
  hasItems: (item, qty) => `${qty} × “${item}” in the bag`,
  hasGold: (amount, yes) => `${yes ? 'at least' : 'fewer than'} ${coinsText(amount)} in the purse`,
  comesAlong: (who, yes) => `${who} ${yes ? 'comes along' : 'does not come along'}`,
  talkedTo: (who, yes) => (yes ? `Talked to ${who}` : `Not talked to ${who} yet`),
  taskDone: (task, yes) => `“${task}” is ${yes ? 'done' : 'not done yet'}`,
  answered: (question, answer) =>
    answer === null ? `nobody has asked “${question}” yet` : `the answer to “${question}” was “${answer}”`,
  players: (count, yes) =>
    yes ? `at least ${count} play` : count === 2 ? 'only one plays' : `fewer than ${count} play`,
  all: (parts) => parts.join(' and '),
  any: (parts) => parts.join(' or '),
  not: (part) => `Not: ${part}`,
  noFlag: '…',
  when: {
    flagIsYesNo: (flag, on) => `When “${flag}” is ${on ? 'yes' : 'no'}`,
    flagIsText: (flag, value) => `When “${flag}” is “${value}”`,
    counter: (flag, op, value) => `When “${flag}” ${op} ${value}`,
    hasItem: (item) => `When the player has item ${item}`,
    hasItems: (item, qty) => `When the player has ${qty} × ${item}`,
    hasGold: (amount, yes) => `When ${yes ? 'at least' : 'fewer than'} ${coinsText(amount)} are in the purse`,
    comesAlong: (who, yes) => `When ${who} ${yes ? 'comes along' : 'does not come along'}`,
    talkedTo: (who, yes) => `When the player has ${yes ? `talked to ${who}` : `not talked to ${who} yet`}`,
    taskDone: (task, yes) => `When “${task}” is ${yes ? 'done' : 'not done yet'}`,
    answered: (question, answer) =>
      answer === null ? `When nobody has asked “${question}” yet` : `When the answer to “${question}” was “${answer}”`,
    players: (count, yes) =>
      yes ? `When at least ${count} play` : count === 2 ? 'When only one plays' : `When fewer than ${count} play`,
    all: (parts) => `When all of: ${parts}`,
    any: (parts) => `When any of: ${parts}`,
    not: (part) => `When not: ${part}`,
    manual: 'Only when switched on by an action',
  },
}

/** A flag as the picker knows it. */
export interface ConditionFlag {
  value: string
  label: string
  kind?: FlagKind
  /** Each thing has its own of it: nothing a story asks about. */
  own?: boolean
}

/** The shape one leaf has; the `{ flag, equals }` shorthand reads as `flag-is`. */
export function leafKindOf(leaf: ConditionLeaf): LeafKind {
  return 'type' in leaf ? leaf.type : 'flag-is'
}

/**
 * The shape the editor shows for a stored condition, one still being filled
 * in included; `null` for data that is no condition.
 */
export function conditionKindOf(condition: unknown): ConditionKind | null {
  if (!isDraftCondition(condition)) return null
  const c = condition as Condition
  return isGroup(c) ? c.type : leafKindOf(c)
}

/** The leaf shape a flag of this kind is compared with; a flag nobody picked reads as yes/no. */
export function leafKindForFlag(kind: FlagKind | undefined): 'flag-is' | 'counter' {
  return kind === 'number' ? 'counter' : 'flag-is'
}

function defaultEquals(kind: FlagKind | undefined): FlagValue {
  return kind === 'text' ? '' : true
}

/** What a question is called by in a sentence, and its answer; `null` = nobody has asked yet. */
export type AnsweredWords = (leaf: AnsweredCondition) => { question: string; answer: string | null }

const answeredIds: AnsweredWords = ({ askId, optionId }) => ({ question: askId, answer: optionId })

/** A fresh leaf of `kind` about `id`: a flag, an item, a person or a task; one about a flag already fits it, a question is always still open. */
export function defaultLeaf(kind: LeafKind, id = '', flagKind?: FlagKind): ConditionLeaf {
  switch (kind) {
    case 'counter':
      return { type: 'counter', flag: id, op: '≥', value: 1 }
    case 'has-item':
      return { type: 'has-item', itemId: id }
    case 'has-gold':
      return { type: kind, amount: 1 }
    case 'task-done':
      return { type: kind, taskId: id }
    case 'answered':
      return { type: kind, askedBy: { kind: 'thing', id: '' }, askId: '', optionId: '' }
    case 'players':
      return { type: kind, atLeast: 2 }
    case 'comes-along':
    case 'talked-to':
      return { type: kind, entityId: id }
    default:
      return { type: 'flag-is', flag: id, equals: defaultEquals(flagKind) }
  }
}

/**
 * The leaf after its flag changed: a number flag becomes a counter, any
 * other a flag-is, and a value that cannot fit the new kind is reset.
 * Keeps the operator and number when the leaf stays a counter.
 */
export function leafForFlag(leaf: ConditionLeaf, flag: string, flagKind: FlagKind | undefined): ConditionLeaf {
  if (!('flag' in leaf)) return leaf
  if (leafKindForFlag(flagKind) === 'counter') {
    return 'type' in leaf && leaf.type === 'counter' ? { ...leaf, flag } : defaultLeaf('counter', flag)
  }
  const equals = 'equals' in leaf ? leaf.equals : undefined
  const fits = flagKind === 'text' ? typeof equals === 'string' : typeof equals === 'boolean'
  const kept = 'type' in leaf && leaf.type === 'counter' ? {} : leaf
  return { ...kept, type: 'flag-is', flag, equals: fits && equals !== undefined ? equals : defaultEquals(flagKind) }
}

/**
 * Whether the editor shows this as a group. Decided by `type` alone: a leaf
 * still being filled in (no flag picked yet) is not a valid condition for the
 * engine, but it is a leaf here, never a group.
 */
function isGroup(condition: Condition): condition is Exclude<Condition, ConditionLeaf> {
  return 'type' in condition && (condition.type === 'all' || condition.type === 'any' || condition.type === 'not')
}

/** The leaves a condition holds, in order (a leaf is its own single leaf). */
export function leavesOf(condition: Condition): ConditionLeaf[] {
  if (!isGroup(condition)) return [condition]
  return Array.isArray(condition.of) ? [...condition.of] : [condition.of]
}

/**
 * The condition after the top row changed shape. A leaf wrapped in a group
 * keeps its leaf; a group turned into a leaf keeps its first one; `all` ↔
 * `any` keeps every leaf; `not` keeps the first.
 */
export function changeConditionKind(
  condition: Condition | undefined,
  kind: ConditionKind,
  game: AskableGame = {},
): Condition {
  const leaves = condition ? leavesOf(condition) : []
  const first = leaves[0]
  const { flags = [] } = game
  const group = condition && isGroup(condition) ? condition : {}
  switch (kind) {
    case 'all':
    case 'any':
      return { ...group, type: kind, of: leaves.length > 0 ? leaves : [firstQuestion(game)] }
    case 'not':
      return { ...group, type: 'not', of: first ?? firstQuestion(game) }
    default: {
      if (first && leafKindOf(first) === kind) return first
      if ((kind !== 'flag-is' && kind !== 'counter') || !first || !('flag' in first)) return freshLeaf(kind, game)
      const { flag } = first
      const flagKind = flags.find((f) => f.value === flag)?.kind
      return defaultLeaf(kind, flag, flagKind)
    }
  }
}

/** A group with the leaf at `index` swapped; a bare leaf or `not` is replaced outright. */
export function replaceLeaf(condition: Condition, index: number, leaf: ConditionLeaf): Condition {
  if (!isGroup(condition)) return leaf
  if (condition.type === 'not') return { ...condition, of: leaf }
  const of = [...condition.of]
  of[index] = leaf
  return { ...condition, of }
}

/** A group with one more leaf; anything but `all` / `any` is returned as is. */
export function addLeaf(condition: Condition, leaf: ConditionLeaf): Condition {
  if (!isGroup(condition) || condition.type === 'not') return condition
  return { ...condition, of: [...condition.of, leaf] }
}

/** A group without the leaf at `index`; the last leaf stays (an empty group would never mean anything). */
export function removeLeaf(condition: Condition, index: number): Condition {
  if (!isGroup(condition) || condition.type === 'not') return condition
  if (condition.of.length <= 1) return condition
  return { ...condition, of: condition.of.filter((_, i) => i !== index) }
}

/** Whether the top row is a group that takes more than one leaf. */
export function takesManyLeaves(kind: ConditionKind): boolean {
  return kind === 'all' || kind === 'any'
}

/** How many of an item a `has-item` leaf asks for; absent means one. */
export function itemQty(leaf: { qty?: number }): number {
  return leaf.qty !== undefined && Number.isInteger(leaf.qty) && leaf.qty >= 1 ? leaf.qty : 1
}

/** From where to where the number goes that a question for `atLeast` players has; `null` = there is nothing to choose. */
export function playersRange({ atLeast }: PlayersCondition, players = 1): { min: number; max: number; step: 1 } | null {
  // One that asks for more than can play stays as it is; the Checkup names it.
  const [min, max] = [Math.min(2, atLeast), Math.max(2, players, atLeast)]
  return min === max ? null : { min, max, step: 1 }
}

/** One leaf as a sentence a child can read. */
export function leafSummary(
  leaf: ConditionLeaf,
  flags: readonly ConditionFlag[],
  text: ConditionText = ENGLISH_CONDITION_TEXT,
  itemLabel: (id: string) => string = (id) => id,
  personLabel: (id: string) => string = (id) => id,
  taskLabel: (id: string) => string = (id) => id,
  answeredWords: AnsweredWords = answeredIds,
): string {
  if ('taskId' in leaf) return text.taskDone(leaf.taskId ? taskLabel(leaf.taskId) : text.noFlag, leaf.equals !== false)
  if ('askId' in leaf) {
    const { question, answer } = answeredWords(leaf)
    return text.answered(question, answer)
  }
  if ('atLeast' in leaf) return text.players(leaf.atLeast, leaf.equals !== false)
  if ('amount' in leaf) return text.hasGold(leaf.amount, leaf.equals !== false)
  if ('type' in leaf && leaf.type === 'has-item') {
    const item = leaf.itemId ? itemLabel(leaf.itemId) : text.noFlag
    return itemQty(leaf) > 1 ? text.hasItems(item, itemQty(leaf)) : text.hasItem(item)
  }
  if (isPersonCondition(leaf)) return personSentence(leaf, text, text.noFlag, personLabel)
  const id = (leaf as { flag: string }).flag
  const name = id ? (flags.find((f) => f.value === id)?.label ?? text.noFlag) : text.noFlag
  if ('type' in leaf && leaf.type === 'counter') return text.counter(name, leaf.op, leaf.value)
  const equals = (leaf as { equals?: FlagValue }).equals ?? true
  return typeof equals === 'string' ? text.flagIsText(name, equals) : text.flagIsYesNo(name, equals !== false)
}

/** A leaf about a person, in the plain sentences or in the "When …" ones. */
function personSentence(
  leaf: PersonCondition,
  text: Pick<ConditionText, 'comesAlong' | 'talkedTo'>,
  nobody: string,
  personLabel: (id: string) => string,
): string {
  const who = leaf.entityId ? personLabel(leaf.entityId) : nobody
  const yes = leaf.equals !== false
  return leaf.type === 'talked-to' ? text.talkedTo(who, yes) : text.comesAlong(who, yes)
}

/** The whole condition as one sentence; an absent condition is the caller's to word. */
export function conditionSummary(
  condition: Condition,
  flags: readonly ConditionFlag[],
  text: ConditionText = ENGLISH_CONDITION_TEXT,
  itemLabel: (id: string) => string = (id) => id,
  personLabel: (id: string) => string = (id) => id,
  taskLabel: (id: string) => string = (id) => id,
  answeredWords: AnsweredWords = answeredIds,
): string {
  const words = (leaf: ConditionLeaf) =>
    leafSummary(leaf, flags, text, itemLabel, personLabel, taskLabel, answeredWords)
  if (!isGroup(condition)) return words(condition)
  if (condition.type === 'not') return text.not(words(condition.of))
  const parts = condition.of.map(words)
  return condition.type === 'all' ? text.all(parts) : text.any(parts)
}

/**
 * The condition as a card's "When …" sentence. A single leaf reads as one
 * whole sentence; a group lists its leaves (each as its plain summary,
 * `; ` apart) inside one whole group sentence. Built from the same leaf
 * summary as {@link conditionSummary}, so the two never disagree.
 */
export function whenSentence(
  condition: Condition | undefined,
  flags: readonly ConditionFlag[],
  text: ConditionText = ENGLISH_CONDITION_TEXT,
  itemLabel: (id: string) => string = (id) => id,
  personLabel: (id: string) => string = (id) => id,
  taskLabel: (id: string) => string = (id) => id,
  answeredWords: AnsweredWords = answeredIds,
): string {
  if (!condition) return text.when.manual
  const name = (id: string) => (id ? (flags.find((f) => f.value === id)?.label ?? text.noFlag) : text.noFlag)
  if (!isGroup(condition)) {
    if ('type' in condition && condition.type === 'has-item') {
      const item = condition.itemId ? itemLabel(condition.itemId) : text.noFlag
      return itemQty(condition) > 1 ? text.when.hasItems(item, itemQty(condition)) : text.when.hasItem(item)
    }
    if ('taskId' in condition) {
      return text.when.taskDone(
        condition.taskId ? taskLabel(condition.taskId) : text.noFlag,
        condition.equals !== false,
      )
    }
    if ('askId' in condition) {
      const { question, answer } = answeredWords(condition)
      return text.when.answered(question, answer)
    }
    if ('atLeast' in condition) return text.when.players(condition.atLeast, condition.equals !== false)
    if ('amount' in condition) return text.when.hasGold(condition.amount, condition.equals !== false)
    if (isPersonCondition(condition)) return personSentence(condition, text.when, text.noFlag, personLabel)
    if ('type' in condition && condition.type === 'counter')
      return text.when.counter(name(condition.flag), condition.op, condition.value)
    const leaf = condition as { flag: string; equals?: FlagValue }
    const equals = leaf.equals ?? true
    return typeof equals === 'string'
      ? text.when.flagIsText(name(leaf.flag), equals)
      : text.when.flagIsYesNo(name(leaf.flag), equals !== false)
  }
  const words = (leaf: ConditionLeaf) =>
    leafSummary(leaf, flags, text, itemLabel, personLabel, taskLabel, answeredWords)
  if (condition.type === 'not') return text.when.not(words(condition.of))
  const parts = condition.of.map(words).join('; ')
  return condition.type === 'all' ? text.when.all(parts) : text.when.any(parts)
}
