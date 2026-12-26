/** The widget half of `together-dialog.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import type { TogetherPerson, TogetherPresentation } from '../services/together-model.ts'
import { TogetherDialog } from './together-dialog.ts'

export { hasDisplay } from './display.probe.ts'

const person = (name: string, location: string | null = 'Forest'): TogetherPerson => ({
  ...{ peerId: name, name, location, color: '#3584e4' },
  ...{ isAI: false, isSelf: name === 'Mia', following: false },
})

function buttons(root: Gtk.Widget): Gtk.ToggleButton[] {
  const found = root instanceof Gtk.ToggleButton ? [root] : []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) found.push(...buttons(child))
  return found
}

/** The Together page of a host. */
export function together() {
  const window = new Adw.Window({ default_width: 360, default_height: 640 })
  const dialog = new TogetherDialog()
  window.present()
  dialog.present(window)
  const { _code_hint: hint, _people_group: people } = dialog as unknown as {
    _code_hint: Gtk.Label
    _people_group: Gtk.Widget
  }
  const follows = () => buttons(people)
  return {
    show(names: readonly string[], placesLeft: number, places: Record<string, string> = {}) {
      const all = names.map((name) => person(name, places[name]))
      const view = { mode: 'sharing', code: 'abc', shareUrl: null, projectName: 'P', people: all, placesLeft }
      dialog.sync(view as TogetherPresentation, false)
    },
    hint: () => hint.get_label(),
    /** Whom the buttons follow. */
    follows: () => follows().map((button) => button.get_tooltip_text()),
    focus: (at: number) => follows()[at].grab_focus(),
    focused: () => follows().findIndex((button) => button.is_focus()),
    close() {
      dialog.force_close()
      window.destroy()
    },
  }
}
