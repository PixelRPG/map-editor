import { Component } from 'excalibur'

/**
 * Marker: the action button does not start this one's words or actions. Set by
 * whatever makes a thing too hostile to talk to (an enemy that chases the hero),
 * so that triggers need to know nothing about combat.
 */
export class WontTalkComponent extends Component {}
