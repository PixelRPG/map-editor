import type { Command, PaintCellsCommand } from '../commands/index.ts'
import { tileKey } from './blocked-tiles.ts'
import {
  buildPieceCommand,
  cellsUnder,
  type Execute,
  type LayPieceRequest,
  layPiece,
  needsRoof,
  type TilePoint,
} from './map-piece.ts'

/**
 * A row of trees out of one stroke: each beside the ones before, none over
 * another. Smeared like a tile a tree would lie on itself at every step.
 */
export class PieceRow {
  private readonly covered = new Set<string>()
  /** Those whose crown has no layer on this map yet: one is made for them when the finger lifts. */
  private waiting: LayPieceRequest[] = []

  constructor(private readonly requestAt: (origin: TilePoint) => LayPieceRequest) {}

  /** The finger is at `origin`: what to show there at once, `null` for nothing (yet). */
  reach(origin: TilePoint): PaintCellsCommand | null {
    const request = this.requestAt(origin)
    const cells = cellsUnder(request.stamp, origin).map(({ x, y }) => tileKey(x, y))
    if (cells.some((cell) => this.covered.has(cell))) return null
    for (const cell of cells) this.covered.add(cell)
    const map = request.scene.mapResource?.mapData
    if (!map || !needsRoof(map, request)) return buildPieceCommand(request)
    // Not now: a second finger may still take the stroke back, and the layer would stay.
    this.waiting.push(request)
    return null
  }

  /** Lay those that waited, as a part of `step` if there is one. Answers the step they are in. */
  layWaiting(execute: Execute, step: Command | null): Command | null {
    const waiting = this.waiting
    this.waiting = []
    let all = step ?? undefined
    for (const request of waiting) {
      layPiece(request, (part, partOf) => {
        execute(part, all ?? partOf)
        all ??= part
      })
    }
    return all ?? null
  }
}
