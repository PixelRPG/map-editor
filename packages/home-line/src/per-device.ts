/** Counts what each device does within a while, and says when it is too much. */
export class PerDevice {
  private readonly counts = new Map<string, number>()
  private since: number

  constructor(
    private readonly most: number,
    private readonly ms: number,
    private readonly now: () => number = Date.now,
  ) {
    this.since = now()
  }

  /** One more of `device`. `false`: that is too many. */
  isFine(device: string): boolean {
    if (this.now() - this.since >= this.ms) {
      this.counts.clear()
      this.since = this.now()
    }
    const count = (this.counts.get(device) ?? 0) + 1
    this.counts.set(device, count)
    return count <= this.most
  }
}
