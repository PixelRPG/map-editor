import {
  ASK_MAX_OPTIONS,
  ASK_MIN_OPTIONS,
  BLOCK_MAX_DEPTH,
  blockBodies,
  isActionData,
  isBlockAction,
} from './ActionData.ts'

/**
 * Deep-check a list: every entry well-formed, ids unique across the list
 * and every nested body (an id never repeats anywhere in one list), each
 * `ask`'s options sane, and no block nested past {@link BLOCK_MAX_DEPTH}.
 * Entity `actions` components and routines are held to the same rules.
 */
export function actionListErrors(list: readonly unknown[]): string[] {
  return checkList(list, new Set(), 0)
}

/**
 * `depth` is the level of `list` itself: the root list is 0, the body of
 * a block in it is 1. A block AT the cap would hold a body one level past
 * it, so it is refused there rather than after the descent — the message
 * then names the block the author can see.
 */
function checkList(list: readonly unknown[], seen: Set<string>, depth: number): string[] {
  const errors: string[] = []
  list.forEach((entry, i) => {
    if (!isActionData(entry)) {
      errors.push(`entry ${i} is not a valid action`)
      return
    }
    if (seen.has(entry.id)) errors.push(`duplicate action id "${entry.id}"`)
    seen.add(entry.id)
    if (!isBlockAction(entry)) return
    if (depth >= BLOCK_MAX_DEPTH) {
      errors.push(`${entry.type} "${entry.id}" nests deeper than ${BLOCK_MAX_DEPTH} levels`)
      return
    }
    if (entry.type === 'ask') {
      const count = entry.options.length
      if (count < ASK_MIN_OPTIONS || count > ASK_MAX_OPTIONS) {
        errors.push(`ask "${entry.id}" needs ${ASK_MIN_OPTIONS}-${ASK_MAX_OPTIONS} options, has ${count}`)
      }
      const optionIds = new Set<string>()
      for (const option of entry.options) {
        if (optionIds.has(option.id)) errors.push(`ask "${entry.id}" has duplicate option id "${option.id}"`)
        optionIds.add(option.id)
      }
      if (entry.cancelOptionId !== undefined && !optionIds.has(entry.cancelOptionId)) {
        errors.push(`ask "${entry.id}" cancelOptionId "${entry.cancelOptionId}" is not one of its options`)
      }
    }
    for (const body of blockBodies(entry)) errors.push(...checkList(body, seen, depth + 1))
  })
  return errors
}
