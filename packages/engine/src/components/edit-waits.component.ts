import { Component } from 'excalibur'
import type { ObjectPlacement } from '../types/data/index.ts'

/**
 * On a placed thing that somebody edited while it was over a head or in the middle of a
 * list in a run: it is built again when it is free (`WaitingEditsSystem`). Runtime only and never saved.
 */
export class EditWaitsComponent extends Component {
  /** `before`: where the map had it when it was built. */
  constructor(public readonly before: ObjectPlacement) {
    super()
  }
}
