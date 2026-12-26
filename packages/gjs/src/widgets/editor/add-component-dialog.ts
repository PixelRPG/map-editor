import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { presentChoiceDialog } from './choice-dialog.ts'
import { ACTION_ICONS } from './event-action-model.ts'
import { actionLabel, actionSearchWords } from './event-action-summary.ts'
import type { AddableComponentGroup, StepAbility } from './entity-components-editor.model.ts'

/**
 * The "Add an ability" chooser — what the components editor's one button
 * opens, replacing a `Gtk.MenuButton` whose popover listed every addable
 * component type as a flat, unexplained alphabet.
 *
 * A dialog buys the two things that list could not have: a heading per
 * game system (so the choices read as "what this thing can do", in the
 * same words Game › Rules uses) and room for each row's icon.
 *
 * `steps` are actions somebody takes for abilities: a dog "comes along", and
 * nobody looks for that under "Actions". They stand first.
 */

/** Present the chooser; `onChoose` gets the component type that was picked. */
export function presentAddComponentDialog(
  parent: Gtk.Widget,
  groups: readonly AddableComponentGroup[],
  onChoose: (type: string) => void,
  steps: readonly StepAbility[],
  onStep: (type: StepAbility) => void,
): void {
  const abilities = groups.map((group) => ({
    title: _(group.systemLabel),
    choices: group.specs.map((spec) => ({
      label: _(spec.editor.label),
      icon: spec.editor.icon,
      choose: () => onChoose(spec.type),
    })),
  }))
  const doing = {
    title: _('What it does'),
    choices: steps.map((type) => ({
      label: actionLabel(type),
      icon: ACTION_ICONS[type],
      searchWords: actionSearchWords(type),
      choose: () => onStep(type),
    })),
  }
  presentChoiceDialog(parent, {
    title: _('Add an ability'),
    groups: steps.length > 0 ? [doing, ...abilities] : abilities,
  })
}
