import { Component } from 'excalibur'
import type { TileCoord } from '../services/actor-tile.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import type { WalkPreview } from './walk-preview.component.ts'

/** The way of a walk while it is drawn on the map. */
export interface WayDraft {
  /** The host's name for the question, see `PendingArrivalPickComponent`. */
  readonly askId: string
  /** The walks of the list up to the one being drawn, which is last; its steps are the drawing. */
  readonly preview: WalkPreview
  /** Where the walk begins, when a tap had to say so: nothing on this map tells. */
  readonly start: TileCoord | null
  /** What each tap added to, the newest last. */
  readonly before: readonly { readonly start: TileCoord | null; readonly steps: readonly MoveStep[] }[]
}

/**
 * The way of a walk is being drawn: every tap on the canvas goes on to that
 * tile and reaches no tool.
 *
 * Beside `PendingStopsComponent`, and session state for its reason. A draft
 * and not an edit per tap: the list is often on another map, in the Library or
 * in a routine, and the whole drawing is one undo step there.
 */
export class PendingWayComponent extends Component {
  constructor(public readonly draft: WayDraft) {
    super()
  }
}
