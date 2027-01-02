import Adw from '@girs/adw-1'
import type Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import type { InnerRect } from '../../utils/scroll-into-view.ts'
import { SignalScope } from '../../utils/signal-scope.ts'

/**
 * How much of a widget anybody can see: nothing while its page is away, it is scrolled out of sight, a dialog lies over
 * it or the window is covered. `onChange` is called when that may have changed.
 */
export class Sight {
  /** What cuts something off: each place that scrolls, and the window or the popover. */
  private around: Gtk.Widget[] = []
  private readonly signals = new SignalScope()

  constructor(
    private readonly widget: Gtk.Widget,
    private readonly onChange: () => void,
  ) {}

  /** Call it when the widget is mapped: only then it is known what is around it. */
  open(): void {
    this.close()
    // A popover lies over the page, and nothing below cuts it off.
    const surface = this.widget.get_native() as Gtk.Widget | null
    for (let one = this.widget.get_parent(); one && one !== surface; one = one.get_parent()) {
      if (one instanceof Gtk.ScrolledWindow) this.follow(one)
    }
    const root = this.widget.get_root()
    if (!surface || !(root instanceof Gtk.Window)) return
    this.around.push(surface)
    this.signals.connect(root, 'notify::suspended', this.onChange)
    if (hasDialogs(root)) this.signals.connect(root, 'notify::visible-dialog', this.onChange)
    this.signals.connect(root.get_settings(), 'notify::gtk-enable-animations', this.onChange)
  }

  close(): void {
    this.signals.disconnectAll()
    this.around = []
  }

  /** What is seen of the widget, in its own coordinates; `null` for nothing. */
  rect(): InnerRect | null {
    const { widget } = this
    if (!widget.get_mapped() || this.isCovered()) return null
    return this.around.reduce<InnerRect | null>(
      (seen, one) => {
        const [isKnown, bounds] = one.compute_bounds(widget)
        return seen && isKnown ? common(seen, bounds) : null
      },
      { x: 0, y: 0, width: widget.get_width(), height: widget.get_height() },
    )
  }

  private isCovered(): boolean {
    const root = this.widget.get_root()
    if (!(root instanceof Gtk.Window)) return true
    const dialog = hasDialogs(root) ? root.get_visible_dialog() : null
    return root.suspended || (dialog !== null && !this.widget.is_ancestor(dialog))
  }

  private follow(scroller: Gtk.ScrolledWindow): void {
    this.around.push(scroller)
    for (const along of [scroller.get_hadjustment(), scroller.get_vadjustment()]) {
      this.signals.connect(along, 'value-changed', this.onChange)
      this.signals.connect(along, 'changed', this.onChange)
    }
  }
}

const hasDialogs = (root: Gtk.Window): root is Adw.ApplicationWindow | Adw.Window =>
  root instanceof Adw.ApplicationWindow || root instanceof Adw.Window

function common(one: InnerRect, other: Graphene.Rect): InnerRect | null {
  const [x, y] = [Math.max(one.x, other.get_x()), Math.max(one.y, other.get_y())]
  const width = Math.min(one.x + one.width, other.get_x() + other.get_width()) - x
  const height = Math.min(one.y + one.height, other.get_y() + other.get_height()) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}
