/**
 * Run toasts that wait for the in-game text box: on a phone both sit at
 * the bottom edge, and a toast over the dialogue hides the words being
 * read. Event-driven: `flush` is called when the engine reports the box
 * closed, `clear` when the run ends.
 */
export class RunToastQueue {
  private _pending: string[] = []

  constructor(private readonly _show: (message: string) => void) {}

  /** Show now, or hold until {@link flush} while the text box is open. */
  push(message: string, boxOpen: boolean): void {
    if (boxOpen) this._pending.push(message)
    else this._show(message)
  }

  /** The text box closed: show what was held, in order. */
  flush(): void {
    const held = this._pending
    this._pending = []
    for (const message of held) this._show(message)
  }

  /** The run ended: held toasts describe a game that is gone. */
  clear(): void {
    this._pending = []
  }
}
