/** Somebody who shows pieces. */
export interface PieceHolder {
  /** Whether what it shows now needs the piece `key`. */
  needs(key: string): boolean
}

/**
 * The pieces of all maps, up to so many bytes together. What nobody needs goes first, the longest unused one before
 * the others; what is seen stays, also where that alone is more.
 */
export class PieceStore<V> {
  private readonly pieces = new Map<string, { value: V; bytes: number }>()
  private readonly holders = new Set<PieceHolder>()
  private held = 0

  constructor(private readonly maxBytes: number) {}

  get bytes(): number {
    return this.held
  }

  has(key: string): boolean {
    return this.pieces.has(key)
  }

  get(key: string): V | undefined {
    const piece = this.pieces.get(key)
    if (!piece) return undefined
    this.pieces.delete(key)
    this.pieces.set(key, piece)
    return piece.value
  }

  set(key: string, value: V, bytes: number): void {
    this.drop(key)
    this.pieces.set(key, { value, bytes })
    this.held += bytes
    this.makeRoom()
  }

  /** From now on, until {@link release}, `holder` is asked before a piece goes. */
  hold(holder: PieceHolder): void {
    this.holders.add(holder)
  }

  release(holder: PieceHolder): void {
    this.holders.delete(holder)
  }

  private makeRoom(): void {
    if (this.held <= this.maxBytes) return
    const holders = [...this.holders]
    for (const key of [...this.pieces.keys()]) {
      if (this.held <= this.maxBytes) return
      if (!holders.some((holder) => holder.needs(key))) this.drop(key)
    }
  }

  private drop(key: string): void {
    this.held -= this.pieces.get(key)?.bytes ?? 0
    this.pieces.delete(key)
  }
}
