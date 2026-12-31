import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS } from '@pixelrpg/engine'
import { enterPressesBlue, signalsOf, spinRow } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { sharedValue } from '../services/many-at-once.ts'

const FIELD = BUILT_IN_COMPONENT_SPECS.movement.fields.find(({ key }) => key === 'tilesPerSec')
export const DEFAULT_SPEED = Number(FIELD?.default ?? 4)
const RANGE = { min: Number(FIELD?.min ?? 0.5), max: Number(FIELD?.max ?? 16), step: Number(FIELD?.step ?? 0.5) }

/** `null`: they are not all as fast. */
export function speedWords(speed: number | null): string {
  return speed === null ? _('different') : speed.toLocaleString()
}

/** Ask how fast all of them are; `speeds` is how fast each is now. */
export function presentSpeedOfMany(
  parent: Gtk.Widget,
  speeds: readonly number[],
  onChosen: (speed: number) => void,
): void {
  const shared = sharedValue(speeds)
  let speed = shared ?? DEFAULT_SPEED
  const dialog = enterPressesBlue(new Adw.Dialog({ title: _('Speed'), contentWidth: 360 }))
  const row = spinRow(_('Tiles per second'), speed, RANGE, (value) => (speed = value), 1)
  const use = new Gtk.Button({
    label: _('Use for all'),
    halign: Gtk.Align.CENTER,
    marginTop: 18,
    cssClasses: ['pill', 'suggested-action'],
  })
  signalsOf(dialog).connect(use, 'clicked', () => {
    dialog.close()
    onChosen(speed)
  })
  const numbers = [...new Set(speeds)].toSorted((a, b) => a - b).map((one) => one.toLocaleString())
  const value = new Adw.PreferencesGroup(
    // Translators: %s is a list of numbers, how fast each of several people is.
    shared === null ? { description: _('Now they are different: %s').replace('%s', () => numbers.join(' · ')) } : {},
  )
  value.add(row)
  value.add(use)
  const page = new Adw.PreferencesPage()
  page.add(value)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  dialog.set_child(view)
  dialog.present(parent)
}
