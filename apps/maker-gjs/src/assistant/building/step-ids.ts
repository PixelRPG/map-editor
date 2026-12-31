import { type ActionData, type AskOption, blockBodies, sameJsonValue } from '@pixelrpg/engine'

/** The id of a step that has none yet, as words are read into it. */
export const NO_ID = ''

/**
 * `list` with an id for every step and answer. What was in `before` keeps the id
 * it had: a save knows by it which gift was given, and a condition which answer.
 * A step nobody changed stays as it was written, for words say `"equals": true` and nothing the same way.
 */
export function withStepIds(list: readonly ActionData[], before: readonly ActionData[] = []): ActionData[] {
  const old = flat(before)
  const taken = new Set(old.map(({ id }) => id))
  const used = new Set<string>()
  /** The step `step` was before: the very same one, else one that only has other words. */
  const kinOf = (step: ActionData): { readonly kin?: ActionData; readonly isSame: boolean } => {
    const free = old.filter(({ id, type }) => type === step.type && !used.has(id))
    const same = free.find((one) => sameJsonValue(bare(one), bare(step)))
    return { kin: same ?? free.find((one) => isSameQuestion(one, step)), isSame: same !== undefined }
  }
  const newId = (type: string): string => {
    const name = (n: number): string => (taken.has(`${type}-${n}`) ? name(n + 1) : `${type}-${n}`)
    return name(1)
  }
  const give = (steps: readonly ActionData[]): ActionData[] =>
    steps.map((step) => {
      const { kin, isSame } = kinOf(step)
      const id = kin?.id ?? newId(step.type)
      taken.add(id)
      used.add(id)
      const head = isSame && kin ? headOf(kin) : {}
      // An empty "if not" stays as it was written, but not when there is something in it now.
      const otherwise = step.type === 'if' && step.otherwise ? { otherwise: step.otherwise } : {}
      return inside({ ...step, ...head, ...otherwise, id } as ActionData, kin)
    })
  const inside = (step: ActionData, kin?: ActionData): ActionData => {
    switch (step.type) {
      case 'if':
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        return { ...step, then: give(step.then), ...(step.otherwise ? { otherwise: give(step.otherwise) } : {}) }
      case 'repeat':
        return { ...step, actions: give(step.actions) }
      case 'ask': {
        const options = withAnswerIds(step.options, kin?.type === 'ask' ? kin.options : [])
        const { cancelOptionId, ...rest } = step
        const cancel = cancelOptionId === undefined ? {} : { cancelOptionId: options[Number(cancelOptionId)].id }
        return { ...rest, options: options.map((one) => ({ ...one, actions: give(one.actions) })), ...cancel }
      }
      default:
        return step
    }
  }
  return give(list)
}

/** An answer with the words it had before keeps its id, and so does one in the same place with other words. */
function withAnswerIds(options: readonly AskOption[], before: readonly AskOption[]): AskOption[] {
  const sameWords = options.map(({ label }, i) => {
    const isFirst = options.findIndex((one) => sameJsonValue(one.label, label)) === i
    return isFirst ? before.find((one) => sameJsonValue(one.label, label))?.id : undefined
  })
  const taken = new Set<string | undefined>(sameWords)
  return options.map((option, i) => {
    const there = before.length === options.length && !taken.has(before[i].id) ? before[i].id : undefined
    const free = (n: number): string => (taken.has(`answer-${n}`) ? free(n + 1) : `answer-${n}`)
    const id = sameWords[i] ?? there ?? free(i + 1)
    taken.add(id)
    return { ...option, id }
  })
}

/** Every step of a list, those inside others too. */
const flat = (list: readonly ActionData[]): ActionData[] =>
  list.flatMap((step) => [step, ...blockBodies(step).flatMap(flat)])

/** All of a step but the steps in it. */
function headOf(step: ActionData): Partial<ActionData> {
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

function isSameQuestion(one: ActionData, other: ActionData): boolean {
  if (one.type !== 'ask' || other.type !== 'ask') return false
  return (
    one.options.length === other.options.length &&
    one.options.some(({ label }, i) => sameJsonValue(label, other.options[i].label))
  )
}
