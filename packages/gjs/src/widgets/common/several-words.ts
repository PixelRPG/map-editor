import { gettext as _ } from 'gettext'

/*
 * The words a maker has only for a game that several play. `players` is how
 * many can, as the project says. In a game for one there is no "Play as two",
 * and building one with a friend is just "Together".
 */

export const severalCanPlay = (players: number): boolean => players > 1

/** The test run that begins with the question who plays along. */
export function playAsSeveral(players: number): string {
  // Translators: a button that tries the game out with two players at this computer.
  if (players === 2) return _('Play as two')
  // Translators: a button that tries the game out with three or four players at this computer.
  return _('Play as a group')
}

/** Building with a friend. Where several can play, "Together" alone could mean that too. */
export function makeTogether(players: number): string {
  // Translators: building a game with a friend, in a game that several can also play together.
  return severalCanPlay(players) ? _('Make together') : _('Together')
}
