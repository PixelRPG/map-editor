// Which walk's way the map shows: of the cards and steps pages that are open,
// the one opened or edited last. GTK-free so it can be specced.

import { type ActionData, blockBodies, type WalkPreview } from '@pixelrpg/engine'

/** What a run has done when it comes to a walk, which is the last of `walks`. */
export type WalkLineage = Required<Pick<WalkPreview, 'walks' | 'flags'>>

/** A `repeat` in a `repeat` may walk thousands of times; the map is not that large. */
const MOST_WALKS = 200

const NOTHING: WalkLineage = { walks: [], flags: {} }

const then = (a: WalkLineage, b: WalkLineage): WalkLineage => ({
  walks: [...a.walks, ...b.walks],
  flags: { ...a.flags, ...b.flags },
})

/** What `action` does in every run. What is in an `if` or behind an answer may never happen. */
function surely(action: ActionData): WalkLineage {
  if (action.type === 'move-route') return { walks: [action], flags: {} }
  if (action.type === 'set-flag') return { walks: [], flags: { [action.flag]: action.value } }
  if (action.type !== 'repeat' || action.times < 1) return NOTHING
  const once = action.actions.map(surely).reduce(then, NOTHING)
  const times = once.walks.length > 0 ? Math.min(action.times, Math.ceil(MOST_WALKS / once.walks.length)) : 1
  return { walks: Array.from({ length: times }, () => once.walks).flat(), flags: once.flags }
}

/**
 * What a run of `list` does on its way to the walk `id`: before it in its own
 * list and before each block around it. `null` when `id` names no walk.
 */
export function walkLineage(list: readonly ActionData[], id: string): WalkLineage | null {
  let before = NOTHING
  for (const action of list) {
    if (action.id === id) return action.type === 'move-route' ? then(before, surely(action)) : null
    for (const body of blockBodies(action)) {
      const inside = walkLineage(body, id)
      if (inside) return then(before, inside)
    }
    before = then(before, surely(action))
  }
  return null
}

/** What shows a walk: its expanded card, or the page of its steps. */
export type WalkView = 'card' | 'page'

/** The open views of walks, oldest first. */
export class OpenWalks {
  private _open: { view: WalkView; id: string }[] = []

  /** A view appeared. One that is already open (drawn again) keeps its place. */
  open(view: WalkView, id: string): void {
    if (!this._open.some((entry) => entry.view === view && entry.id === id)) this._open.push({ view, id })
  }

  close(view: WalkView, id: string): void {
    this._open = this._open.filter((entry) => entry.view !== view || entry.id !== id)
  }

  /** The walk `id` was edited: it counts as the last one opened. */
  touch(id: string): void {
    this._open.sort((a, b) => Number(a.id === id) - Number(b.id === id))
  }

  /** The lineage of the latest open walk that `list` still holds. */
  lineage(list: readonly ActionData[]): WalkLineage | null {
    for (let i = this._open.length - 1; i >= 0; i--) {
      const lineage = walkLineage(list, this._open[i].id)
      if (lineage) return lineage
    }
    return null
  }
}
