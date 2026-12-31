import { type ActionData, type AskOption, blockBodies, markedId, newIdMark, sameJsonValue } from '@pixelrpg/engine'

import { headOf, isNearlySaid, kinOf } from './step-kin.ts'

/**
 * `list` with an id for every step and answer. What was in `before` keeps the id
 * it had, see {@link kinOf}: a save knows by it which gift was given, and a condition which answer.
 * A step nobody changed stays as it was written, for words say `"equals": true` and nothing the same way.
 */
export function withStepIds(list: readonly ActionData[], before: readonly ActionData[] = []): ActionData[] {
  const kin = kinOf(list, before)
  const taken = idsIn(before)
  const give = (steps: readonly ActionData[]): ActionData[] =>
    steps.map((step) => {
      const was = kin.get(step)
      const id = was?.step.id ?? newId(step.type, taken)
      taken.add(id)
      const head = was?.isSame ? headOf(was.step) : {}
      // An empty "if not" stays as it was written, but not when there is something in it now.
      const otherwise = step.type === 'if' && step.otherwise ? { otherwise: step.otherwise } : {}
      return inside({ ...step, ...head, ...otherwise, id } as ActionData, was?.step)
    })
  const inside = (step: ActionData, was?: ActionData): ActionData => {
    switch (step.type) {
      case 'if':
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        return { ...step, then: give(step.then), ...(step.otherwise ? { otherwise: give(step.otherwise) } : {}) }
      case 'repeat':
        return { ...step, actions: give(step.actions) }
      case 'ask': {
        const options = withAnswerIds(step.options, was?.type === 'ask' ? was.options : [])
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

/** An answer with the words it had before keeps its id, one with nearly the same words too, and else the one in its place. */
function withAnswerIds(options: readonly AskOption[], before: readonly AskOption[]): AskOption[] {
  const old = new Set(before)
  const ids = new Map<AskOption, string>()
  const pairBy = (isKin: (one: AskOption, option: AskOption) => boolean) => {
    for (const option of options.filter((one) => !ids.has(one))) {
      const one = [...old].find((other) => isKin(other, option))
      if (one && old.delete(one)) ids.set(option, one.id)
    }
  }
  pairBy(({ label }, option) => sameJsonValue(label, option.label))
  pairBy(({ label }, option) => isNearlySaid(label, option.label))
  if (before.length === options.length) pairBy((one, option) => before.indexOf(one) === options.indexOf(option))
  const taken = new Set(before.map(({ id }) => id))
  return options.map((option) => {
    const id = ids.get(option) ?? newId('answer', taken)
    taken.add(id)
    return { ...option, id }
  })
}

const idsIn = (list: readonly ActionData[]): Set<string> =>
  new Set(list.flatMap((step) => [step.id, ...blockBodies(step).flatMap((body) => [...idsIn(body)])]))

/** Not counted, as on the page of the maker: a gift that is new must not be taken for one that is gone and was given. */
export function newId(base: string, taken: ReadonlySet<string>): string {
  const id = markedId(base, newIdMark())
  return taken.has(id) ? newId(base, taken) : id
}
