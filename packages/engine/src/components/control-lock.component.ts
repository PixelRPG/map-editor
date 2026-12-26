import { Component } from 'excalibur'

/**
 * Presence-as-signal marker on the session singleton: while it is there,
 * `InputSystem` publishes neutral intent. It takes the player's steering,
 * not the world's time: people walk and animations run on, and only enemies hold
 * back, because the hero cannot step away (`HostileAiSystem`).
 *
 * Runtime only. Lives on the scene's singleton, so it is gone with the
 * scene it belonged to.
 */
export class ControlLockComponent extends Component {}
