import { buildChunkEnvelopes, ChunkReassembler, CHUNK_SIZE_BYTES, type ChunkEnvelope } from '../sync/chunking.ts'
import type { DeviceLine, LineMessage } from '../sync/device-line.ts'
import { PART_KIND } from './messages.ts'
import { countIn, nameIn, rawOf } from './read.ts'

/** What a run needs of a line to another device. */
export type PlayLine = Pick<DeviceLine, 'send' | 'sendFast' | 'events'> & Partial<Pick<DeviceLine, 'otherName'>>

/** The line takes twice as much in one message; what is longer goes in parts of {@link CHUNK_SIZE_BYTES}. */
const MAX_LENGTH = 128 * 1024
/** 8 MiB. A game that has more to say at once cannot be looked on at. */
const MAX_PARTS = 512
/** Half of what the other side takes in a second before it hangs up. */
const PARTS_PER_SECOND = 32

/**
 * Sends over the sure channel whatever its length, in order: a game may have
 * long texts in many languages, and nothing of them is ever cut. While the parts
 * of a long message are on their way, everything after it waits.
 */
export class LongMessages {
  private readonly waiting: LineMessage[] = []
  private count = 0
  private lastMs: number | null = null
  private allowed = PARTS_PER_SECOND

  constructor(private readonly line: PlayLine) {}

  /** Parts of a long message are still on their way. */
  get isBusy(): boolean {
    return this.waiting.length > 0
  }

  /** `false` = too long even for that, and nothing was sent. */
  send(message: LineMessage): boolean {
    const text = JSON.stringify(message)
    if (text.length > MAX_PARTS * CHUNK_SIZE_BYTES) return false
    if (text.length > MAX_LENGTH) {
      for (const payload of buildChunkEnvelopes(String(++this.count), text))
        this.waiting.push({ kind: PART_KIND, payload })
    } else if (this.waiting.length > 0) this.waiting.push(message)
    else this.line.send(message)
    return true
  }

  /** Send on what waits, as much as is allowed by now. */
  tick(nowMs: number): void {
    const passed = this.lastMs === null ? 0 : Math.max(0, nowMs - this.lastMs)
    this.lastMs = nowMs
    this.allowed = Math.min(PARTS_PER_SECOND, this.allowed + (passed / 1000) * PARTS_PER_SECOND)
    for (; this.waiting.length > 0 && this.allowed >= 1; this.allowed--)
      this.line.send(this.waiting.shift() as LineMessage)
  }
}

/** The other end of {@link LongMessages}: whole messages again. */
export class LongMessagesIn {
  private readonly parts = new ChunkReassembler<LineMessage>({ maxChunks: MAX_PARTS, maxTransfers: 1 })

  /** `message` itself, the one that is whole with this part, or `null`. */
  take(message: LineMessage): LineMessage | null {
    if (message.kind !== PART_KIND) return message
    const part = partIn(message.payload)
    const taken = part && this.parts.accept(part)
    if (taken?.status !== 'done') return null
    const whole = rawOf(taken.payload)
    return typeof whole?.kind === 'string' ? { kind: whole.kind, payload: whole.payload } : null
  }
}

function partIn(value: unknown): ChunkEnvelope | null {
  const raw = rawOf(value)
  const [transferId, chunkIndex, totalChunks] = [
    nameIn(raw?.transferId),
    countIn(raw?.chunkIndex),
    countIn(raw?.totalChunks),
  ]
  if (transferId === null || chunkIndex === null || totalChunks === null || typeof raw?.data !== 'string') return null
  return { transferId, chunkIndex, totalChunks, data: raw.data }
}
