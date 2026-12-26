import type Gtk from '@girs/gtk-4.0'

/**
 * Fills a part of a page when somebody sees it. The rows of a hidden page took
 * their time from opening a game and from every edit elsewhere. What the page
 * knows (what is open, who has it open, what went away) is not kept waiting,
 * only its widgets; whoever reaches into those calls {@link catchUp} first.
 */
export class UntilShown {
  private waiting: (() => void) | null = null

  constructor(private readonly part: Gtk.Widget) {
    part.connect('map', () => this.catchUp())
  }

  /** Call `fill` now where the part is on screen, else once when it is asked for. The last one given counts. */
  fillWith(fill: () => void): void {
    this.waiting = fill
    if (this.part.get_mapped()) this.catchUp()
  }

  /** Bring the part up to date, seen or not. */
  catchUp(): void {
    const fill = this.waiting
    this.waiting = null
    fill?.()
  }

  /** Whether the widgets show something older than what the page knows. */
  get isBehind(): boolean {
    return this.waiting !== null
  }
}
