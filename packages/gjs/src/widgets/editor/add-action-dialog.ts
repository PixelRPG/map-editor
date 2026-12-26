import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { ACTION_TYPES, type ActionData, BLOCK_MAX_DEPTH } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { GAME_PAGE_TITLES } from '../../utils/game-pages.ts'
import type { ListPlace } from './action-list-path.model.ts'
import { presentChoiceDialog } from './choice-dialog.ts'
import { ACTION_ICONS, actionMenuSections, isTooDeep } from './event-action-model.ts'
import { actionLabel, actionSearchWords, sectionLabel } from './event-action-summary.ts'
import type { Elsewhere } from './searchable-choices.ts'

/**
 * The "Add action" chooser of a list at `place`: one heading per section
 * ({@link actionMenuSections}). Where lists nest no deeper a dimmed row says
 * so, and what to do instead, rather than leaving the blocks out in silence. A dialog, not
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
    elsewhere: pagesOfTheGame(),
    notes: isTooDeep('ask', place)
      ? [
          {
            text: deepestNote(),
            searchWords: ACTION_TYPES.filter((type) => isTooDeep(type, place))
              .map((type) => `${actionLabel(type)}\n${actionSearchWords(type)}`)
              .join('\n'),
          },
        ]
      : [],
  })
}

/** Somebody looks for "Tasks" among the actions, and that is a page. */
function pagesOfTheGame(): Elsewhere[] {
  const { start: _start, about: _about, ...pages } = GAME_PAGE_TITLES
  return Object.values(pages).map((title) => {
    const name = title()
    // Translators: both %s are the name of a page of the game, such as "Tasks". Somebody looked for it among the actions.
    return { name, way: _('This is not an action. You find “%s” under Game › %s.').replaceAll('%s', () => name) }
  })
}

/** Said in a list nothing with a list of its own fits into. */
export function deepestNote(): string {
  // Translators: in a list of actions inside so many others that no question, "Only if" or "Repeat" fits in; %d is that number.
  return _('Lists go no deeper than this (%d). For more, add “Play a scene”.').replace('%d', String(BLOCK_MAX_DEPTH))
}
