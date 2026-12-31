/**
 * No page: the storybook imports every `*.story.ts` before it starts, and with this one it knows the icons of this
 * package. In the maker they come with its resource.
 */

import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

/** Like the games in the other stories: from the folder of the package, where `gjsify storybook` runs. */
export const OWN_ICONS = GLib.build_filenamev([GLib.get_current_dir(), 'data', 'icons'])

Gtk.init_check()
const display = Gdk.Display.get_default()
if (display) Gtk.IconTheme.get_for_display(display).add_search_path(OWN_ICONS)
