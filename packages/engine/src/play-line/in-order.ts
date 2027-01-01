/**
 * Does one thing after the other, and at once where nothing is under way.
 *
 * There is one for each copy of a game and not for each line to its leader: who comes back over
 * a new line may still be busy with what the one before said, and none of that may come after what is newer.
 */
export class InOrder {
  private last: Promise<void> | null = null

  /** Something asked for is still under way. */
  get isBusy(): boolean {
    return this.last !== null
  }

  /** Go on with what `ask` answers, after everything asked before it. */
  next<T>(ask: () => T | Promise<T>, then: (answer: T) => void, failed: () => void): void {
    const go = (): void | Promise<void> => {
      try {
        const answer = ask()
        if (answer instanceof Promise) return answer.then(then).catch(failed)
        then(answer)
      } catch {
        failed()
      }
    }
    const going = this.last ? this.last.then(go) : go()
    if (!going) return
    const mine: Promise<void> = going.then(() => {
      if (this.last === mine) this.last = null
    })
    this.last = mine
  }
}
