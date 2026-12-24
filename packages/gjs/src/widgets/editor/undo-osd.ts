import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'

/** How long the words stay up after the last undo or redo. */
export const UNDO_OSD_LINGER_MS = 1200
/** The same for a whole sentence, which takes a child longer to read. */
export const UNDO_OSD_SENTENCE_MS = 3500

/** "Undid: Paint", or that nothing was undone, shown briefly at the bottom centre. Same pattern as `ZoomOsd`. */
export class UndoOsd extends Gtk.Revealer {
  private _label: Gtk.Label
  private _timeout = 0

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgUndoOsd' }, UndoOsd)
  }

  constructor() {
    super({
      transition_type: Gtk.RevealerTransitionType.CROSSFADE,
      transition_duration: 150,
      reveal_child: false,
      halign: Gtk.Align.CENTER,
      valign: Gtk.Align.END,
      can_target: false,
    })
    this._label = new Gtk.Label({
      ellipsize: Pango.EllipsizeMode.END,
      hexpand: true,
      wrap: true,
      natural_wrap_mode: Gtk.NaturalWrapMode.WORD,
      lines: 2,
      max_width_chars: 30,
      justify: Gtk.Justification.CENTER,
    })
    const box = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL })
    box.add_css_class('toolbar')
    box.add_css_class('osd')
    box.add_css_class('undo-osd')
    box.append(this._label)
    this.set_child(box)
  }

  /** Show and announce `words`, and re-arm the fade-out. */
  say(words: string, lingerMs = UNDO_OSD_LINGER_MS): void {
    this._label.set_label(words)
    this.set_reveal_child(true)
    this.announce(words, Gtk.AccessibleAnnouncementPriority.MEDIUM)
    this._disarm()
    this._timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, lingerMs, () => {
      this._timeout = 0
      this.set_reveal_child(false)
      return GLib.SOURCE_REMOVE
    })
  }

  private _disarm(): void {
    if (!this._timeout) return
    GLib.source_remove(this._timeout)
    this._timeout = 0
  }

  vfunc_unmap(): void {
    this._disarm()
    this.set_reveal_child(false)
    super.vfunc_unmap()
  }
}

GObject.type_ensure(UndoOsd.$gtype)
