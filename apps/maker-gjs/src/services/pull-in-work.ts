import { type Colour, type HousePart, isSamePicture, likelyTurns, type Picture, type Size } from '@pixelrpg/drawing'
import { smallestSize } from '@pixelrpg/engine'
import type { PullOnPage, WindowsOnPage } from '@pixelrpg/gjs'

import { type LooksHost, LooksInWork } from './looks-in-work.ts'
import type { PieceOnSheet } from './piece-on-sheet.ts'
import { pullNow } from './pull-on-sheet.ts'
import {
  arePiecesOfApp,
  getsLarger,
  guessedPull,
  piecesOf,
  type PulledPicture,
  pulledTo,
  redrawn,
  takesTurns,
  wholeDrawing,
  withColumn,
  withDoor,
  withPieces,
  withRow,
  withTurns,
} from './pulled-picture.ts'

/** So many columns wider is the house on both pictures of the question about its windows. */
const WIDER_FOR_WINDOWS = 2

/** What somebody says on the page, as long as it is open. */
export class PullInWork {
  private _pulled: PulledPicture
  /** Until somebody says something themselves, all of it is a guess. */
  private _isGuess: boolean
  private _picture: Picture
  private readonly _tile: Size
  private readonly _looks: LooksInWork

  constructor(
    private _on: PieceOnSheet,
    looks: LooksHost,
    /** The look it has in the hand, counted as its sheet does. */
    look = 0,
  ) {
    const { piece, picture } = _on
    this._tile = { width: picture.width / piece.columns, height: picture.height / piece.rows }
    this._picture = picture
    const there = pullNow(_on)
    this._isGuess = !there
    this._pulled = there ?? this._guess()
    this._looks = new LooksInWork(looks)
    this._looks.take(there?.looks)
    this._looks.show(_on.building?.colours?.[0].names[look])
  }

  /** As it is kept: with the looks somebody chose, and where they chose none without a word of any. */
  get pulled(): PulledPicture {
    const { plan, tiles } = this._pulled
    const looks = this._looks.chosenOf(this._pulled)
    return { plan, tiles, ...(looks && { looks }) }
  }

  /** The look on the large picture, `null` for the one it was drawn in. */
  get shownLook(): string | null {
    return this._looks.shownIn(this._pulled)?.name ?? null
  }

  tapLook(at: number): void {
    this._looks.tap(this._pulled, at)
  }

  /** Begin a look of their own, or be done with it. */
  tapOwnLook(): void {
    this._looks.tapOwn()
  }

  takeColour(part: HousePart, colour: Colour): void {
    this._looks.takeColour(this._pulled, part, colour)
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

  /** Let the windows come again with the wall, or the wall alone as the app would guess. */
  tapWindows(comeAgain: boolean): void {
    if (comeAgain === takesTurns(this._pulled)) return
    const next = comeAgain ? this._inTurns() : this._withoutTurns()
    if (next) this._say(next)
  }

  /** `null` where no window and wall can take turns. */
  private _inTurns(): PulledPicture | null {
    const { door } = this._pulled.plan
    const turns = likelyTurns(this._picture, this._tile, door ? [smallestColumns(this._pulled).indexOf(door.x)] : [])
    return turns && withTurns(this._pulled, turns)
  }

  /** What was said of its rows and its door stays, and so does what was there before. */
  private _withoutTurns(): PulledPicture {
    if (!takesTurns(this._pulled)) return this._pulled
    const { door, taller } = this._pulled.plan
    const at = door ? { ...door, x: smallestColumns(this._pulled).indexOf(door.x) } : null
    const guess = guessedPull(this._picture, this._tile, this._on.piece.above, at)
    return { ...guess, plan: { ...guess.plan, taller } }
  }

  private _windowsOnPage(): WindowsOnPage | null {
    const isInTurns = takesTurns(this._pulled)
    const [no, yes] = [this._withoutTurns(), isInTurns ? this._pulled : this._inTurns()]
    if (!yes) return null
    const shown = (pulled: PulledPicture) =>
      pulledTo(this._looks.shownOf(pulled), {
        wider: Math.ceil(WIDER_FOR_WINDOWS / (pulled.plan.wider?.length || 1)),
        taller: 0,
      })
    return { without: shown(no), withThem: shown(yes), comeAgain: isInTurns }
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
    if (isNew) this._looks.carry(this._picture, on.picture)
    this._on = on
    this._picture = on.picture
    const said = isSaid ? pullNow(on) : null
    this._looks.take(said?.looks)
    const there = this._isGuess ? said : null
    if (there) this._pulled = there
    else if (isNew) this._pulled = this._isGuess ? this._guess() : redrawn(this._pulled, on.picture)
  }

  onPage(): PullOnPage {
    const pulled = this._pulled
    const { tiles, door = null, wider = [], taller = [] } = pulled.plan
    const pieces = piecesOf(pulled)
    const shown = this._looks.shownOf(pulled)
    return {
      picture: wholeDrawing(pulled),
      columns: tiles[0][0].map((_at, x) => ({ comesAgain: wider.includes(x), canComeAgain: x !== door?.x })),
      rows: tiles[0].map((_row, y) => ({ comesAgain: taller.includes(y), canComeAgain: y !== door?.y })),
      door,
      shape: {
        step: { width: wider.length * this._tile.width, height: taller.length > 0 ? this._tile.height : 0 },
        picture: (steps) => pulledTo(shown, steps),
      },
      pieces: pieces.used.length,
      arePiecesOwn: pieces.used.length > 0 && !arePiecesOfApp(pulled),
      getsLarger: getsLarger(pulled),
      looks: this._looks.onPage(pulled),
      windows: this._windowsOnPage(),
    }
  }
}

const smallestColumns = ({ plan }: PulledPicture) =>
  plan.columns ?? Array.from({ length: smallestSize(plan).columns }, (_one, x) => x)
