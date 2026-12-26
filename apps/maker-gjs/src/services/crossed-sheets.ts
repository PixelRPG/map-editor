import type { SpriteSetRemoveOp } from '@pixelrpg/engine'

/**
 * Whether the friend on one line had heard that a sheet is here when they
 * deleted it: brought in, taken back or sent back. When they had not, the sheet
 * is already on its way to them and stays, so both end with it.
 *
 * Each side counts the sheets it sent on the line and the ones it got, as
 * `seen` does for edits. They do not count there: an older app would then seem
 * never to have heard of one.
 */
export class CrossedSheets {
  /** By sheet, the number of its last sending. */
  private readonly sent = new Map<string, number>()
  private sendings = 0
  private got = 0

  /** A whole sheet goes out. */
  sending(id: string): void {
    this.sent.set(id, ++this.sendings)
  }

  /** A whole sheet came in. */
  arrived(): void {
    this.got++
  }

  /** `op` as it has to be sent. */
  removing(op: SpriteSetRemoveOp): SpriteSetRemoveOp {
    return { ...op, payload: { ...op.payload, sheetsSeen: this.got } }
  }

  /** An older app does not say what it had seen, and its word counts as it always did. */
  isCrossed({ payload: { spriteSetId, sheetsSeen } }: SpriteSetRemoveOp): boolean {
    return typeof sheetsSeen === 'number' && (this.sent.get(spriteSetId) ?? 0) > sheetsSeen
  }
}
