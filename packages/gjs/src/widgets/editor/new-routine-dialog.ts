import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { promptName } from './name-dialog.ts'

/** Ask for a new routine's name over `parent`; its actions are written on its own page. Resolves `null` on cancel. */
export function promptNewRoutine(parent: Gtk.Widget): Promise<string | null> {
  return promptName(parent, {
    heading: _('New scene'),
    body: _('You build a scene once and play it in many places, like a night at the inn.'),
    placeholder: _('Name, like “Say hello”'),
  })
}
