import { Component } from 'excalibur'

/**
 * On the session singleton of a map somebody is leaving: they went through a
 * door, and the next map is on its way. Their hero still walks here meanwhile, but
 * nothing begins for them any more, since the map would take it away half done.
 * `ProjectLoader` sets it, and takes it off again when they are gone or the other map does not come.
 */
export class DoorTakenComponent extends Component {
  /** @param playerIds who goes; `null` = everybody who is on the map. */
  constructor(public readonly playerIds: readonly string[] | null = null) {
    super()
  }
}
