import { Component } from 'excalibur'

/**
 * On the session singleton of a map that is being left: somebody went through a
 * door, and the next map is on its way. The hero still walks here meanwhile, but
 * nothing begins any more, since the map would take it away half done.
 * `ProjectLoader` sets it, and takes it off again when the other map does not come.
 */
export class DoorTakenComponent extends Component {}
