import { type ActionData, blockBodies } from '@pixelrpg/engine'

import { type ActionPath, bodyList, type ListPlace, resolveList } from './action-list-path.model.ts'
import { missingReason, withOtherwise } from './event-action-model.ts'

/** GTK-free half of a card's way into a branch of the block beside it, and out of the branch it is in. */

/** One branch of a block that stands right before or after a card. */
export interface BranchBeside {
  readonly block: ActionData
  readonly body: string
  /** Whether the card may be in there: an answer asks no second question, and lists nest only so deep. */
  readonly fits: boolean
}

/** Whether `action`, with all it holds, may be in a list at `place`. */
export function fitsInto(action: ActionData, place: ListPlace): boolean {
  if (missingReason(action.type, place) !== null) return false
  const inside = placeInside(action, place)
  return blockBodies(action).every((body) => body.every((held) => fitsInto(held, inside)))
}

const placeInside = (block: ActionData, place: ListPlace): ListPlace => ({
  depth: place.depth + 1,
  questions: place.questions && block.type !== 'ask',
})

function bodiesOf(action: ActionData | undefined): string[] {
  if (action?.type === 'if') return ['then', 'otherwise']
  if (action?.type === 'repeat') return ['actions']
  return action?.type === 'ask' ? action.options.map(({ id }) => id) : []
}

/** The branches the card at `index` could go into. `list` is at `place`. */
export function branchesBeside(list: readonly ActionData[], index: number, place: ListPlace): BranchBeside[] {
  return [list[index - 1], list[index + 1]].flatMap((block) =>
    bodiesOf(block).map((body) => ({ block, body, fits: fitsInto(list[index], placeInside(block, place)) })),
  )
}

/** Put the card at `index` into a branch beside it, at the end it comes from: what happens first stays first. */
export function moveIntoBranch(list: ActionData[], index: number, { block, body }: BranchBeside): void {
  const at = list.findIndex(({ id }) => id === block.id)
  if (at < 0 || !list[index]) return
  // "Otherwise" is there only once somebody wants it.
  if (block.type === 'if' && body === 'otherwise') list[at] = withOtherwise(block)
  const branch = bodyList(list[at], body)
  if (!branch) return
  const [card] = list.splice(index, 1)
  if (at < index) branch.push(card)
  else branch.unshift(card)
}

/** Put the card at `index` of the list at `path` right behind the block it is in. */
export function moveOut(root: ActionData[], path: ActionPath, index: number): void {
  const step = path[path.length - 1]
  const list = resolveList(root, path)?.list
  const outer = resolveList(root, path.slice(0, -1))?.list
  const at = step ? (outer?.findIndex(({ id }) => id === step.action) ?? -1) : -1
  if (!list?.[index] || !outer || at < 0) return
  outer.splice(at + 1, 0, ...list.splice(index, 1))
}
