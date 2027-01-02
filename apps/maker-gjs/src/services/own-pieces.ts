import { joinedPicture, type Picture, type Size } from '@pixelrpg/drawing'
import type { PictureTurn, SheetPiece, SpriteDataSet, SpriteSetData } from '@pixelrpg/engine'

import type { DrawingStore } from './own-drawings.ts'
import type { PiecePlace } from './picture-edits.ts'
import { OWN_PIECES } from './drawn-sheets.ts'
import { placeOfPiece, putPiece } from './piece-on-sheet.ts'
import type { ProjectStore } from './project-store.ts'

const COLUMNS = 8

/** A picture of several tiles on its way into the game. */
export interface NewPiece {
  /** Its tiles row by row, each with what is known of it: its walls and words. */
  readonly tiles: readonly { readonly picture: Picture; readonly like?: Partial<SpriteDataSet> }[]
  readonly columns: number
  /** How many of its rows are above the hero. */
  readonly above?: number
}

/** What the store has for them beside what single drawings need. */
export interface PieceStore extends DrawingStore {
  readonly sheets: DrawingStore['sheets'] &
    Pick<ProjectStore['sheets'], 'unnamedIn'> & { readonly pictureTurn: PictureTurn | null }
}

/**
 * Put a picture of several tiles into the game, as one that the palette takes
 * whole. Everybody has a sheet of their own for them: a block needs free places
 * side by side, and two people could take the same ones in the same moment.
 * `into` is another sheet that is there, at least as wide, for somebody who is
 * alone at the game. `null` when it could not be stored; the store has said so then.
 */
export async function keepPiece(
  store: PieceStore,
  { tiles, columns, above }: NewPiece,
  into?: SpriteSetData,
): Promise<PiecePlace | null> {
  const picture = joinedPicture(
    tiles.map((tile) => tile.picture),
    columns,
  )
  const { width, height } = tiles[0].picture
  const place = placeForPiece(store, { width, height, columns, rows: tiles.length / columns }, into)
  const whole = {
    ...place,
    piece: { ...place.piece, ...(above ? { above } : {}) },
    sprites: place.cells.map((cell, at) => ({ ...tiles[at].like, ...cell })),
    picture,
  }
  const spriteSetId = await putPiece(store, null, whole, place.isNew)
  return spriteSetId === null ? null : placeOfPiece({ ...whole, spriteSetId })
}

/**
 * Where a picture of several tiles goes: on the sheet `into`, or the one that is for the large drawings of
 * whoever asks, there already or not. `instead` is one whose tiles are free by then.
 */
export function placeForPiece(
  store: PieceStore,
  { width, height, columns, rows }: PieceSize,
  into?: SpriteSetData,
  instead: readonly Pick<SpriteDataSet, 'id'>[] = [],
) {
  const isWide = (sheet: SpriteSetData) =>
    sheet.spriteWidth === width && sheet.spriteHeight === height && sheet.columns >= columns
  const sheet = into ?? sheetsOfPieces(store).find(isWide)
  const across = sheet?.columns ?? Math.max(COLUMNS, columns)
  const drawn = [...(into ? store.sheets.unnamedIn(into.id) : [])].map((id) => cellOf(id, across))
  const used = (sheet?.sprites ?? []).filter(({ id }) => !instead.some((one) => one.id === id))
  const { col, row } = freeBlock(across, [...used, ...drawn], columns)
  const cells = Array.from({ length: columns * rows }, (_one, at) => {
    const cell = { col: col + (at % columns), row: row + Math.floor(at / columns) }
    return { id: cell.row * across + cell.col, ...cell }
  })
  const spriteSetId = sheet?.id ?? idForSeat(OWN_PIECES, store.sheets.pictureTurn)
  return { spriteSetId, isNew: !sheet, across, piece: { col, row, columns, rows } satisfies SheetPiece, cells }
}

interface PieceSize extends Size {
  readonly columns: number
  readonly rows: number
}

/** Alone and as the host one has the plain name, each guest the one of their seat. */
export const idForSeat = (family: string, turn: PictureTurn | null): string =>
  turn === null || turn === 'host' ? family : `${family}-seat-${turn}`

/** The sheets with the large drawings of whoever asks: more than one where tiles have several sizes, or a drawing was very wide. */
export const sheetsOfPieces = (store: PieceStore): SpriteSetData[] => sheetsOfSeat(store, OWN_PIECES)

/** The sheets of whoever asks among those whose ids begin with `family`. */
export function sheetsOfSeat({ resource, sheets }: PieceStore, family: string): SpriteSetData[] {
  const [id, seat] = [idForSeat(family, sheets.pictureTurn), `${family}-seat-`]
  // Behind the name stands only what makes it unique.
  const isOwn = (sheet: SpriteSetData) =>
    `${sheet.id}-`.startsWith(`${id}-`) && sheet.id.startsWith(seat) === id.startsWith(seat)
  return [...(resource?.spriteSets.values() ?? [])].flatMap(({ data }) => (data && isOwn(data) ? [data] : []))
}

type Cell = Pick<SpriteDataSet, 'col' | 'row'>
const cellOf = (id: number, columns: number): Cell => ({ col: id % columns, row: Math.floor(id / columns) })

/** The highest place for a block of `width` tiles with nothing in it or below it. */
function freeBlock(columns: number, used: readonly Cell[], width: number): Cell {
  const ends = Array.from({ length: columns }, (_, col) =>
    used.reduce((end, cell) => (cell.col === col ? Math.max(end, cell.row + 1) : end), 0),
  )
  const places = Array.from({ length: columns - width + 1 }, (_, col) => ({
    col,
    row: Math.max(...ends.slice(col, col + width)),
  }))
  return places.reduce((best, place) => (place.row < best.row ? place : best))
}
