import { Component } from 'excalibur'

/**
 * On the session singleton of a scene that only shows a run another device
 * leads. The save record is then theirs. `MapScene` leaves out every system that
 * `decides`; a system that does both asks `looksOn(scene)` before it decides.
 * Runtime and local: never saved, never sent.
 *
 * Who is played here and whose eyes one sees with is asked in
 * `services/whose-eyes.ts`, never here.
 */
export class LooksOnComponent extends Component {
  /** What the one is called who leads the run, where they have said it. */
  public leader: string | null = null

  constructor(
    /** The hero somebody at this device plays; `null` = nobody here plays, they only watch. */
    public readonly plays: string | null = null,
    /** The hero they watch as long as they play none; `null` before one is there. */
    public watches: string | null = null,
  ) {
    super()
  }
}
