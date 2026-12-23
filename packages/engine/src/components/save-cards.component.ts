import { Component } from 'excalibur'
import type { SaveSlotId, SaveSlotInfo } from '../services/save-store.ts'
import type { SaveCardFailure } from '../services/save-menu.ts'

/**
 * What the save page knows of the slots, on the session singleton of a run.
 * `SaveMenuSystem` is the only writer. Runtime and local: never saved, never sent.
 */
export class SaveCardsComponent extends Component {
  /** What the store said last; `null` until it has answered. */
  public slots: readonly SaveSlotInfo[] | null = null
  /** The store could not be read at all. */
  public unreadable = false
  /** Slots something is being done to, until that has an answer. */
  public readonly busy = new Set<SaveSlotId>()
  /** What went wrong last with a slot, until something goes right there or the reason is over. */
  public readonly failures = new Map<SaveSlotId, SaveCardFailure>()
  /** Goes up with each reading, so an answer that was overtaken is told from the last one. */
  public reading = 0
}
