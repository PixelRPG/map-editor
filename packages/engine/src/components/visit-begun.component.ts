import { Component } from 'excalibur'

/**
 * On the session singleton: every `auto` list of this map has begun, or it has
 * none. `TriggerSystem` sets it once per visit. An autosave waits for it,
 * because one of those lists may end the game.
 */
export class VisitBegunComponent extends Component {}
