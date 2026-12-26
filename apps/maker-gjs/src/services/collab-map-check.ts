import type { MapCheckOp } from '@pixelrpg/engine'

/** How long a map stays quiet before the two sides compare it. */
const QUIET_MS = 3_000
const RETRY_MS = 500

type Check = MapCheckOp['payload']

export interface MapCheckDeps {
  /** No edit waits, no stroke is being drawn and no map is being opened. */
  isIdle(): boolean
  /** Fingerprint of our map, or `null` when we have no such map. */
  digest(mapId: string): string | null
  /** The next seq of our own edits, and of the peer's edits we have dealt with. */
  counts(): { own: number; peer: number }
  /** Host: ask the guest. */
  ask(check: Check): void
  /** Guest: ours is another one. */
  differs(mapId: string): void
  /** Guest: ours is the same, with every edit of either side in it. */
  same(): void
}

/**
 * Notices when two maps that should be the same are not. The host sends the
 * fingerprint of an edited map once it has been quiet; the guest compares,
 * but only if both have exactly the same edits in. A difference after that is
 * a real one, never an edit still on its way.
 */
export class MapCheck {
  private readonly touched = new Set<string>()
  private readonly asked = new Map<string, Check>()
  /** Until then the host asks about a game without our last deed. */
  private deafUntil = 0
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly deps: MapCheckDeps,
    private readonly quietMs = QUIET_MS,
    private readonly retryMs = RETRY_MS,
  ) {}

  /** Host: this map was edited, by either side. */
  touch(mapId: string): void {
    this.touched.add(mapId)
    this.wait(this.quietMs)
  }

  /** Guest: the host asks. */
  receive(check: Check): void {
    if (Date.now() < this.deafUntil) return
    this.asked.set(check.mapId, check)
    this.run()
  }

  /**
   * Something changed that no count holds, like a sheet that is deleted. What
   * was asked before is out of date, and the host asks anew. `own`: it was our
   * deed, and a question from before it may still be on its way. One from after
   * it cannot be here sooner than the host is quiet.
   */
  outdate(own: boolean): void {
    this.asked.clear()
    if (own) this.deafUntil = Date.now() + this.quietMs
  }

  close(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.touched.clear()
    this.asked.clear()
  }

  private wait(ms: number): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.run()
    }, ms)
  }

  private run(): void {
    if (!this.deps.isIdle()) {
      this.wait(this.retryMs)
      return
    }
    const { own, peer } = this.deps.counts()
    for (const mapId of this.touched) {
      const digest = this.deps.digest(mapId)
      if (digest) this.deps.ask({ mapId, digest, nextSeq: own, seen: peer })
    }
    this.touched.clear()
    for (const [mapId, check] of [...this.asked]) {
      this.asked.delete(mapId)
      // An edit of either side is newer than this question: another one follows.
      if (check.nextSeq !== peer || check.seen !== own) continue
      const digest = this.deps.digest(mapId)
      if (!digest) continue
      if (digest === check.digest) this.deps.same()
      else this.deps.differs(mapId)
    }
  }
}
