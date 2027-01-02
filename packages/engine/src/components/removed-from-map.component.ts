import { Component } from 'excalibur'
import type { ObjectPlacement } from '../types/data/index.ts'

/**
 * On a placed thing that somebody removed from the map while it was in the middle of a
 * list in a run: it goes when the list is over (`EventActionSystem`), or a talk would
 * break off. Runtime only and never saved.
 */
export class RemovedFromMapComponent extends Component {
  /** `home`: where the map had it. */
  constructor(public readonly home: ObjectPlacement) {
    super()
  }
}
