/** What the tiles of a map show, and that one picture on many tiles stays what it is on each of them. */

import { describe, expect, it } from '@gjsify/unit'
import { Animation, AnimationStrategy, type Graphic, ImageSource, Sprite, type Tile } from 'excalibur'

import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { buildPlaneTileMaps, collectInitialSprites } from '../resource/tilemap-builder.ts'
import type { MapData } from '../types/index.ts'
import { setInitialSprites } from './map-editor-shadow.service.ts'
import { refreshAllTileGraphics, tileGraphic } from './tile-graphics.manager.ts'

/** A sprite's image needs a DOM; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const size = { width: 16, height: 16 }

function makeSet() {
  const image = new ImageSource('ground.png')
  const sprite = (x: number) => new Sprite({ image, sourceView: { x, y: 0, ...size }, destSize: { ...size } })
  const water = new Animation({
    frames: [0, 1].map((x) => ({ graphic: sprite(x * 16), duration: 100 })),
    strategy: AnimationStrategy.Loop,
  })
  return { sprites: { 1: sprite(0), 2: sprite(16) }, animations: { water } }
}

type TileSet = Parameters<typeof tileGraphic>[0]
const ref = (spriteId: number, animationId?: string) => ({ spriteSetId: 's', spriteId, layerId: 'rocks', animationId })

/** Four cells of grass with rocks on them. */
function meadow() {
  const cells = [0, 1, 2, 3]
  const data = {
    id: 'm',
    name: 'M',
    columns: 4,
    rows: 1,
    tileWidth: 16,
    tileHeight: 16,
    layers: [
      {
        id: 'grass',
        plane: 'ground',
        visible: true,
        sprites: cells.map((x) => ({ x, y: 0, spriteSetId: 's', spriteId: 1 })),
      },
      {
        id: 'rocks',
        plane: 'ground',
        visible: true,
        sprites: cells.map((x) => ({ x, y: 0, spriteSetId: 's', spriteId: 2 })),
      },
    ],
  } as unknown as MapData
  const planes = buildPlaneTileMaps(data)
  const ground = planes.get('ground')
  if (!ground) throw new Error('no ground')
  const shadow = new MapEditorComponent()
  setInitialSprites(shadow, collectInitialSprites(data, planes, () => ({ solid: false })).get('ground') ?? new Map())
  ground.addComponent(shadow)
  const set = makeSet()
  const resource = { mapData: data, getSpriteSetResource: () => set } as unknown as MapResource
  const shown = () =>
    ground.tiles.map((tile: Tile) => tile.getGraphics().map((g) => (g as Sprite).sourceView.x / 16 + 1))
  return { data, ground, resource, shown }
}

export default async () => {
  await describe('the pictures of the tiles', async () => {
    if (!DOM_AVAILABLE) return

    await it('are one per sprite, and another one where it is dimmed', async () => {
      const set = makeSet() as unknown as TileSet
      const stone = tileGraphic(set, ref(2)) as Graphic
      expect(tileGraphic(set, ref(2)) === stone).toBe(true)
      const dim = tileGraphic(set, ref(2), 0.3) as Graphic
      expect(dim.opacity).toBe(0.3)
      expect(stone.opacity).toBe(1)
      expect(set.sprites[2].opacity).toBe(1)
      expect(tileGraphic(set, ref(9))).toBe(null)
    })

    await it('tick on their own where they are animated', async () => {
      const set = makeSet() as unknown as TileSet
      const [one, other] = [0, 1].map(() => tileGraphic(set, ref(2, 'water')) as Animation)
      one.play()
      one.tick(150)
      expect([one.currentFrameIndex, other.currentFrameIndex]).toStrictEqual([1, 0])
    })

    await it('all come back when a layer is hidden and shown again', async () => {
      const { data, ground, resource, shown } = meadow()
      const all = [0, 1, 2, 3].map(() => [1, 2])
      refreshAllTileGraphics(ground, resource)
      expect(shown()).toStrictEqual(all)
      data.layers[1].visible = false
      refreshAllTileGraphics(ground, resource)
      expect(shown()).toStrictEqual(all.map(() => [1]))
      data.layers[1].visible = true
      refreshAllTileGraphics(ground, resource)
      expect(shown()).toStrictEqual(all)
    })
  })
}
