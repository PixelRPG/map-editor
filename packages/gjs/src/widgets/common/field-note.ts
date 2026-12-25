import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { gettext as _ } from 'gettext'

/** Where a text gets long, its start says which one it is; the button takes the whole. */
const SHOWN_LINES = 4

/**
 * The few words beside a text field that somebody else wrote in too, with the
 * other text and a button that puts it in. It takes neither the cursor nor a
 * key, and nothing below it moves.
 */
export class FieldNote {
  private popover: Gtk.Popover | null = null

  constructor(private readonly field: Gtk.Widget) {}

  /** The field holds words of its own, and the project has `theirs` now. */
  sayTheirs(theirs: string, take: () => void): void {
    // Translators: somebody else changed the text while you write in it; %s is what it says now.
    const text = theirs ? quoted(_('Changed meanwhile: “%s”'), theirs) : _('Emptied meanwhile.')
    this.say(text, _('Take this'), take)
  }

  /** The field shows somebody else's words now, and `mine` were stored from it before. */
  sayMine(mine: string, take: () => void): void {
    // Translators: somebody else changed the text you just wrote; %s is what you wrote.
    this.say(quoted(_('Changed meanwhile. You wrote: “%s”'), mine), _('Take mine'), take)
  }

  get isShown(): boolean {
    return this.popover !== null
  }

  hide(): void {
    const { popover } = this
    this.popover = null
    if (!popover) return
    popover.set_visible(false)
    popover.unparent()
  }

  private say(text: string, button: string, take: () => void): void {
    this.hide()
    // A press must leave the cursor where it is: leaving the field stores what is in it.
    const press = new Gtk.Button({ label: button, halign: Gtk.Align.END, canFocus: false, focusOnClick: false })
    press.connect('clicked', () => {
      // After the press: it takes the button away with the note.
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        take()
        return GLib.SOURCE_REMOVE
      })
    })
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
    box.append(
      new Gtk.Label({
        label: text,
        wrap: true,
        lines: SHOWN_LINES,
        ellipsize: Pango.EllipsizeMode.END,
        maxWidthChars: 30,
        xalign: 0,
      }),
    )
    box.append(press)
    const popover = new Gtk.Popover({
      autohide: false,
      focusable: false,
      position: Gtk.PositionType.BOTTOM,
      child: box,
    })
    popover.set_parent(this.field)
    this.popover = popover
    popover.popup()
    popover.announce(text, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }
}

function quoted(sentence: string, words: string): string {
  return sentence.replace('%s', () => words)
}
