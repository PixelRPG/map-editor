import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { type Colour, colourOfRgba } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

/** Any colour there is, beginning with `now`; `null` where somebody closed it without choosing. */
export function chooseColour(widget: Gtk.Widget, now: Colour): Promise<Colour | null> {
  const root = widget.get_root()
  if (!(root instanceof Gtk.Window)) return Promise.resolve(null)
  const start = new Gdk.RGBA()
  start.parse(now)
  const chooser = new Gtk.ColorDialog({ title: _('Colour of your own'), withAlpha: false, modal: true })
  return new Promise((resolve) => {
    chooser.choose_rgba(root, start, null, (_source, result) => {
      try {
        const chosen = chooser.choose_rgba_finish(result)
        resolve(chosen && colourOf(chosen))
      } catch {
        // Closed without choosing.
        resolve(null)
      }
    })
  })
}

function colourOf({ red, green, blue }: Gdk.RGBA): Colour {
  return colourOfRgba([Math.round(red * 255), Math.round(green * 255), Math.round(blue * 255), 255])
}
