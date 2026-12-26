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
  const {
    _code_hint: hint,
    _people_group: people,
    _back_group: back,
    _back_row: backRow,
    _back_button: backButton,
  } = dialog as unknown as {
    _back_group: Adw.PreferencesGroup
    _back_row: Adw.ActionRow
    _back_button: Gtk.Button
    _code_hint: Gtk.Label
    _people_group: Gtk.Widget
  }
  const follows = () => buttons(people)
  return {
    show(names: readonly string[], placesLeft: number, places: Record<string, string> = {}) {
      const all = names.map((name) => person(name, places[name]))
      const view = {
        mode: 'sharing',
        code: 'abc',
        shareUrl: null,
        projectName: 'P',
        people: all,
        placesLeft,
        wayBack: null,
      }
      dialog.sync(view as TogetherPresentation, false)
    },
    /** The page of somebody who is out of `who`'s game, or was never in one. */
    alone(wayBack: TogetherPresentation['wayBack']) {
      const view = {
        mode: 'solo',
        code: null,
        shareUrl: null,
        projectName: 'P',
        people: [person('Mia')],
        placesLeft: 3,
      }
      dialog.sync({ ...view, wayBack } as TogetherPresentation, false)
    },
    /** What it says about the way back; `null` when it is not there. */
    wayBack: () => (back.get_visible() ? backRow.get_title() : null),
    /** Whether the row asks for the way back. */
    goBack() {
      let asked = false
      dialog.connect('back-requested', () => {
        asked = true
      })
      backButton.emit('clicked')
      return asked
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
