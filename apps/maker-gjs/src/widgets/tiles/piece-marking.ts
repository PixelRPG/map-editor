import type Gdk from '@girs/gdk-4.0'
import {
  isSpriteRefSolid,
  type SheetPiece,
  type SpriteDataSet,
  type SpriteSetData,
  isSheetPiece,
  usualAbove,
  withoutPiece,
  withPiece,
} from '@pixelrpg/engine'
import { readSheetAlpha, sheetGridOf, type SheetSpan, type StandingFigure } from '@pixelrpg/gjs'

import type { PieceEdit } from '../../services/tiles-controller.ts'
import type { TilesDetailPane } from './tiles-detail-pane.ts'

/** The sheet whose own grid is on screen. */
export interface MarkedSheet {
  readonly id: string
  readonly data: SpriteSetData
  /** Its pictures as the Brush page shows them: a sheet nobody was asked about may have some from the starter. */
  readonly pieces: readonly SheetPiece[]
  readonly texture: Gdk.Texture
}

export interface PieceMarkingHost {
  sheet(): MarkedSheet | null
  detail(): TilesDetailPane | null
  hero(): Promise<StandingFigure | null>
  change(spriteSetId: string, edit: PieceEdit): void
}

/** What somebody marks on the Graphics page to say that it is one picture. */
export class PieceMarking {
  private marked: SheetSpan | null = null
  private hero: StandingFigure | null = null
  private isOn = false

  constructor(private readonly host: PieceMarkingHost) {}

  setOn(isOn: boolean): void {
    if (isOn === this.isOn) return
    this.isOn = isOn
    this.marked = null
    if (!isOn) return
    this.refresh()
    void this.host.hero().then((hero) => {
      this.hero = hero
      this.refresh()
    })
  }

  mark(span: SheetSpan | null): void {
    this.marked = span
    this.refresh()
  }

  /** Show what the sheet says now: also after an Undo, a friend's edit and another sheet. */
  refresh(): void {
    if (!this.isOn) return
    const [sheet, detail] = [this.host.sheet(), this.host.detail()]
    if (!sheet) {
      detail?.showPieces(null)
      return
    }
    const { data, pieces, texture } = sheet
    const grid = sheetGridOf(data, texture.get_width(), texture.get_height())
    const { marked } = this
    const known = marked && this.pieceAt(sheet, marked)
    // One tile is a picture anyway.
    const isBlock = marked !== null && marked.columns * marked.rows > 1 && isSheetPiece(marked)
    const piece = known ?? (isBlock ? { ...marked, above: usualAbove(marked.rows) } : null)
    detail?.showPieces({
      sheet: { id: sheet.id, texture, grid, pieces },
      shown: piece && { texture, grid, piece, hero: this.hero },
      isPiece: known !== null,
    })
  }

  make(above: number): void {
    const [sheet, block] = [this.host.sheet(), this.marked]
    if (!sheet || !block) return
    const piece = { ...block, above }
    this.host.change(sheet.id, {
      did: 'made',
      change: (own) => withPiece(own ?? sheet.pieces, piece),
      walls: this.isSaid(sheet, block) ? [] : this.foot(sheet, piece),
    })
  }

  move(above: number): void {
    const [sheet, block] = [this.host.sheet(), this.marked]
    if (!sheet || !block) return
    const piece = { ...block, above }
    const stops = this.lowCells(sheet, piece).some(({ sprite }) => sprite && isSpriteRefSolid(sprite))
    this.host.change(sheet.id, {
      did: 'moved',
      change: (own) => withPiece(own ?? sheet.pieces, piece),
      // What came down below the line stops the hero like the rest there.
      walls: stops ? this.foot(sheet, piece) : [],
    })
  }

  takeApart(): void {
    const [sheet, block] = [this.host.sheet(), this.marked]
    if (!sheet || !block) return
    this.host.change(sheet.id, { did: 'apart', change: (own) => withoutPiece(own ?? sheet.pieces, block) })
  }

  private pieceAt({ pieces }: MarkedSheet, { col, row, columns, rows }: SheetSpan): SheetPiece | null {
    const isThis = (piece: SheetPiece) =>
      piece.col === col && piece.row === row && piece.columns === columns && piece.rows === rows
    return pieces.find(isThis) ?? null
  }

  /** Whether anybody said of one of its tiles if the hero can walk there. */
  private isSaid(sheet: MarkedSheet, block: SheetSpan): boolean {
    return this.lowCells(sheet, block).some(({ sprite }) => sprite && isAnswered(sprite))
  }

  /**
   * The tiles that stop the hero in front of something to walk behind: without
   * them one would walk right through the trunk. Empty ones do not, nor those
   * somebody spoke about.
   */
  private foot(sheet: MarkedSheet, piece: SheetPiece): number[] {
    if (!piece.above) return []
    const { data, texture } = sheet
    const alpha = readSheetAlpha(texture, sheetGridOf(data, texture.get_width(), texture.get_height()))
    return this.lowCells(sheet, piece)
      .filter(({ id, sprite }) => sprite && !isAnswered(sprite) && !alpha?.isBlank(id))
      .map(({ id }) => id)
  }

  /** The tiles of a picture that are not above the hero. */
  private lowCells({ data }: MarkedSheet, { col, row, columns, rows, above = 0 }: SheetPiece): LowCell[] {
    const sprites = new Map(data.sprites.map((sprite) => [sprite.id, sprite]))
    return Array.from({ length: columns * (rows - above) }, (_cell, i) => {
      const id = (row + above + Math.floor(i / columns)) * data.columns + col + (i % columns)
      return { id, sprite: sprites.get(id) }
    })
  }
}

interface LowCell {
  readonly id: number
  readonly sprite: SpriteDataSet | undefined
}

function isAnswered(sprite: SpriteDataSet): boolean {
  return sprite.solid !== undefined || isSpriteRefSolid(sprite)
}
