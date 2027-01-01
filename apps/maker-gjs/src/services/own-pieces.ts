import type { Picture } from '@pixelrpg/drawing'
import type { PictureTurn, SheetPiece, SpriteDataSet, SpriteSetData } from '@pixelrpg/engine'
import { withPiece } from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import { type DrawingStore, sheetOf } from './own-drawings.ts'
import type { PiecePlace } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'

const SHEET_ID = 'own-pieces'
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
  const rows = Math.ceil(tiles.length / columns)
  const sheetId = idFor(store.sheets.pictureTurn)
  const sheet = into ?? ownSheet(store, sheetId, tiles[0].picture, columns)
  const grid = sheet ?? { columns: Math.max(COLUMNS, columns), sprites: [] }
  const drawn = [...(into ? store.sheets.unnamedIn(into.id) : [])].map((id) => cellOf(id, grid.columns))
  const { col, row } = freeBlock(grid.columns, [...grid.sprites, ...drawn], columns)
  const piece: SheetPiece = { col, row, columns, rows, ...(above ? { above } : {}) }
  const spriteIds = tiles.map((_tile, at) => (row + Math.floor(at / columns)) * grid.columns + col + (at % columns))
  if (!sheet) {
    const first = sheetOf(
      // Translators: the set of the pictures somebody drew in the app that are larger than one tile.
      { id: sheetId, name: _('Own large drawings'), columns: grid.columns },
      tiles.map(({ picture, like }, at) => ({ id: spriteIds[at], picture, like })),
    )
    const added =
      first && (await store.comingSheets.import({ ...first, data: { ...first.data, pieces: [piece] } }, SHOWN))
    return added ? { spriteSetId: added.id, spriteIds, columns } : null
  }
  const added = tiles.flatMap(({ picture }, id) => {
    const png = pngOf(textureOf(picture))
    return png ? [{ id, png }] : []
  })
  if (added.length < tiles.length) return null
  const show = (draft: SpriteSetData) => {
    draft.pieces = withPiece(draft.pieces ?? [], piece)
    for (const sprite of draft.sprites) {
      const { id, col, row } = sprite
      const at = spriteIds.indexOf(id)
      if (at >= 0) Object.assign(sprite, tiles[at].like, { id, col, row })
    }
  }
  const ids = await store.sheets.addPictures(sheet.id, added, show, spriteIds)
  return ids && { spriteSetId: sheet.id, spriteIds: ids, columns }
}

const SHOWN = { isShown: true }

/** Alone and as the host one has the plain name, each guest the one of their seat. */
const idFor = (turn: PictureTurn | null): string =>
  turn === null || turn === 'host' ? SHEET_ID : `${SHEET_ID}-seat-${turn}`

function ownSheet({ resource }: DrawingStore, id: string, { width, height }: Picture, columns: number) {
  const seat = `${SHEET_ID}-seat-`
  // Behind the name stands only what makes it unique.
  const isOwn = (sheet: SpriteSetData) =>
    `${sheet.id}-`.startsWith(`${id}-`) && sheet.id.startsWith(seat) === id.startsWith(seat)
  return [...(resource?.spriteSets.values() ?? [])]
    .flatMap(({ data }) => data ?? [])
    .find(
      (sheet) =>
        isOwn(sheet) && sheet.spriteWidth === width && sheet.spriteHeight === height && sheet.columns >= columns,
    )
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
