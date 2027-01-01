import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'

import { signalsOf } from '../../utils/discard.ts'

/** How many rows of its words a closed line shows at most. */
const USUAL_ROWS = 2
/** What is free above the title and below the words then; a row of one has it from its least height. */
const EDGE_PX = 8

const OPAQUE = new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha: 1 })

/**
 * An entry row that shows further rows of a text too long for one, two in all or as many as `mostRows` says: on a phone
 * fourteen letters are all one row holds, and many lines begin alike. A
 * `Gtk.Text` knows neither a second row nor dots at its end, so while nobody
 * types, its place is masked out and the words are drawn there. The room for
 * them stays while somebody types, or the row would jump under the finger.
 */
export class TextRow extends Adw.EntryRow {
  private _settleId = 0
  private _mostRows = USUAL_ROWS

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgTextRow' }, this)
  }

  constructor(properties?: Partial<Adw.EntryRow.ConstructorProps>) {
    super(properties)
    signalsOf(this).connect(this, 'changed', () => this._settleSoon())
  }

  /** What does not fit into this many rows ends in "…". */
  set mostRows(rows: number) {
    this._mostRows = rows
    this._settleSoon()
  }

  /** Whether the words are shown in more than one row now. */
  get isInRows(): boolean {
    return this._room > 0 && !this._text?.has_focus
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    // A new width is told to nobody but the layout of the row; it is always drawn after it, though.
    const text = this._text
    if (text && this._roomFor(text) !== this._room) this._settleSoon()
    const [found, bounds] = text && this.isInRows ? text.compute_bounds(this) : [false, null]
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

  /** What the rows after the first one have below the text. */
  private get _room(): number {
    return this._text?.margin_bottom ?? 0
  }

  /** What they need: nothing while the text does not go on behind the edge of the one row it has. */
  private _roomFor(text: Gtk.Text): number {
    if (text.get_width() <= 0) return 0
    const [width, height] = this._layoutOf(text).get_pixel_size()
    return width > text.get_width() ? height * (this._wordsIn(text).get_line_count() - 1) : 0
  }

  private _layoutOf(text: Gtk.Text): Pango.Layout {
    // A line break would begin a paragraph with rows of its own.
    return text.create_pango_layout(this.get_text().replaceAll('\n', ' '))
  }

  private _wordsIn(text: Gtk.Text): Pango.Layout {
    const layout = this._layoutOf(text)
    layout.set_width(text.get_width() * Pango.SCALE)
    layout.set_wrap(Pango.WrapMode.WORD_CHAR)
    layout.set_height(-this._mostRows)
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
      const room = this._roomFor(text)
      // On the text and not around the area, or the pencil in it would stand beside the first row.
      text.set_margin_bottom(room)
      const edge = room > 0 ? EDGE_PX : 0
      area.set_margin_top(edge)
      area.set_margin_bottom(edge)
      return GLib.SOURCE_REMOVE
    })
  }
}

GObject.type_ensure(TextRow.$gtype)
