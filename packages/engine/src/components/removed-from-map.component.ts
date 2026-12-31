import { Component } from 'excalibur'

/**
 * On a placed thing that somebody removed from the map while it was in the middle of a
 * list in a run: it goes when the list is over (`EventActionSystem`), or a talk would
 * break off. Runtime only and never saved.
 */
export class RemovedFromMapComponent extends Component {}
