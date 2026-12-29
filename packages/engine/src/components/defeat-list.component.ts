import { Component } from 'excalibur'

/**
 * The list of somebody who was defeated, on an entity of its own: the body
 * leaves the world at once, and a run ends with the entity it is on. What the
 * list needs of the body was copied over when it fell.
 *
 * The list of somebody who goes away in the middle of it (`go-away`) ends on
 * one too; it is `begun` from the start.
 *
 * Runtime only. `TriggerSystem` makes and removes it.
 */
export class DefeatListComponent extends Component {
  /** `false` while another list that holds the game up is running. */
  public begun = false
  /**
   * The body is gone for good, and that is written down only when the list
   * begins: a door taken before would otherwise lose the list for ever.
   */
  public removesThing = false

  constructor(
    /** Whose list it is; what a flag of that thing alone is filed under. `null` = no placed thing. */
    public readonly placementId: string | null,
    public readonly once: boolean,
    /** Whose hero struck the last blow; absent = no hero's. */
    public readonly playerId?: string,
  ) {
    super()
  }
}
