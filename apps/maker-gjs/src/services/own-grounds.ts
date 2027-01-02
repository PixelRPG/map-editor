import { CLEAR, cutOut, type Drawing, GROUND_PIECES, pictureOf, placeOfPiece } from '@pixelrpg/drawing'
import {
  defaultTerrainLayout,
  type SpriteSetData,
  type TerrainData,
  TerrainPreset,
  terrainTilesForPreset,
} from '@pixelrpg/engine'
import type { NewPicture } from '@pixelrpg/gjs'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import { sheetOf } from './own-drawings.ts'
import { idForSeat, type PieceStore, placeForPiece, sheetsOfSeat } from './own-pieces.ts'

/** What the id of a sheet with grounds begins with that somebody made in the app. */
export const OWN_GROUNDS = 'own-grounds'
/** Whether a sheet is one of those, whoever of a game with friends it belongs to. */
export const isOwnGrounds = (spriteSetId: string): boolean => spriteSetId.startsWith(OWN_GROUNDS)

/** So many places has each of them: the block its 47 pieces are known in. */
const BLOCK = { columns: 8, rows: 6 } as const

/** A ground on its way into the game. */
export interface NewGround {
  /** All its pieces, as `groundSheet` and `groundWithEdge` put them. */
  readonly pieces: Drawing
  readonly name: string
  /** Whether nobody can walk on it. */
  readonly isSolid?: boolean
}

/** A ground that is there, to paint with. */
export interface GroundPlace {
  readonly spriteSetId: string
  readonly terrainId: string
  /** With a number where another one is called the same: on a map one finds a ground by its name. */
  readonly name: string
}

/** `wanted`, or with a number behind it where a ground somebody made has that name already. */
export function freeGroundName({ resource }: Pick<PieceStore, 'resource'>, wanted: string): string {
  const taken = new Set(
    [...(resource?.spriteSets ?? [])].flatMap(([id, { data }]) =>
      isOwnGrounds(id) ? (data?.terrains ?? []).map(({ name }) => name) : [],
    ),
  )
  let name = wanted
  for (let count = 2; taken.has(name); count++) name = `${wanted} ${count}`
  return name
}

/**
 * Put a ground into the game: below the others on the sheet they share, or each would be a tab of its own over a map.
 * In a game of several everybody has such a sheet, as for large drawings: two could take the same places in the same
 * moment. `null` when it could not be stored; the store has said so then.
 */
export async function keepGround(
  store: PieceStore,
  { pieces, name: wanted, isSolid }: NewGround,
): Promise<GroundPlace | null> {
  const size = { width: pieces.rows[0].length / BLOCK.columns, height: pieces.rows.length / BLOCK.rows }
  const fits = ({ spriteWidth, spriteHeight, columns }: SpriteSetData) =>
    spriteWidth === size.width && spriteHeight === size.height && columns === BLOCK.columns
  const sheet = sheetsOfSeat(store, OWN_GROUNDS).find(fits)
  const name = freeGroundName(store, wanted)
  const drawings = GROUND_PIECES.map((_mask, at) => cutOut(pieces, { ...placeOfPiece(at, size), ...size }))
  const row = sheet ? placeForPiece(store, { ...size, ...BLOCK }, sheet).piece.row : 0
  const like = { name, ...(isSolid ? { solid: true } : {}) }
  const tiles = drawings.map((drawing, at) => ({ id: row * BLOCK.columns + at, picture: pictureOf(drawing), like }))
  const layout = defaultTerrainLayout(TerrainPreset.Blob47, 0, row)
  const terrain: TerrainData = {
    id: `ground-${tiles[0].id}`,
    name,
    tiles: terrainTilesForPreset(TerrainPreset.Blob47, layout.parts, { ...BLOCK, rows: row + BLOCK.rows }),
    ...(drawings.some(({ rows }) => rows.some((line) => line.includes(CLEAR))) ? { overlay: true } : {}),
    layout,
  }
  const place = (spriteSetId: string): GroundPlace => ({ spriteSetId, terrainId: terrain.id, name })
  if (!sheet) {
    const id = idForSeat(OWN_GROUNDS, store.sheets.pictureTurn)
    // Translators: the set of the kinds of ground, as lava or a carpet, that somebody drew in the app.
    const first = sheetOf({ id, name: _('Own grounds'), columns: BLOCK.columns }, tiles)
    if (!first) return null
    const data = { ...first.data, terrains: [terrain] }
    const added = await store.comingSheets.import({ ...first, data }, { isShown: true })
    return added && place(added.id)
  }
  const drawn = tiles.flatMap(({ id, picture }): NewPicture[] => {
    const png = pngOf(textureOf(picture))
    return png ? [{ id, png }] : []
  })
  if (drawn.length < tiles.length) return null
  const ids = await store.sheets.addPictures(
    sheet.id,
    drawn,
    (draft) => {
      const own = new Set(tiles.map(({ id }) => id))
      for (const sprite of draft.sprites) if (own.has(sprite.id)) Object.assign(sprite, like)
      draft.terrains = [...(draft.terrains ?? []), terrain]
    },
    tiles.map(({ id }) => id),
  )
  return ids && place(sheet.id)
}
