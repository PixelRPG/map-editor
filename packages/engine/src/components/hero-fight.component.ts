import { Component } from 'excalibur'

/**
 * How a hero stands in a fight, each for themselves: the attack button's edge, the
 * swing cooldown and how long nobody hurts them. Attached by the first combat
 * system that asks (`heroFight`), gone when the run ends. The clock is that of
 * the scene, {@link CombatSessionComponent}.
 */
export class HeroFightComponent extends Component {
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
