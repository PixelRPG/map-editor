/**
 * Run toasts that wait for the in-game text box: on a phone both sit at
 * the bottom edge, and a toast over the dialogue hides the words being
 * read. Event-driven: `flush` is called when the engine reports the box
 * closed, `clear` when the run ends.
 */
export class RunToastQueue {
  private _pending: string[] = []
  private readonly _shown = new Map<string, { dismiss(): void }>()

  constructor(private readonly _show: (message: string) => { dismiss(): void }) {}

  /** Show now, or hold until {@link flush} while the text box is open. */
  push(message: string, boxOpen: boolean): void {
    if (boxOpen) this._pending.push(message)
    else this._say(message)
  }

  /** The text box closed: show what was held, in order. */
  flush(): void {
    const held = this._pending
    this._pending = []
    for (const message of held) this._say(message)
  }

  /** The run ended: held and shown toasts describe a game that is gone. */
  clear(): void {
    this._pending = []
    for (const toast of this._shown.values()) toast.dismiss()
    this._shown.clear()
  }

  /** Whoever steps on the same door again and again must not have to read it so many times. */
  private _say(message: string): void {
    this._shown.get(message)?.dismiss()
    this._shown.set(message, this._show(message))
  }
}
