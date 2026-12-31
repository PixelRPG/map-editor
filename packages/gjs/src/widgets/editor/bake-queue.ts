/** Something that has pictures to make. */
export interface BakeJob {
  /** The lowest comes first. Asked anew each time. */
  readonly rank: number
  /** Do the next part of it, and yield where the window may have its turn. Who has more to do asks again. */
  bake(): Generator<void, void>
}

/** What is to be made, one after the other, in turns that end when they are over. */
export class BakeQueue {
  private readonly jobs = new Set<BakeJob>()
  private atWork: { job: BakeJob; work: Generator<void, void> } | null = null

  /** `wake` is called when there is something to do after there was nothing. */
  constructor(private readonly wake: () => void) {}

  add(job: BakeJob): void {
    const wasIdle = this.isIdle
    this.jobs.add(job)
    if (wasIdle) this.wake()
  }

  /** Forget `job`, also in the middle of its work. */
  remove(job: BakeJob): void {
    this.jobs.delete(job)
    if (this.atWork?.job === job) this.atWork = null
  }

  get isIdle(): boolean {
    return !this.atWork && this.jobs.size === 0
  }

  /** Work until `isOver`, at least one step. Answers whether there is more to do. */
  run(isOver: () => boolean): boolean {
    do {
      this.atWork ??= this.next()
      if (!this.atWork) return false
      const { work } = this.atWork
      try {
        // `remove` can have been called by the step itself.
        if (work.next().done && this.atWork?.work === work) this.atWork = null
      } catch (error) {
        console.warn('[BakeQueue] A picture could not be made:', error)
        this.atWork = null
      }
    } while (!isOver())
    return !this.isIdle
  }

  private next(): { job: BakeJob; work: Generator<void, void> } | null {
    let first: BakeJob | null = null
    for (const job of this.jobs) if (!first || job.rank < first.rank) first = job
    if (!first) return null
    this.jobs.delete(first)
    return { job: first, work: first.bake() }
  }
}
