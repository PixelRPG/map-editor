import { gettext as _ } from 'gettext'

/** A `give-item` or pickup with no item: told to the author in a test run, never to a player of the game. Short, like the others. */
export function itemMissingToastText(): string {
  return _('No item yet. Choose one.')
}

/** Stop in a run with friends in from other devices: it ended nothing, and the tools are here. */
export function friendsPlayOnToastText(): string {
  return _('Your friends keep playing. You can paint and place things.')
}

/** Somebody builds while friends play on, and tried to change what waits until they stop (`mayChangeInRun`). */
export function editWaitsToastText(): string {
  return _('Your friends are still playing. Stop the game to change this.')
}

/** Made while friends play on, and they get it with the next run: what is larger than a run sends, or a map somebody came to the door of. */
export function nextRunToastText(what: 'picture' | 'sound' | 'map'): string {
  if (what === 'map') return _('The map behind this door is new. The door opens in the next game.')
  return what === 'picture'
    ? _('This picture is too large to send now. Your friends will see it in the next game.')
    : _('This sound is too large to send now. Your friends will hear it in the next game.')
}

/** Told like {@link itemMissingToastText}: a door, or a step of a list, that nobody has told where it goes. */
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
