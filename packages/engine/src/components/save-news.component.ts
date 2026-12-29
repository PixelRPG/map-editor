import { Component } from 'excalibur'
import type { SaveFailure } from '../services/save-refusal.ts'

/**
 * How the last save went that a step of the game asked for, until the player
 * was told, on the session singleton. Runtime only and never saved. A door
 * hands it on.
 */
export class SaveNewsComponent extends Component {
  constructor(
    /** `null` = nothing to tell. */
    public news: 'saved' | SaveFailure | null = null,
    /** How long it has been there to read. */
    public shownMs = 0,
  ) {
    super()
  }
}
