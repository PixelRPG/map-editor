import { type ActionData, blockBodies, type LocalizedText, sameJsonValue } from '@pixelrpg/engine'

/** The id of a step that has none yet, as words are read into it. */
export const NO_ID = ''

/** The step one was before, and whether it still means exactly the same. */
export interface Kin {
  readonly step: ActionData
  readonly isSame: boolean
}

/**
 * What each step of `list` was in `before`. First the very same ones, then
 * those that say or ask nearly the same, and last those with quite other words,
 * in their order, where as many went as came: whoever writes other words into a
 * step on the page of the maker keeps that step, too.
 */
export function kinOf(list: readonly ActionData[], before: readonly ActionData[]): ReadonlyMap<ActionData, Kin> {
  const kin = new Map<ActionData, Kin>()
  const [now, old] = [flat(list), new Set(flat(before))]
  const left = () => now.filter((step) => !kin.has(step))
  const pair = (step: ActionData, one: ActionData | undefined, isSame: boolean) => {
    if (one && old.delete(one)) kin.set(step, { step: one, isSame })
  }
  const pairBy = (isKin: (one: ActionData, step: ActionData) => boolean, isSame = false) => {
    for (const step of left()) {
      const one = [...old].find((other) => other.type === step.type && isKin(other, step))
      pair(step, one, isSame)
    }
  }
  pairBy((one, step) => sameJsonValue(bare(one), bare(step)), true)
  pairBy((one, step) => Boolean(one.once) === Boolean(step.once) && isAlike(one, step))
  for (const [is, steps] of Map.groupBy(left().filter(isWords), wayOf)) {
    const gone = [...old].filter((one) => isWords(one) && wayOf(one) === is)
    if (gone.length !== steps.length) continue
    for (const [i, step] of steps.entries()) pair(step, gone[i], false)
  }
  return kin
}

const isWords = ({ type }: ActionData) => type === 'show-text' || type === 'ask'
const wayOf = ({ type, once }: ActionData) => `${type} ${Boolean(once)}`

/** Whether two steps of a kind are about the same, so that one is the other with a few changes. */
function isAlike(one: ActionData, other: ActionData): boolean {
  if (one.type === 'show-text' && other.type === 'show-text') return isNearlySaid(one.text, other.text)
  if (one.type === 'ask' && other.type === 'ask') {
    const isAnswer = ({ label }: { label: LocalizedText }) =>
      other.options.some((option) => sameJsonValue(option.label, label))
    return isNearlySaid(one.prompt, other.prompt) || one.options.some(isAnswer)
  }
  const about = ['itemId', 'flag', 'routineId'] as const
  return about.some((key) => key in one && sameJsonValue(Reflect.get(one, key), Reflect.get(other, key)))
}

/** Whether two sentences share half of their words, in one of the languages. */
export function isNearlySaid(one: LocalizedText, other: LocalizedText): boolean {
  const said = (text: LocalizedText) => Object.entries(typeof text === 'string' ? { '': text } : text)
  const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
  return said(one).some(([code, text]) =>
    said(other).some(([otherCode, otherText]) => {
      if (code !== otherCode && code !== '' && otherCode !== '') return false
      const [a, b] = [wordsOf(text), wordsOf(otherText)]
      const both = [...a].filter((word) => b.has(word)).length
      return both > 0 && both * 2 >= Math.min(a.size, b.size)
    }),
  )
}

/** Every step of a list, those inside others too. */
const flat = (list: readonly ActionData[]): ActionData[] =>
  list.flatMap((step) => [step, ...blockBodies(step).flatMap(flat)])

/** All of a step but the steps in it. */
export function headOf(step: ActionData): Partial<ActionData> {
  switch (step.type) {
    case 'if': {
      const { then: _then, otherwise, ...head } = step
      return otherwise?.length === 0 ? { ...head, otherwise } : head
    }
    case 'repeat': {
      const { actions: _actions, ...head } = step
      return head
    }
    case 'ask': {
      const { options: _options, cancelOptionId: _cancel, ...head } = step
      return head
    }
    default:
      return step
  }
}

/** A step without its id and without what is in it, to be compared: what means the same is the same. */
const bare = (step: ActionData): unknown => plainly({ ...headOf(step), id: NO_ID, otherwise: undefined })

/** Without what holds as well when nobody writes it. */
function plainly(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plainly)
  if (typeof value !== 'object' || value === null) return value
  const isSaid = ([key, one]: [string, unknown]) =>
    !(key === 'equals' && one === true) && !(key === 'qty' && one === 1) && !(key === 'type' && one === 'flag-is')
  return Object.fromEntries(
    Object.entries(value)
      .filter(isSaid)
      .map(([key, one]) => [key, plainly(one)]),
  )
}
