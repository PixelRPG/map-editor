/**
 * The game as browsers fetch it: laid out once in each run. Whoever asks while
 * it is built gets nothing of that, and the game of the next run when it begins.
 */
export class LaidOutGame<Files> {
  private laid: Promise<Files> | null = null
  /** While the game is built: the beginning of the next run. */
  private nextRun: PromiseWithResolvers<void> | null = null
  /** Counts the runs, for whoever still waits for the game of one that is over. */
  private run = 0

  constructor(private readonly lay: () => Promise<Files>) {}

  /** What was laid out is played no more. */
  rest(): void {
    this.run++
    this.laid = null
    this.nextRun ??= Promise.withResolvers<void>()
  }

  renew(): void {
    this.nextRun?.resolve()
    this.nextRun = null
  }

  readonly get = async (): Promise<Files> => {
    while (this.nextRun) await this.nextRun.promise
    const { run } = this
    const laid = this.laid ?? this.lay()
    this.laid = laid
    try {
      const files = await laid
      return run === this.run ? files : this.get()
    } catch (error) {
      if (run !== this.run) return this.get()
      // A later one may work.
      if (laid === this.laid) this.laid = null
      throw error
    }
  }
}
