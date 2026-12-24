/**
 * A flower painted on the ground keeps the grass it stands on. Before, the
 * tile replaced the grass: white corners in the editor, black ones in play.
 */

import { describe, expect, it } from '@gjsify/unit'

import type { CellSprites, PaintCellsCommand } from '../commands/paint-tile.command.ts'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { singleTileStamp, type TileStamp } from '../resource/tile-stamp.ts'
import type { LayerPlane } from '../types/data/LayerData.ts'
import { hasTransparency } from './sheet-pixels.ts'
import { getSpritesAt, setSpritesAt } from './map-editor-shadow.service.ts'
import { buildPeelCommand } from './terrain-paint.service.ts'
import { buildTileFillCommand } from './tile-fill.service.ts'
import { buildTilePaintCommand } from './tile-paint.service.ts'
import { buildTileStampCommand } from './tile-stamp.service.ts'
import { tilePropertiesAt } from './tile-surface.ts'

const LAYER = 'below'
const SET = 'pack'
const BOUNDS = { columns: 4, rows: 4 }
const GRASS = 0
const SAND = 1
const FLOWER = 2
const TREE = 3
/** Global ids count from 1. */
const gid = (spriteId: number) => spriteId + 1
const cell = (...ids: number[]): CellSprites => ids.map((spriteId) => ({ spriteSetId: SET, spriteId }))

function mapOf(plane: LayerPlane = 'ground'): MapResource {
  const set = {
    data: {
      sprites: [{ id: GRASS, tileProperties: { surface: 'grass' } }, { id: SAND }, { id: FLOWER }, { id: TREE }],
    },
    hasHoles: (id: number) => id === FLOWER || id === TREE,
  }
  return {
    mapData: { layers: [{ id: LAYER, plane }], spriteSets: [{ id: SET, firstGid: 1 }] },
    getAllSpriteSetResources: () => new Map([[SET, set]]),
    getSpriteSetResource: () => set,
  } as unknown as MapResource
}

function grassland(): MapEditorComponent {
  const editor = new MapEditorComponent()
  for (let y = 0; y < BOUNDS.rows; y++) {
    for (let x = 0; x < BOUNDS.columns; x++) setSpritesAt(editor, x, y, LAYER, cell(GRASS))
  }
  return editor
}

const at = (editor: MapEditorComponent, x: number, y: number) =>
  getSpritesAt(editor, x, y, LAYER).map(({ spriteId }) => spriteId)

/** Write a built command into the shadow, the way the commands' `apply` does. */
function commit(editor: MapEditorComponent, command: ReturnType<typeof buildTileStampCommand>): void {
  if (command?.kind === 'tile.cells') {
    for (const { tileX, tileY, sprites } of (command as PaintCellsCommand).payload.cells) {
      setSpritesAt(editor, tileX, tileY, LAYER, sprites)
    }
  } else if (command?.kind === 'tile.paint') {
    const { tileX, tileY, spriteId } = command.payload as { tileX: number; tileY: number; spriteId: number }
    setSpritesAt(editor, tileX, tileY, LAYER, cell(spriteId - 1))
  }
}

const stampAt = (editor: MapEditorComponent, mapResource: MapResource, stamp: TileStamp) =>
  buildTileStampCommand({ editor, layerId: LAYER, originX: 1, originY: 1, stamp, bounds: BOUNDS, mapResource })

export default async () => {
  await describe('a tile with holes keeps the ground under it', async () => {
    await it('one tile, painted with the pencil', async () => {
      const editor = grassland()
      commit(editor, stampAt(editor, mapOf(), singleTileStamp(gid(FLOWER))))
      expect(at(editor, 1, 1)).toStrictEqual([GRASS, FLOWER])
    })

    await it('one tile, painted by id', async () => {
      const editor = grassland()
      commit(editor, buildTilePaintCommand(editor, LAYER, 1, 1, gid(FLOWER), mapOf()))
      expect(at(editor, 1, 1)).toStrictEqual([GRASS, FLOWER])
    })

    await it('replaces the other thing on the ground, not the ground', async () => {
      const editor = grassland()
      setSpritesAt(editor, 1, 1, LAYER, cell(GRASS, FLOWER))
      commit(editor, stampAt(editor, mapOf(), singleTileStamp(gid(TREE))))
      expect(at(editor, 1, 1)).toStrictEqual([GRASS, TREE])
    })

    await it('a stamp, cell by cell', async () => {
      const editor = grassland()
      commit(editor, stampAt(editor, mapOf(), { columns: 2, rows: 1, spriteIds: [gid(TREE), gid(SAND)] }))
      expect(at(editor, 1, 1)).toStrictEqual([GRASS, TREE])
      expect(at(editor, 2, 1)).toStrictEqual([SAND])
    })

    await it('a fill, and a second one changes nothing', async () => {
      const editor = grassland()
      const mapResource = mapOf()
      commit(editor, buildTileFillCommand(editor, mapResource, BOUNDS, LAYER, 0, 0, gid(FLOWER)) as PaintCellsCommand)
      expect(at(editor, 0, 0)).toStrictEqual([GRASS, FLOWER])
      expect(at(editor, 3, 3)).toStrictEqual([GRASS, FLOWER])
      expect(buildTileFillCommand(editor, mapResource, BOUNDS, LAYER, 0, 0, gid(FLOWER))).toBeNull()
    })

    await it('a full tile replaces both', async () => {
      const editor = grassland()
      setSpritesAt(editor, 1, 1, LAYER, cell(GRASS, FLOWER))
      commit(editor, stampAt(editor, mapOf(), singleTileStamp(gid(SAND))))
      expect(at(editor, 1, 1)).toStrictEqual([SAND])
    })

    await it('at hero height it replaces the cell as before', async () => {
      const editor = grassland()
      commit(editor, stampAt(editor, mapOf('hero'), singleTileStamp(gid(TREE))))
      expect(at(editor, 1, 1)).toStrictEqual([TREE])
    })

    await it('the eraser takes the flower first, then leaves the grass to the plain erase', async () => {
      const editor = grassland()
      setSpritesAt(editor, 1, 1, LAYER, cell(GRASS, FLOWER))
      const erase = () =>
        buildPeelCommand({ editor, mapResource: mapOf(), layerId: LAYER, tileX: 1, tileY: 1, bounds: BOUNDS })
      commit(editor, erase())
      expect(at(editor, 1, 1)).toStrictEqual([GRASS])
      expect(erase()).toBeNull()
    })

    await it('a step on the flower is still a step on grass', async () => {
      const mapResource = mapOf()
      const sprites = cell(GRASS, FLOWER).map((sprite) => ({ ...sprite, x: 1, y: 1 }))
      Object.assign(mapResource.mapData.layers[0], { sprites })
      Object.assign(mapResource, { getTileMapForLayer: () => undefined })
      expect(tilePropertiesAt(mapResource, 1, 1).surface).toBe('grass')
    })
  })

  await describe('hasTransparency', async () => {
    await it('finds the hole in the tile that has one', async () => {
      // Only a host with a 2D canvas can look at a picture.
      if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d')) return
      const sheet = document.createElement('canvas') as HTMLCanvasElement
      sheet.width = 8
      sheet.height = 4
      const ctx = sheet.getContext('2d')
      ctx?.fillRect(0, 0, 8, 4)
      ctx?.clearRect(7, 3, 1, 1)
      expect(hasTransparency(sheet, { x: 0, y: 0, width: 4, height: 4 })).toBe(false)
      expect(hasTransparency(sheet, { x: 4, y: 0, width: 4, height: 4 })).toBe(true)
    })
  })
}
