import type { SaveFile } from '@pixelrpg/engine'
import type { BrokenRun } from '@pixelrpg/home-line'

import type { LoadOutcome } from './project-lifecycle.ts'
import type { RunKeeper } from './run-keeper.ts'

/** What going on with a run needs of the window. */
export interface PlayOnContext {
  /** The start page is there, and nothing else is about to happen. */
  isAtStart(): boolean
  ask(run: BrokenRun): Promise<boolean>
  load(gamePath: string): Promise<LoadOutcome>
  /** A map a run can begin on. `false`: there is none, and it was said why. */
  reachMap(): Promise<boolean>
  /** Begin a run from this save. */
  begin(save: SaveFile): Promise<boolean>
  /** Open the door again for whoever was in. */
  goOn(run: BrokenRun): void
  sayItFailed(): void
}

/**
 * A run with others broke off because the app went away: the question whether
 * it goes on, and the way there. Asked once for each start of the app, and only
 * a Yes opens anything, so a game that takes the app down each time does no harm.
 */
export class PlayOn {
  private isAsked = false

  constructor(
    private readonly ctx: PlayOnContext,
    private readonly keeper: Pick<RunKeeper, 'find' | 'take' | 'giveBack'>,
  ) {}

  /** To be called whenever the start page is there. */
  async offer(): Promise<void> {
    if (this.isAsked || !this.ctx.isAtStart()) return
    this.isAsked = true
    const run = await this.keeper.find()
    if (!run) return
    if (!this.ctx.isAtStart()) {
      // They were quicker. The page may be there again later.
      this.isAsked = false
      return
    }
    if (await this.ctx.ask(run)) await this.goOn(run)
  }

  private async goOn(run: BrokenRun): Promise<void> {
    const { ctx, keeper } = this
    if (!(await keeper.take(run))) {
      ctx.sayItFailed()
      return
    }
    // Whoever cannot open the game or has no map to play on says so themselves.
    const isThere = (await ctx.load(run.gamePath)) === 'opened' && (await ctx.reachMap())
    if (isThere && (await ctx.begin(run.save))) {
      ctx.goOn(run)
      return
    }
    await keeper.giveBack()
    if (isThere) ctx.sayItFailed()
  }
}
