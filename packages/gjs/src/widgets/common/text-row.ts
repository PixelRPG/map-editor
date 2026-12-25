import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'

/** How much of a long text fades, in pixels: about two letters. */
const FADE = 24

const stop = (offset: number, alpha: number) =>
  new Gsk.ColorStop({ offset, color: new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha }) })

/**
 * An entry row whose text fades out where the row ends, instead of being cut in
 * the middle of a letter. A `Gtk.Text` knows no dots at its end, and draws above
 * all else in the row, so a mask over the row's content is what is left. Not
 * while somebody types: the text moves with the cursor then.
 */
export class TextRow extends Adw.EntryRow {
  static {
    GObject.registerClass({ GTypeName: 'PixelRpgTextRow' }, this)
  }

  /** Whether the end of the text fades now. */
  get fades(): boolean {
    return this._fadedArea() !== null
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const faded = this._fadedArea()
    if (!faded) {
      super.vfunc_snapshot(snapshot)
      return
    }
    // What the mask is see-through at is what goes.
    snapshot.push_mask(Gsk.MaskMode.INVERTED_ALPHA)
    const { x, y } = faded.get_top_left()
    snapshot.append_linear_gradient(
      faded,
      new Graphene.Point({ x, y }),
      new Graphene.Point({ x: x + faded.get_width(), y }),
      [stop(0, 0), stop(1, 1)],
    )
    snapshot.pop()
    super.vfunc_snapshot(snapshot)
    snapshot.pop()
  }

  /** The end of a text that goes on behind the edge; `null` = all of it is seen, or somebody is typing. */
  private _fadedArea(): Graphene.Rect | null {
    const text = this.get_delegate()
    if (!(text instanceof Gtk.Text) || text.has_focus || text.get_direction() === Gtk.TextDirection.RTL) return null
    const [end] = text.compute_cursor_extents(text.get_text_length())
    if (!end || end.get_x() <= text.get_width()) return null
    const [found, bounds] = text.compute_bounds(this)
    if (!found) return null
    const { x, y } = bounds.get_top_right()
    return new Graphene.Rect().init(x - FADE, y, FADE, bounds.get_height())
  }
}

GObject.type_ensure(TextRow.$gtype)
