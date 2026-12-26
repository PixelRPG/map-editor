import { gettext as _ } from 'gettext'

/** A `give-item` or pickup with no item: told to the author in a test run, never to a player of the game. Short, like the others. */
export function itemMissingToastText(): string {
  return _('No item yet. Choose one.')
}

/** The same for a door, or a step of a list, that nobody has told where it goes. */
export function targetMissingToastText(): string {
  return _('It leads nowhere yet. Choose a map.')
}
