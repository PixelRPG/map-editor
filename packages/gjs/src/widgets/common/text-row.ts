import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'

import { signalsOf } from '../../utils/discard.ts'

/** How many rows of its words a closed line shows. */
const ROWS = 2

const OPAQUE = new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha: 1 })

/**
 * An entry row that shows a second row of a text too long for one: on a phone
 * fourteen letters are all one row holds, and many lines begin alike. A
 * `Gtk.Text` knows neither a second row nor dots at its end, so while nobody
 * types, its place is masked out and the words are drawn there. The room for
 * them stays while somebody types, or the row would jump under the finger.
 */
export class TextRow extends Adw.EntryRow {
  private _settleId = 0

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgTextRow' }, this)
  }

  constructor(properties?: Partial<Adw.EntryRow.ConstructorProps>) {
    super(properties)
    signalsOf(this).connect(this, 'changed', () => this._settleSoon())
  }

  /** Whether the words are shown in two rows now. */
  get isInTwoRows(): boolean {
    return this._hasRoom && !this._text?.has_focus
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    // A new width is told to nobody but the layout of the row; it is always drawn after it, though.
    if (this._isLong !== this._hasRoom) this._settleSoon()
    const text = this._text
    const [found, bounds] = text && this.isInTwoRows ? text.compute_bounds(this) : [false, null]
    if (!text || !found || !bounds) {
      super.vfunc_snapshot(snapshot)
      return
    }
    // The text is as high as the title and itself; the cursor tells where its words are.
    const [words] = text.compute_cursor_extents(0)
    const x = bounds.get_x()
    const y = bounds.get_y() + (words?.get_y() ?? 0)
    // Where the mask is not see-through, nothing is drawn.
    snapshot.push_mask(Gsk.MaskMode.INVERTED_ALPHA)
    snapshot.append_color(OPAQUE, new Graphene.Rect().init(x, y, bounds.get_width(), words?.get_height() ?? 0))
    snapshot.pop()
    super.vfunc_snapshot(snapshot)
    snapshot.pop()
    snapshot.save()
    snapshot.translate(new Graphene.Point({ x, y }))
    snapshot.append_layout(this._wordsIn(text), text.get_color())
    snapshot.restore()
  }

  private get _text(): Gtk.Text | null {
    const text = this.get_delegate()
    return text instanceof Gtk.Text ? text : null
  }

  /** Whether the text goes on behind the edge of the one row it has. */
  private get _isLong(): boolean {
    const text = this._text
    if (!text || text.get_width() <= 0) return false
    return this._layoutOf(text).get_pixel_size()[0] > text.get_width()
  }

  private get _hasRoom(): boolean {
    return (this._text?.get_parent()?.margin_bottom ?? 0) > 0
  }

  private _layoutOf(text: Gtk.Text): Pango.Layout {
    // A line break would begin a paragraph with rows of its own.
    return text.create_pango_layout(this.get_text().replaceAll('\n', ' '))
  }

  private _wordsIn(text: Gtk.Text): Pango.Layout {
    const layout = this._layoutOf(text)
    layout.set_width(text.get_width() * Pango.SCALE)
    layout.set_wrap(Pango.WrapMode.WORD_CHAR)
    layout.set_height(-ROWS)
    layout.set_ellipsize(Pango.EllipsizeMode.END)
    return layout
  }

  /** Not at once: a size must not change while sizes are given out. */
  private _settleSoon(): void {
    if (this._settleId) return
    this._settleId = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
      this._settleId = 0
      const text = this._text
      const area = text?.get_parent()
      if (!text || !area || text.get_width() <= 0) return GLib.SOURCE_REMOVE
      const row = this._layoutOf(text).get_pixel_size()[1]
      const room = this._isLong ? row * (ROWS - 1) : 0
      area.set_margin_bottom(room)
      // The room is below the area, and the pencil in it stands in the middle of the whole line.
      pencilIn(area)?.set_margin_top(room)
      return GLib.SOURCE_REMOVE
    })
  }
}

function pencilIn(area: Gtk.Widget): Gtk.Widget | null {
  for (let child = area.get_first_child(); child; child = child.get_next_sibling()) {
    if (child.has_css_class('edit-icon')) return child
  }
  return null
}

GObject.type_ensure(TextRow.$gtype)
