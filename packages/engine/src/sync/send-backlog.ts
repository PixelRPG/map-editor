export interface SendBacklogOptions {
  /** So much may wait on the line without anybody minding. */
  maxBytes: number
  /** So many looks in a row more than that may wait without getting less. */
  looks: number
  /** The other side takes in less than it is sent. */
  onStuck: () => void
}

/**
 * Notices that somebody does not keep up. What is sent and not taken in waits
 * in our memory, and with it everybody else's session is at stake.
 *
 * A lot at once is no sign of that: the whole game goes out in one piece when
 * somebody joins. It is one when the pile does not get smaller for a while.
 */
export class SendBacklog {
  private least = Number.POSITIVE_INFINITY
  private looksWithoutLess = 0

  constructor(private readonly opts: SendBacklogOptions) {}

  /** Look at how much waits right now. */
  look(bytes: number): void {
    const { maxBytes, looks, onStuck } = this.opts
    if (bytes <= maxBytes) {
      this.least = Number.POSITIVE_INFINITY
      this.looksWithoutLess = 0
    } else if (bytes < this.least) {
      this.least = bytes
      this.looksWithoutLess = 0
    } else if (++this.looksWithoutLess === looks) onStuck()
  }
}
