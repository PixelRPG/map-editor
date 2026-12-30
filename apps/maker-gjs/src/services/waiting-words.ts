import { gettext as _ } from 'gettext'

/** What the maker says of those who were in the last run on a device of their own and wait for the next one. */

const named = (words: string, name: string | null): string => words.replace('%s', () => name ?? _('Somebody'))

export const waitsWords = (name: string | null): string =>
  // Translators: %s is a friend with a device of their own, who wants to go on playing.
  named(_('%s is waiting for the next game'), name)

/** Said once, when the person here goes back to building. */
export function theyWaitWords(names: readonly (string | null)[]): string {
  if (names.length > 1) return _('Your friends are waiting. Press Play and it goes on for everybody.')
  // Translators: %s is a friend with a device of their own. "Play" is the button that starts the game.
  return named(_('%s is waiting. Press Play and it goes on for everybody.'), names[0] ?? null)
}

export const cannotComeWords = (name: string | null): string =>
  // Translators: %s is a friend with a device of their own, on which the changed game does not open.
  named(_('%s cannot come along: the game does not start there.'), name)
