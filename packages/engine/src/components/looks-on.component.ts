import { Component } from 'excalibur'

/**
 * Presence-as-signal marker on the session singleton: while it is there this
 * scene only shows a run that another device leads. The save record is then
 * theirs. `MapScene` leaves out every system that `decides`; a system that does
 * both asks `looksOn(scene)` before it decides. Runtime and local: never saved,
 * never sent.
 */
export class LooksOnComponent extends Component {}
