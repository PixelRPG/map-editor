import { Component } from 'excalibur'
import type { SaveSlotId, SaveSlotInfo } from '../services/save-store.ts'

/**
 * The title page of the game, on the session singleton for as long as it is
 * shown. The scene below it is never stepped, not even once: its run is not the
 * one the player begins. `TitleSystem` is the only writer after it was set.
 * Runtime and local: never saved, never sent.
 */
export class TitleStateComponent extends Component {
  /** What the store said; `null` while it is asked. */
  public slots: readonly SaveSlotInfo[] | null = null
  /** The store could not be read, or did not answer in time. */
  public unreadable = false
  /** Saves that looked well and did not load. */
  public readonly failed = new Set<SaveSlotId>()
  /** The player has picked how to begin, and it is on its way. */
  public begun: 'new-game' | SaveSlotId | null = null
  /** Goes up with each reading, so a late answer is told from the last one. */
  public reading = 0

  /** @param picture where the picture behind the page is loaded from; `null` = the colour alone. */
  constructor(public readonly picture: string | null = null) {
    super()
  }
}
