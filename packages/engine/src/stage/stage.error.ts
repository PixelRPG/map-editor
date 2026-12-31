/** What a {@link Stage} was asked for is not to be had: a map the game has not, or more players than it is for. */
export class StageError extends Error {
  override readonly name: string = 'StageError'
}
