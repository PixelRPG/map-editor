import {
  type ActionData,
  type Condition,
  type EntityState,
  LOCKED_BY_SWITCH_WORDS,
  LOCKED_WORDS,
  type LocalizedText,
  opensTheWay,
} from '@pixelrpg/engine'

import {
  asksForItem,
  isDoor,
  itemAskedFor,
  type LockableThing,
  listOf,
  switchAskedFor,
  withInner,
} from './door-lock.model.ts'
import { collectActionIds, type IfAction, makeActionId } from './event-action-model.ts'

/**
 * GTK-free: what opens a gate that is there, and the same gate with something
 * else. A key is asked for in its list, which sets the flag its state "open"
 * waits for; for a switch the state waits for the flag of that switch.
 */

/** What opens a gate: an item, or the switch that sets a flag. */
export type GateOpener = { readonly itemId: string } | { readonly switchFlag: string }

const letsThrough = ({ components }: EntityState): boolean =>
  components.some(({ type, blocking }) => type === 'collision' && blocking === false)

const isGate = ({ components, states }: LockableThing): boolean =>
  !isDoor({ components }) && opensTheWay(components, states)

const openStates = ({ states = [] }: LockableThing): EntityState[] => states.filter(letsThrough)

/** Whether `step` sets the one flag `when` waits for. */
const opens = (step: ActionData, when: Condition | undefined): boolean =>
  step.type === 'set-flag' && step.value === true && step.flag === flagOf(when)

/** The flag a state waits for, in the short form of the templates or the one of the editor. */
function flagOf(when: Condition | undefined): string | null {
  if (!when) return null
  if (!('type' in when) && 'flag' in when && Object.keys(when).length === 1) return when.flag
  return switchAskedFor(when)
}

/** The question of a gate that asks for one item and then opens, or `null`. */
function keyQuestion(thing: LockableThing): IfAction | null {
  const [question, ...beside] = listOf(thing)
  const [open, ...others] = openStates(thing)
  if (question?.type !== 'if' || beside.length > 0 || !open || others.length > 0) return null
  return itemAskedFor(question.condition) !== null && question.then.some((step) => opens(step, open.when))
    ? question
    : null
}

/** What opens `thing`; `null` for no gate and for one that somebody rebuilt by hand. */
export function gateOpenerOf(thing: LockableThing): GateOpener | null {
  if (!isGate(thing)) return null
  const question = keyQuestion(thing)
  if (question) return { itemId: itemAskedFor(question.condition) ?? '' }
  const [open, ...others] = openStates(thing)
  const switchFlag = flagOf(open?.when)
  const isByHand = withInner(listOf(thing)).some((step) => step.type === 'if' || opens(step, open?.when))
  return switchFlag === null || others.length > 0 || isByHand ? null : { switchFlag }
}

/** Whether `thing` is a gate that asks for an item in another way than a new one: it stays as somebody made it. */
export const isGateByHand = (thing: LockableThing): boolean =>
  isGate(thing) && gateOpenerOf(thing) === null && withInner(listOf(thing)).some(asksForItem)

/** A gate that something else opens now, and what it will not do any more. */
export interface ChangedGate {
  readonly components: LockableThing['components']
  readonly states: readonly EntityState[]
  readonly lost: readonly ActionData[]
}

/**
 * `thing` with the question of `asking`, the list of a gate. A key in the place
 * of a key keeps all else. Only a list can do more than open, so what else
 * happens with a key is `lost` when a switch opens it. `null` where it is not
 * known what opens it now.
 */
export function gateWith(thing: LockableThing, asking: readonly ActionData[]): ChangedGate | null {
  const now = gateOpenerOf(thing)
  const wanted = asking.find((step): step is IfAction => step.type === 'if')
  if (!now || !wanted) return null
  const { components, states = [] } = thing
  const question = keyQuestion(thing)
  const itemId = itemAskedFor(wanted.condition)
  const switchFlag = switchAskedFor(wanted.condition)
  const withList = (actions: readonly ActionData[]) =>
    components.map((c) => (c.type === 'actions' ? { ...c, actions } : c))
  const waitingFor = (flag: string) =>
    states.map((state) => (letsThrough(state) ? { ...state, when: { flag } } : state))

  if (switchFlag !== null) {
    const said = question ? (question.otherwise ?? []) : listOf(thing)
    const open = openStates(thing)[0]?.when
    const isPartOfLock = (step: ActionData) =>
      opens(step, open) || (step.type === 'take-item' && 'itemId' in now && step.itemId === now.itemId)
    return {
      components: withList(said.map((step) => saying(step, LOCKED_WORDS, LOCKED_BY_SWITCH_WORDS))),
      states: waitingFor(switchFlag),
      lost: question?.then.filter((step) => !isPartOfLock(step)) ?? [],
    }
  }
  if (itemId === null) return null
  if (question) {
    const taking = (step: ActionData): ActionData =>
      step.type === 'take-item' && 'itemId' in now && step.itemId === now.itemId ? { ...step, itemId } : step
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
    const next = { ...question, condition: wanted.condition, then: question.then.map(taking) }
    return { components: withList([next]), states, lost: [] }
  }
  const flag = wanted.then.flatMap((step) => (step.type === 'set-flag' ? [step.flag] : []))[0]
  if (!flag) return null
  const taken = collectActionIds(listOf(thing))
  const named = (step: ActionData): ActionData => {
    const id = makeActionId(step.type, taken)
    taken.add(id)
    return { ...step, id }
  }
  const next: IfAction = {
    ...(named(wanted) as IfAction),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
    then: wanted.then.map(named),
    otherwise: listOf(thing).map((step) => saying(step, LOCKED_BY_SWITCH_WORDS, LOCKED_WORDS)),
  }
  return { components: withList([next]), states: waitingFor(flag), lost: [] }
}

type LockWords = typeof LOCKED_WORDS | typeof LOCKED_BY_SWITCH_WORDS

/** The words of a lock that nobody has changed become those of the other lock. Anything written stays. */
function saying(step: ActionData, before: LockWords, after: LockWords): ActionData {
  if (step.type !== 'show-text') return step
  const known = (Object.keys(before) as (keyof LockWords)[]).map((code) => [before[code], after[code]] as const)
  const other = (words: string) => known.find(([was]) => was === words.trim())?.[1]
  const { text } = step
  if (typeof text === 'string') return { ...step, text: other(text) ?? text }
  const next: LocalizedText = Object.fromEntries(
    Object.entries(text).map(([code, words]) => [code, other(words) ?? words]),
  )
  return { ...step, text: next }
}
