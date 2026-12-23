// Which walk's way the map shows: of the cards and steps pages that are open,
// the one opened or edited last. GTK-free so it can be specced.

import { type ActionData, blockBodies } from '@pixelrpg/engine'
import type { MoveAction } from './move-route.model.ts'

/**
 * The walks a run of `list` passes on its way to the walk `id`, which is last:
 * those before it in its own list and before each block around it. A walk
 * inside an earlier block may or may not run, so it is left out. `null` when
 * `id` names no walk.
 */
export function walkLineage(list: readonly ActionData[], id: string): MoveAction[] | null {
  const before: MoveAction[] = []
  for (const action of list) {
    if (action.id === id) return action.type === 'move-route' ? [...before, action] : null
    for (const body of blockBodies(action)) {
      const inside = walkLineage(body, id)
      if (inside) return [...before, ...inside]
    }
    if (action.type === 'move-route') before.push(action)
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
  lineage(list: readonly ActionData[]): MoveAction[] | null {
    for (let i = this._open.length - 1; i >= 0; i--) {
      const lineage = walkLineage(list, this._open[i].id)
      if (lineage) return lineage
    }
    return null
  }
}
