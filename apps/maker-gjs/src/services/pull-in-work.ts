import { isSamePicture, type Picture, type Size } from '@pixelrpg/drawing'
import { smallestSize } from '@pixelrpg/engine'
import type { PullOnPage } from '@pixelrpg/gjs'

import { pullNow } from './keep-pull.ts'
import type { PieceOnSheet } from './piece-on-sheet.ts'
import {
  arePiecesOfApp,
  getsLarger,
  guessedPull,
  piecesOf,
  type PulledPicture,
  pulledTo,
  redrawn,
  wholeDrawing,
  withColumn,
  withDoor,
  withPieces,
  withRow,
} from './pulled-picture.ts'

/** What somebody says on the page, as long as it is open. */
export class PullInWork {
  private _pulled: PulledPicture
  /** Until somebody says something themselves, all of it is a guess. */
  private _isGuess: boolean
  private _picture: Picture
  private readonly _tile: Size

  constructor(private _on: PieceOnSheet) {
    const { piece, picture } = _on
    this._tile = { width: picture.width / piece.columns, height: picture.height / piece.rows }
    this._picture = picture
    const there = pullNow(_on)
    this._isGuess = !there
    this._pulled = there ?? this._guess()
  }

  get pulled(): PulledPicture {
    return this._pulled
  }

  private _guess(): PulledPicture {
    return guessedPull(this._picture, this._tile, this._on.piece.above)
  }

  tapColumn(column: number): void {
    this._say(withColumn(this._pulled, column))
  }

  tapRow(row: number): void {
    this._say(withRow(this._pulled, row))
  }

  private _say(pulled: PulledPicture): void {
    this._isGuess = false
    this._pulled = pulled
  }

  /** Where nothing else was said, what goes with that door is guessed anew. */
  tapDoor(x: number, y: number): void {
    const next = withDoor(this._pulled, { x, y })
    if (next === this._pulled) return
    const column = smallestColumns(this._pulled).indexOf(x)
    this._pulled = this._isGuess
      ? guessedPull(this._picture, this._tile, this._on.piece.above, next.plan.door ? { x: column, y } : null)
      : next
  }

  drawPieces(pieces: ReadonlyMap<number, Picture>): void {
    if (pieces.size > 0) this._say(withPieces(this._pulled, pieces))
  }

  /** The picture as it is now, and what a friend said of it, unless somebody said something here. */
  follow(on: PieceOnSheet): void {
    const isNew = !isSamePicture(on.picture, this._picture)
    const isSaid = JSON.stringify(on.building) !== JSON.stringify(this._on.building)
    this._on = on
    this._picture = on.picture
    const there = isSaid && this._isGuess ? pullNow(on) : null
    if (there) this._pulled = there
    else if (isNew) this._pulled = this._isGuess ? this._guess() : redrawn(this._pulled, on.picture)
  }

  onPage(): PullOnPage {
    const pulled = this._pulled
    const { tiles, door = null, wider = [], taller = [] } = pulled.plan
    const pieces = piecesOf(pulled)
    return {
      picture: wholeDrawing(pulled),
      columns: tiles[0][0].map((_at, x) => ({ comesAgain: wider.includes(x), canComeAgain: x !== door?.x })),
      rows: tiles[0].map((_row, y) => ({ comesAgain: taller.includes(y), canComeAgain: y !== door?.y })),
      door,
      shape: {
        step: { width: wider.length * this._tile.width, height: taller.length > 0 ? this._tile.height : 0 },
        picture: (steps) => pulledTo(pulled, steps),
      },
      pieces: pieces.used.length,
      arePiecesOwn: pieces.used.length > 0 && !arePiecesOfApp(pulled),
      getsLarger: getsLarger(pulled),
    }
  }
}

const smallestColumns = ({ plan }: PulledPicture) =>
  plan.columns ?? Array.from({ length: smallestSize(plan).columns }, (_one, x) => x)
