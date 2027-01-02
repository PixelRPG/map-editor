import { Component } from 'excalibur'

/**
 * The text box that is open right now — pure data on the session
 * singleton, written by `DialogueSystem`. Each player reads at
 * their own pace: of an open box only the text crosses the line, in all
 * its languages, and never the page somebody is on.
 *
 * `pages` are the wrapped lines of the whole text, wrapped again when the
 * box gets another width; `revealed` counts the
 * characters of the current page already shown, fractional so a slow
 * frame does not drop a character. The two input flags carry what the
 * devices said since the last tick: `confirmWasHeld` is the previous
 * tick's held confirm (for edge detection), `tapQueued` a pointer tap
 * that has not been consumed yet.
 */
export class DialogueStateComponent extends Component {
  public page = 0
  public revealed = 0
  public confirmWasHeld = true
  public tapQueued = false
  /** Whom the others wait for, beside the box for a moment after one of them pressed. `StillBusySystem` writes it. */
  public waitsFor: string | null = null
  /** Closed by the hands at this device alone: the leader of the run has read it before. */
  public isOwn = false
  /** Somebody at this device has pressed at the end of it. */
  public isRead = false

  constructor(
    public pages: readonly (readonly string[])[],
    public readonly speaker: string | null,
    /** An `ask` prompt: the box stays open after its last page, the rows take over. */
    public readonly hold = false,
    /** Which text it is, for whoever says they have read it; 0 = one without a number. */
    public readonly number = 0,
  ) {
    super()
  }
}
