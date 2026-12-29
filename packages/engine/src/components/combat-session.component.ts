import { Component } from 'excalibur'

/**
 * `combat-action`'s clock, on the session singleton: one for the scene. What is
 * true of one hero only is on that hero, {@link HeroFightComponent}.
 *
 * Excalibur hands each system an elapsed-ms delta, not a
 * timestamp, and combat needs a common now: a swing cooldown, an i-frame
 * window and a respawn timer that disagreed about the time would drift
 * apart. `MeleeAttackSystem` — first of the system list — advances
 * `nowMs` once per tick and every later combat system reads it. Keeping
 * it here rather than on a system is the same rule
 * `PlayerSessionComponent` follows: systems are stateless, scenes are not.
 */
export class CombatSessionComponent extends Component {
  /** Milliseconds elapsed in this scene, advanced by `MeleeAttackSystem`. */
  public nowMs = 0
}
