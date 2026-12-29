/** What is underfoot where layers lie on each other, as at a shore: the cliff on one, its water on the one below. */

import { describe, expect, it } from '@gjsify/unit'
import { TileMap } from 'excalibur'

import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapData, TileProperties } from '../types/data/index.ts'
import { setInitialSprites, setSpritesAt } from './map-editor-shadow.service.ts'
import { tilePropertiesAt } from './tile-surface.ts'

const WATER = 0
const CLIFF = 1
const STONE = 2
const PROPERTIES: Record<number, TileProperties | undefined> = {
  [WATER]: { surface: 'water', walkable: true },
  [STONE]: { surface: 'stone', walkable: true },
}
/** What lies on the shore, by column: a cliff that says nothing, a stone, nothing; and a cliff with nothing below. */
const SHORE = [CLIFF, STONE, null, CLIFF]

function shore(isLive: boolean) {
  const cell = (x: number, spriteId: number) => ({ x, y: 0, spriteSetId: 's', spriteId })
  const water = [0, 1, 2].map((x) => cell(x, WATER))
  const above = SHORE.flatMap((id, x) => (id === null ? [] : [cell(x, id)]))
  const layers = [
    { id: 'floor', name: 'Floor', visible: true, plane: 'ground', sprites: water },
    { id: 'shore', name: 'Shore', visible: true, plane: 'ground', sprites: above },
  ]
  const tileMap = new TileMap({ tileWidth: 16, tileHeight: 16, columns: SHORE.length, rows: 1 })
  const editor = new MapEditorComponent()
  const refs = layers.flatMap(({ id, sprites }) => sprites.map((sprite) => ({ ...sprite, layerId: id })))
  setInitialSprites(
    editor,
    new Map(SHORE.map((_, x) => [`${x},0`, refs.filter((ref) => ref.x === x)] as const).filter(([, at]) => at.length)),
  )
  tileMap.addComponent(editor)
  const data = { sprites: [WATER, CLIFF, STONE].map((id) => ({ id, tileProperties: PROPERTIES[id] })) }
  const map = {
    mapData: { layers } as unknown as MapData,
    getSpriteSetResource: () => ({ data }),
    getTileMapForLayer: () => (isLive ? tileMap : undefined),
  } as unknown as MapResource
  return { editor, surfaces: () => SHORE.map((_, x) => tilePropertiesAt(map, x, 0).surface) }
}

export default async () => {
  await describe('what is underfoot at a shore', async () => {
    for (const isLive of [true, false]) {
      await it(`is the water below a cliff that says nothing, ${isLive ? 'in a run' : 'read from the file'}`, async () => {
        expect(shore(isLive).surfaces()).toStrictEqual(['water', 'stone', 'water', undefined])
      })
    }

    await it('is still the water once the shore was erased, for it has a layer of its own', async () => {
      const { editor, surfaces } = shore(true)
      for (const x of [0, 1]) setSpritesAt(editor, x, 0, 'shore', [])
      expect(surfaces().slice(0, 3)).toStrictEqual(['water', 'water', 'water'])
    })
  })
}
