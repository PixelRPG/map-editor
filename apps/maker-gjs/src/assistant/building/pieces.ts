import { NumberedFiles } from '../numbered-files.ts'
import type { Difference } from './difference.ts'

/** What one call of `build` did, so it can be taken back as one. */
export interface Piece {
  readonly why: string
  readonly difference: Difference
  /** It took another one back. Absent in what an older app kept. */
  readonly isUndo?: boolean
}

/** The last things the assistant built into a game, beside the game. */
export class Pieces extends NumberedFiles<Piece> {
  protected readonly letter = 'b'
  protected readonly kind = { name: 'piece of work', madeBy: '"build"' }
}
