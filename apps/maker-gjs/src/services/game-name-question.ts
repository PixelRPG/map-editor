import type { CoachStore } from '@pixelrpg/gjs'

export interface GameNameQuestionContext extends Pick<CoachStore, 'isSeen' | 'markSeen'> {
  /** The open project; `null` without one. */
  game(): { readonly id: string; readonly name: string } | null
  /** What a new game is called before anybody says something, in the language of the app. */
  newName(): string
  /** Ask, without being in the way. */
  offer(): void
}

/**
 * Asks once what a game is to be called that still has the name it began with:
 * when its story was played to the end, or a friend is let in. Not at the
 * start, where nobody knows yet what it will be. Whoever does not answer finds
 * the name on the page of the game.
 */
export class GameNameQuestion {
  private isEndReached = false

  constructor(private readonly ctx: GameNameQuestionContext) {}

  /** The story of a test run is told; its last page is still up. */
  endReached(): void {
    this.isEndReached = true
  }

  runEnded(): void {
    if (this.isEndReached) this.ask()
    this.isEndReached = false
  }

  /** The game is shared: its name is what a friend sees in the list. */
  shared(): void {
    this.ask()
  }

  private ask(): void {
    const game = this.ctx.game()
    if (!game || !isCalledAsNew(game.name, this.ctx.newName())) return
    const mark = `name-of-game:${game.id}`
    if (this.ctx.isSeen(mark)) return
    this.ctx.markSeen(mark)
    this.ctx.offer()
  }
}

/** "New game", or the "New game 2" of the second one. */
function isCalledAsNew(name: string, newName: string): boolean {
  if (!name.startsWith(newName)) return false
  return /^( \d+)?$/.test(name.slice(newName.length))
}
