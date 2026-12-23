import { Component } from 'excalibur'

/**
 * On the session singleton of a scene built from a save, on the map it was
 * taken on: what went off by itself before does not go off again.
 * `TriggerSystem` takes it away as the run begins, so every other start,
 * a door and a new run, is a new visit without anybody saying so.
 */
export class VisitGoesOnComponent extends Component {}
