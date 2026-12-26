import { gettext as _ } from 'gettext'

/** A `give-item` or pickup with no item: told to the author in a test run, never to a player of the game. Short, like the others. */
export function itemMissingToastText(): string {
  return _('No item yet. Choose one.')
}

/** The same for a door, or a step of a list, that nobody has told where it goes. */
export function targetMissingToastText(): string {
  return _('It leads nowhere yet. Choose a map.')
}

/** The same for somebody who is made to talk and has nothing to say. */
export function wordsMissingToastText(): string {
  // Translators: said in a test run after the hero talked to a person or read a sign without any text.
  return _('No words yet. Write some.')
}

/** A bridge of a game older than them stops the hero, or stairs, a ladder, an open door. */
export function oldBridgeToastText(isBridge: boolean): string {
  return isBridge ? _('This bridge is still a wall.') : _('Your hero cannot walk on this yet.')
}
