import { Component } from 'excalibur'

/**
 * Marker: this entity's `auto` trigger is due and has not fired yet.
 * {@link TriggerSystem} marks the map's `auto` entities when a run shows
 * the map and takes the marks off one by one, so a second list waits for
 * the first instead of being refused as a re-trigger.
 */
export class AutoDueComponent extends Component {}
