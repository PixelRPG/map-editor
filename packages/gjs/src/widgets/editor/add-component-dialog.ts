import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { presentChoiceDialog } from './choice-dialog.ts'
import type { AddableComponentGroup } from './entity-components-editor.model.ts'

/**
 * The "Add an ability" chooser — what the components editor's one button
 * opens, replacing a `Gtk.MenuButton` whose popover listed every addable
 * component type as a flat, unexplained alphabet.
 *
 * A dialog buys the two things that list could not have: a heading per
 * game system (so the choices read as "what this thing can do", in the
 * same words Game › Rules uses) and room for each row's icon.
 */

/** Present the chooser; `onChoose` gets the component type that was picked. */
export function presentAddComponentDialog(
  parent: Gtk.Widget,
  groups: readonly AddableComponentGroup[],
  onChoose: (type: string) => void,
): void {
  presentChoiceDialog(parent, {
    title: _('Add an ability'),
    groups: groups.map((group) => ({
      title: _(group.systemLabel),
      choices: group.specs.map((spec) => ({
        label: _(spec.editor.label),
        icon: spec.editor.icon,
        choose: () => onChoose(spec.type),
      })),
    })),
  })
}
