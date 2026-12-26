/** How long nothing at all may come from the host before a map counts as not mended. */
const SILENCE_MS = 10_000
/** A map that differs once more after so many copies, all within a short time, does so for a reason no copy takes away. */
const MOST_COPIES = 2
const SHORT_TIME_MS = 10 * 60_000

export interface MapMenderDeps {
  /** Ask the host for the map. */
  ask(mapId: string): void
  /** It did not work, or does not last: a person has to hear of it. */
  gaveUp(mapId: string): void
}

/**
 * Guest: gets a map that came out different from the host once more, before
 * anybody is told. Where the copy goes in is the business of `MapOpRouter`.
 */
export class MapMender {
  private readonly waiting = new Set<string>()
  /** When each map was asked for. */
  private readonly asked = new Map<string, number[]>()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly deps: MapMenderDeps,
    private readonly silenceMs = SILENCE_MS,
    private readonly now: () => number = Date.now,
  ) {}

  get isWaiting(): boolean {
    return this.waiting.size > 0
  }

  mend(mapId: string): void {
    if (this.waiting.has(mapId)) return
    const now = this.now()
    const lately = (this.asked.get(mapId) ?? []).filter((at) => now - at < SHORT_TIME_MS)
    if (lately.length >= MOST_COPIES) {
      this.deps.gaveUp(mapId)
      return
    }
    this.asked.set(mapId, [...lately, now])
    this.waiting.add(mapId)
    this.wait()
    this.deps.ask(mapId)
  }

  /** Something came from the host, if only a part of a message: a big map takes its time on a slow line. */
  heard(): void {
    if (this.isWaiting) this.wait()
  }

  /** The answer is here. `false` when nobody waits for it any more. */
  arrived(mapId: string): boolean {
    const isWanted = this.waiting.delete(mapId)
    if (!this.isWaiting) this.stop()
    return isWanted
  }

  close(): void {
    this.waiting.clear()
    this.stop()
  }

  private wait(): void {
    this.stop()
    this.timer = setTimeout(() => {
      const missing = [...this.waiting]
      this.close()
      for (const mapId of missing) this.deps.gaveUp(mapId)
    }, this.silenceMs)
  }

  private stop(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
