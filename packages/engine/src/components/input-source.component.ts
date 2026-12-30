import { Component } from 'excalibur'

/**
 * What the player of a hero wants them to do right now: pure data on the hero,
 * decoupled from any device.
 *
 * Transport-ready rule 3 (AGENTS.md): gameplay systems read input from this
 * component, never from a device. {@link InputSystem} writes that of the player
 * at this device, from the keyboard, the gamepads and the touch controls. A second
 * pad, a peer's network frames, a replay or an AI driver write the same shape on
 * the hero they steer.
 *
 * `moveX`/`moveY` form a normalised direction vector (diagonals are
 * pre-scaled by the writer, see `readMovementInput`). `actionHeld` and
 * `attackHeld` are raw held states; consumers do their own edge
 * detection (`PlayerSystem` via `PlayerActorComponent.actionWasHeld`,
 * `MeleeAttackSystem` via `HeroFightComponent.attackWasHeld`).
 *
 * The two buttons are separate because they mean opposite things to the
 * same tile: action *talks to* the thing in front of you, attack *hits*
 * it. Overloading one button would make "open the chest" and "smash the
 * chest" indistinguishable at the point where the intent arrives.
 *
 * What a text box, a menu and the pause hear belongs to the whole scene:
 * {@link MenuIntentComponent}.
 */
export class InputSourceComponent extends Component {
  constructor(
    public moveX = 0,
    public moveY = 0,
    public actionHeld = false,
    public attackHeld = false,
    /**
     * The action button is down, also while a lock silences `actionHeld`: the
     * press that closed a text box is no new one once the lock lifts.
     */
    public actionDown = false,
  ) {
    super()
  }

  /**
   * Which way they hold now, where that is not the way they go: a step in which
   * somebody at another device turned has a mean of both. `null` = the same.
   */
  public heading: { readonly x: number; readonly y: number } | null = null
}
