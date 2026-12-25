import { gettext as _ } from 'gettext'

/** A `give-item` or pickup with no item: told to the author in a test run, never to a player of the game. Short, like the others. */
export function itemMissingToastText(): string {
  return _('No item yet. Choose one.')
}
