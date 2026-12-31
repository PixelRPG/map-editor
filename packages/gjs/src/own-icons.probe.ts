/** The widget half of `own-icons.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import { readdirSync } from 'node:fs'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

export { hasDisplay } from './utils/has-display.ts'

/** The icons in the folder, and which of them a widget would not find after the storybook has started. */
export async function iconsOfStorybook() {
  const { OWN_ICONS } = await import('./own-icons.story.ts')
  const theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default() as Gdk.Display)
  const names = readdirSync(OWN_ICONS).map((file) => file.replace(/\.svg$/, ''))
  return { names, unknown: names.filter((name) => !theme.has_icon(name)) }
}
