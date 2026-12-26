/** Something that arrived and waits for its sink. */
export interface Waiting {
  readonly of: object
  isReady(): boolean
  go(): void
}

/**
 * A one-slot callback sink with a holding pen for everything that
 * arrives before the sink is registered.
 *
 * The joiner's `start()` → `ProjectStore.setCollabSession` window (the
 * snapshot pull + sandbox project load, seconds long) used to drop
 * project-level traffic on the floor: a host editing the cast /
 * entity-library / sprite-sets while a joiner connected silently
 * desynced the joiner. Buffering makes that window lossless — the
 * project-op channel carries idempotent upserts, so replaying one
 * already folded into the snapshot is safe.
 *
 * Clearing the sink (`set(null)`) deliberately does NOT drop the
 * pending values: the store detaches its sinks whenever no project is
 * loaded and re-attaches on the next load, and the traffic in between
 * still has to land.
 *
 * Several that share one `line` keep the order in which things arrived among
 * them: a map that is made and deleted while a friend opens the game must not
 * come back to life there.
 *
 * It holds up to `limit` values. One more is given up, and `onFull` is told:
 * from then on the two projects are not the same.
 */
export class SinkBuffer<T> {
  private sink: ((value: T) => void) | null = null

  constructor(
    private readonly limit: number,
    private readonly onFull: () => void,
    private readonly line: Waiting[] = [],
  ) {}

  /** The registered sink, or `null` while values are being buffered. */
  get(): ((value: T) => void) | null {
    return this.sink
  }

  /** Register (or clear) the sink; registering drains the pen in arrival order. */
  set(sink: ((value: T) => void) | null): void {
    this.sink = sink
    this.drain()
  }

  /** Hand a value to the sink, or hold it until one is registered. */
  deliver(value: T): void {
    const isHeldUp = !this.sink || this.line.length > 0
    if (isHeldUp && this.line.filter(({ of }) => of === this).length >= this.limit) {
      this.onFull()
      return
    }
    this.line.push({ of: this, isReady: () => this.sink !== null, go: () => this.sink?.(value) })
    this.drain()
  }

  private drain(): void {
    while (this.line[0]?.isReady()) this.line.shift()?.go()
  }

  /** Discard everything held. Does not touch the registered sink. */
  clear(): void {
    this.line.splice(0, this.line.length, ...this.line.filter(({ of }) => of !== this))
  }
}
