import { Component } from 'excalibur'
import type { Hand } from '../utils/coming-in.ts'

/**
 * What is pressed for text boxes, questions, menus, Skip and the pause: pure data
 * on the session singleton, for these belong to the whole scene and to no hero.
 *
 * Written by {@link InputSystem}. All of it is published even while
 * {@link ControlLockComponent} holds the steering: a text box has to be
 * dismissable by the very input the lock silences. What steers a hero is
 * {@link InputSourceComponent}.
 */
export class MenuIntentComponent extends Component {
  constructor(
    /** The confirm button (Enter / Space / touch A / controller). */
    public confirmHeld = false,
    /** Up/down for a menu: -1 up, 1 down, 0 neither. */
    public menuY = 0,
    /** The cancel button (Escape / controller B). */
    public cancelHeld = false,
    /**
     * Escape alone, without the controller's B: it skips a scene that offers it,
     * and pauses where nothing nearer wants it (`RunPauseSystem`).
     */
    public skipHeld = false,
    /** What only ever means pause: P, the button on screen and a controller's start button. */
    public pauseHeld = false,
    /** Left/right for a menu, like `menuY`: -1 left, 1 right. */
    public menuX = 0,
  ) {
    super()
  }

  /** Whose hand is on what {@link pauseHeld} and {@link skipHeld} tell of; `null` = nobody's. */
  public pauseHand: Hand | null = null
  /** The places of the gamepads that were used in this step, whoever they belong to. Only where several can play. */
  public usedPads: readonly number[] = []
  /** Those of them that play nobody and have to be asked about. */
  public strangePads: readonly number[] = []
  /** Whether confirm is held by somebody here who has to wait until another one has read or chosen. */
  public othersConfirm = false
  /** Whether a key that plays went down in this step. */
  public usedKeyboard = false
}
