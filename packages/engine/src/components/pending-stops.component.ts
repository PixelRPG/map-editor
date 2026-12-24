import { Component } from 'excalibur'
import type { StopGap } from '../entity/round.ts'

/**
 * Somebody's round is being drawn: every tap on the canvas sets or takes away
 * a stop of this placement, and reaches no tool.
 *
 * The third of the pending taps, beside {@link PendingArrivalPickComponent} and
 * {@link PendingPlacementMoveComponent}, and session state for their reason:
 * `TileEditorSystem` alone decides what a tap means. Unlike them it stays armed
 * until the host takes it off, because a round has more than one stop.
 *
 * Never on the op-log: only the placement edits it leads to are commands.
 */
export class PendingStopsComponent extends Component {
  /** Where the next stop goes if the last tap took one away. */
  public gap: StopGap | null = null

  constructor(public readonly placementId: string) {
    super()
  }
}
