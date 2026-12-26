import { Component } from 'excalibur'
import type { FlagValues } from '../format/save-record.ts'
import type { ActionData } from '../types/data/ActionData.ts'

/** The `move-route` whose card or steps page is open in the editor. */
export interface WalkPreview {
  /** The selected thing whose list is being edited. */
  ownerId: string
  /**
   * The walks of that list in run order up to the open one, which is last and
   * the one drawn. The earlier ones say where its walker starts from.
   */
  walks: readonly Extract<ActionData, { type: 'move-route' }>[]
  /** What the list has set for certain before the open walk. A gate it opened is out of the way by then. */
  flags?: Readonly<FlagValues>
}

/**
 * Session-singleton request to draw a walk's way. Editor state of this
 * participant: never saved, never sent to peers, not undoable.
 */
export class WalkPreviewComponent extends Component {
  constructor(public readonly preview: WalkPreview) {
    super()
  }
}
