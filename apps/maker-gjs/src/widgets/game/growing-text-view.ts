import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'

/**
 * A text view as high as its words. The plain one learns its height only while
 * it is laid out and asks for more room then, which gets lost outside of a
 * scrolled window: its words would be cut off.
 */
export class GrowingTextView extends Gtk.TextView {
  static {
    GObject.registerClass({ GTypeName: 'PixelRpgGrowingTextView' }, GrowingTextView)
  }

  constructor(params: Partial<Gtk.TextView.ConstructorProps> = {}) {
    super({ wrapMode: Gtk.WrapMode.WORD_CHAR, ...params })
    this.buffer.connect('changed', () => this.queue_resize())
  }

  vfunc_get_request_mode(): Gtk.SizeRequestMode {
    return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH
  }

  vfunc_measure(orientation: Gtk.Orientation, forSize: number): [number, number, number, number] {
    if (orientation === Gtk.Orientation.HORIZONTAL) return super.vfunc_measure(orientation, forSize)
    const { buffer } = this
    const layout = this.create_pango_layout(buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), false))
    layout.set_wrap(Pango.WrapMode.WORD_CHAR)
    if (forSize > 0) layout.set_width(forSize * Pango.SCALE)
    const height = layout.get_pixel_size()[1]
    return [height, height, -1, -1]
  }
}
