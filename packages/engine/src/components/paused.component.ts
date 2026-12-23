import { Component } from 'excalibur'

/**
 * Presence-as-signal marker on the session singleton: while it is there the
 * run stands still. `MapScene` steps no system but those listed in
 * `scenes/paused-step.ts`; nobody has to ask for this component to stand still.
 *
 * Set and taken with `pauseRun` / `resumeRun` when the player pauses, and by
 * `openMenu` / `closeMenu` for any other menu. Runtime and local: never
 * saved, never sent, so a pause is this participant's own.
 */
export class PausedComponent extends Component {
  /** @param byPlayer `false` = a page of the game holds the run; it goes on when that page says so. */
  constructor(public readonly byPlayer = true) {
    super()
  }
}
