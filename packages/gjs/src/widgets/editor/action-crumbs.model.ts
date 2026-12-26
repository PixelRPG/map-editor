import type { ActionData } from '@pixelrpg/engine'
import { type ActionPath, bodyList, STEPS_BODY } from './action-list-path.model.ts'
import type { WordsOf } from './event-action-model.ts'

/**
 * GTK-free half of an action page's header: what the page is called and
 * the trail that says where it is. Both are read from the live list at the
 * page's path every time, so a renamed answer or an edited condition shows
 * without anything keeping a copy.
 */

/** The words a trail is made of; the widget side translates them. */
export interface CrumbWords {
  thenBody: string
  otherwise: string
  eachTime: string
  theWay: string
  /** An answer whose label is still empty; `index` is 0-based. */
  answer(index: number): string
  /** A block by its row title ("If “Gate open” is true"). */
  block(action: ActionData): string
  /** What an authored text says in the language the page writes in. */
  says: WordsOf
}

export interface PageCrumbs {
  /** The page's title: the body's short name, or the answer's label. */
  readonly title: string
  /** Thing, then block and body per level; the last one is this page. */
  readonly segments: readonly string[]
}

/** The name of body `body` of the block `action`. */
export function bodyTitle(action: ActionData, body: string, words: CrumbWords): string {
  if (action.type === 'ask') {
    const index = action.options.findIndex((option) => option.id === body)
    return words.says(action.options[index]?.label).trim() || words.answer(index)
  }
  if (body === STEPS_BODY) return words.theWay
  if (body === 'then') return words.thenBody
  return body === 'otherwise' ? words.otherwise : words.eachTime
}

/** Title and trail of the page at `path`, or `undefined` once the path leads nowhere. */
export function pageCrumbs(
  root: ActionData[],
  path: ActionPath,
  owner: string,
  words: CrumbWords,
): PageCrumbs | undefined {
  const segments = [owner]
  let list = root
  let title = owner
  for (const step of path) {
    const action = list.find((a) => a.id === step.action)
    // A walk's steps are the last level of a path: there is no list behind them.
    const steps = action?.type === 'move-route' && step.body === STEPS_BODY
    const next = action && !steps ? bodyList(action, step.body) : []
    if (!action || !next) return undefined
    title = bodyTitle(action, step.body, words)
    segments.push(words.block(action), title)
    list = next
  }
  return { title, segments }
}

const SEPARATOR = ' › '
const ELLIPSIS = '…'
/** About two lines of caption text on a 360 px window. */
export const TRAIL_BUDGET = 90
/** The thing's name and the outer levels give way first. */
const OUTER_LENGTH = 28
/** The block around this page and the page's own name stay whole unless absurdly long. */
const NEAR_LENGTH = 120

export function clip(text: string, length: number): string {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length <= length ? chars.join('') : `${chars.slice(0, length - 1).join('')}${ELLIPSIS}`
}

/** One line per list from the thing to this page: the thing, then each block with the body one went into. */
export function levelsOf([owner, ...rest]: readonly string[]): string[] {
  const levels = [owner]
  for (let at = 0; at < rest.length; at += 2) levels.push(fullTrail(rest.slice(at, at + 2)))
  return levels
}

/** Every level, unshortened: the tooltip and what a screen reader hears. */
export function fullTrail(segments: readonly string[]): string {
  return segments.join(SEPARATOR)
}

/**
 * The trail as the header shows it. The thing's name, the block around
 * this page and the page itself always stay; outer levels are kept while
 * they fit {@link TRAIL_BUDGET}, nearest first, and the rest become one "…".
 */
export function shortTrail(segments: readonly string[]): string {
  const nearFrom = Math.max(1, segments.length - 2)
  const head = segments.slice(0, 1).map((s) => clip(s, OUTER_LENGTH))
  const near = segments.slice(nearFrom).map((s) => clip(s, NEAR_LENGTH))
  const outer = segments.slice(1, nearFrom).map((s) => clip(s, OUTER_LENGTH))
  const join = (kept: string[]) =>
    fullTrail([...head, ...(kept.length < outer.length ? [ELLIPSIS] : []), ...kept, ...near])
  let kept: string[] = []
  // Whole levels only: a block without its body name would read as another level.
  for (let from = outer.length - 2; from >= 0; from -= 2) {
    const next = outer.slice(from)
    if (join(next).length > TRAIL_BUDGET) break
    kept = next
  }
  return join(kept)
}
