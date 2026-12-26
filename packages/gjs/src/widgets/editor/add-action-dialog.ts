import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { ACTION_TYPES, type ActionData, BLOCK_MAX_DEPTH } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import type { ListPlace } from './action-list-path.model.ts'
import { presentChoiceDialog } from './choice-dialog.ts'
import {
  ACTION_ICONS,
  actionMenuSections,
  MissingActionReason,
  missingActionReasons,
  missingReason,
} from './event-action-model.ts'
import { actionLabel, actionSearchWords, sectionLabel } from './event-action-summary.ts'

/**
 * The "Add action" chooser of a list at `place`: one heading per section
 * ({@link actionMenuSections}), then one dimmed row per reason a type is
 * missing, so a short list is explained rather than silent. A dialog, not
 * a menu: two dozen rows of 48 px scroll and can be searched where a 360×720
 * window cuts a menu off, and each choice is one tap.
 */
export function presentAddActionDialog(
  parent: Gtk.Widget,
  place: ListPlace,
  onChoose: (type: ActionData['type']) => void,
): Adw.Dialog {
  return presentChoiceDialog(parent, {
    title: _('Add action'),
    groups: actionMenuSections(place).map(({ section, types }) => ({
      title: sectionLabel(section),
      choices: types.map((type) => ({
        label: actionLabel(type),
        icon: ACTION_ICONS[type],
        searchWords: actionSearchWords(type),
        choose: () => onChoose(type),
      })),
    })),
    notes: missingActionReasons(place).map((reason) => ({
      text: missingNote(reason),
      searchWords: ACTION_TYPES.filter((type) => missingReason(type, place) === reason)
        .map((type) => `${actionLabel(type)}\n${actionSearchWords(type)}`)
        .join('\n'),
    })),
  })
}

function missingNote(reason: MissingActionReason): string {
  switch (reason) {
    case MissingActionReason.TooDeep:
      // Translators: a dimmed row of the "Add action" dialog; %d is the most levels lists may nest.
      return _('No more lists in here, this is as deep as they go (%d)').replace('%d', String(BLOCK_MAX_DEPTH))
    case MissingActionReason.NoQuestions:
      // Translators: a dimmed row of the "Add action" dialog inside an answer or an item's use.
      return _('A question cannot go in here. Put it in the first list of a person or a thing.')
  }
}
