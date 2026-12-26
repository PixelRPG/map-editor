import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

/** One tip: a sentence and the widget it points at. */
export interface CoachStep {
  /** Stable key the {@link CoachStore} remembers the step by. */
  id: string
  text: string
  /** The widget to point at, resolved when the step is shown (`null` skips the step). */
  target: () => Gtk.Widget | null
  position: () => Gtk.PositionType
  /** Point at the centre of the target instead of its edge. */
  centre?: boolean
  /** Move away what a bubble of this height would lie on; what it returns moves it back. */
  makeRoom?: (bubblePx: number) => () => void
}

/** What has been shown already — owned by the app (GSettings), not by the widget. */
export interface CoachStore {
  isSeen(id: string): boolean
  markSeen(id: string): void
  /** Forget a tip that had to go before anybody could read it. */
  markUnseen(id: string): void
}

/** GTK's arrow between a popover and what it points at. */
const ARROW_PX = 12

/** What one sees of a bubble. A popover counts the room for its shadow too, which is as much again. */
function seenHeight(popover: Gtk.Popover): number {
  const bubble = popover.get_first_child() ?? popover
  return bubble.measure(Gtk.Orientation.VERTICAL, -1)[1] + ARROW_PX
}

/**
 * First-run tips as non-modal popovers: `autohide` off and a capture-phase
 * click gesture on `root` that never claims the sequence, so a mark can
 * never swallow a stroke. One mark at a time; a
 * press anywhere under `root` dismisses it and brings up the next unseen
 * one. A step counts as seen the moment it is shown, so leaving the map
 * (which stops the marks) does not bring it back. Only one that was held back
 * counts as unseen again.
 */
export class CoachMarks {
  private readonly _steps: readonly CoachStep[]
  private readonly _store: CoachStore
  private _queue: CoachStep[] = []
  private _popover: Gtk.Popover | null = null
  private _currentId: string | null = null
  /** The step of the tour on screen; `null` for none, and for one somebody asked for. */
  private _touring: CoachStep | null = null
  private _held = false
  private _giveBack: (() => void) | null = null

  constructor(
    private readonly _root: Gtk.Widget,
    steps: readonly CoachStep[],
    store: CoachStore,
    /** Begins a run, which holds the tour: a press on it is done with no tip but its own. */
    private readonly _play: () => Gtk.Widget | null = () => null,
  ) {
    this._steps = steps
    this._store = store
    const press = new Gtk.GestureClick({ button: 0, propagationPhase: Gtk.PropagationPhase.CAPTURE })
    press.connect('pressed', (_press, _count, x, y) => {
      if (!this._leavesForRun(x, y)) this.dismiss()
    })
    _root.add_controller(press)
    _root.connect('unmap', () => this.stop())
  }

  /** Id of the mark on screen right now, `null` while none is visible. */
  get visibleId(): string | null {
    return this._popover?.get_mapped() ? this._currentId : null
  }

  /**
   * Keep the tour back while something lies over the things it points at; the
   * tip that is up comes back after. One somebody asked for stays.
   */
  hold(held: boolean): void {
    if (held === this._held) return
    this._held = held
    if (!held) {
      if (!this._popover) this._showNext()
      return
    }
    if (!this._touring) return
    this._store.markUnseen(this._touring.id)
    this._queue.unshift(this._touring)
    this._close()
  }

  private _leavesForRun(x: number, y: number): boolean {
    const play = this._play()
    if (!play || !this._touring || this._touring.target() === play) return false
    const pressed = this._root.pick(x, y, Gtk.PickFlags.DEFAULT)
    return pressed === play || !!pressed?.is_ancestor(play)
  }

  /**
   * Point at one thing because the person asked for it, however often. It
   * takes the place of what is up, and the store does not hear of it.
   */
  point(step: CoachStep): void {
    this.stop()
    const target = step.target()
    if (!target?.get_mapped()) return
    this._show(step, target)
    this._root.announce(step.text, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  /** Queue every step not yet seen and show the first. */
  start(): void {
    this.stop()
    this._queue = this._steps.filter((step) => !this._store.isSeen(step.id))
    this._showNext()
  }

  /** Dismiss the mark on screen, if any, and show the next one. */
  dismiss(): void {
    if (!this._popover) return
    this._close()
    this._showNext()
  }

  /** Drop the mark on screen and everything still queued. */
  stop(): void {
    this._queue = []
    this._close()
  }

  private _close(): void {
    const popover = this._popover
    this._popover = null
    this._currentId = null
    this._touring = null
    this._giveBack?.()
    this._giveBack = null
    if (!popover) return
    popover.connect('closed', () => popover.unparent())
    popover.popdown()
  }

  private _showNext(): void {
    if (this._held) return
    while (this._queue.length > 0) {
      const step = this._queue.shift() as CoachStep
      const target = step.target()
      if (!target?.get_mapped()) continue
      this._store.markSeen(step.id)
      this._show(step, target)
      this._touring = step
      return
    }
  }

  private _show(step: CoachStep, target: Gtk.Widget): void {
    const popover = this._build(step, target)
    this._popover = popover
    this._currentId = step.id
    // Allocation settles after the map handler; popping up on idle
    // lets the arrow find its target on the first frame.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      // Another tip may have taken the place of this one by now.
      if (popover !== this._popover) return GLib.SOURCE_REMOVE
      popover.popup()
      // A popover has no height before it is up.
      this._giveBack = step.makeRoom?.(seenHeight(popover)) ?? null
      return GLib.SOURCE_REMOVE
    })
  }

  private _build(step: CoachStep, target: Gtk.Widget): Gtk.Popover {
    const label = new Gtk.Label({
      label: step.text,
      wrap: true,
      maxWidthChars: 22,
      justify: Gtk.Justification.CENTER,
      marginTop: 6,
      marginBottom: 6,
      marginStart: 6,
      marginEnd: 6,
    })
    label.add_css_class('heading')
    const popover = new Gtk.Popover({
      autohide: false,
      focusable: false,
      hasArrow: true,
      position: step.position(),
      child: label,
    })
    popover.add_css_class('coach-mark')
    // A popover is its own surface: a press on the bubble never reaches the
    // root gesture, so the bubble dismisses itself.
    const tap = new Gtk.GestureClick({ button: 0 })
    tap.connect('pressed', () => this.dismiss())
    popover.add_controller(tap)
    popover.set_parent(target)
    if (step.centre) {
      // Room for a finger: the thing in the middle stays in sight and can be tapped.
      const room = 32
      const rect = new Gdk.Rectangle()
      rect.x = Math.round((target.get_width() - room) / 2)
      rect.y = Math.round((target.get_height() - room) / 2)
      rect.width = room
      rect.height = room
      popover.set_pointing_to(rect)
    }
    return popover
  }
}
