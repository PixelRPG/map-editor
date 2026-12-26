import { Component } from 'excalibur'

/**
 * `combat-action`'s per-scene session state, on the session singleton.
 *
 * Holds the things that are true of the *playthrough* rather than of any
 * one actor: the shared clock, the attack button's edge, the swing
 * cooldown and how long nobody hurts the hero.
 *
 * **The clock.** Excalibur hands each system an elapsed-ms delta, not a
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
  /** Edge-trigger for the attack button — true while it is held down. */
  public attackWasHeld = false
  /** Clock reading before which the hero may not swing again. */
  public nextSwingAtMs = 0
  /**
   * Clock reading before which no enemy hurts the hero by touch: for the interval of the one that did
   * last, whoever comes next, and a moment longer than the player was busy. The later of the two counts.
   */
  public safeUntilMs = 0
}
