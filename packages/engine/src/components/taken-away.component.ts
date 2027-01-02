import { Component, type Entity } from 'excalibur'
import type { ObjectPlacement } from '../types/data/index.ts'

/** A body an edit took off the map in a run. */
export interface TakenAway {
  /** It is out of the world. What it lived through is still on it. */
  readonly body: Entity
  /** Where the map had it. */
  readonly home: ObjectPlacement
}

/**
 * Session-singleton: what was removed from the map while its world is alive, by placement id, so that an undo
 * brings it back as it was when it went (`services/thing-in-run.ts`). It ends with the run and is never saved.
 */
export class TakenAwayComponent extends Component {
  readonly things = new Map<string, TakenAway>()
}
