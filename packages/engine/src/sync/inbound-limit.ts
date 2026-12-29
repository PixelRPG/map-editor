export interface InboundLimits {
  /** Of one message, in characters, also of one that comes in parts. */
  readonly messageLength: number
  readonly messagesPerSecond: number
  readonly charactersPerSecond: number
}

/** After a pause of ours, or a hiccup of the network, what waited comes all at once. */
const BURST_SECONDS = 3

/**
 * Whether the other side stays within what was agreed. Each message costs one
 * and its length; both come back over time, up to {@link BURST_SECONDS} of it.
 */
export class InboundLimit {
  private messages: number
  private characters: number
  private at: number

  constructor(
    private readonly limits: InboundLimits,
    private readonly now: () => number = Date.now,
  ) {
    this.messages = limits.messagesPerSecond * BURST_SECONDS
    this.characters = limits.charactersPerSecond * BURST_SECONDS
    this.at = now()
  }

  lets(length: number): boolean {
    const { messageLength, messagesPerSecond, charactersPerSecond } = this.limits
    const now = this.now()
    // A clock that is set back must not take anything away.
    const seconds = Math.max(0, now - this.at) / 1000
    this.at = now
    this.messages = Math.min(messagesPerSecond * BURST_SECONDS, this.messages + seconds * messagesPerSecond)
    this.characters = Math.min(charactersPerSecond * BURST_SECONDS, this.characters + seconds * charactersPerSecond)
    if (length > messageLength || this.messages < 1 || this.characters < length) return false
    this.messages--
    this.characters -= length
    return true
  }
}
