import { describe, expect, it } from '@gjsify/unit'
import type { Command, LayerData, MapResource, SpriteSetData } from '@pixelrpg/engine'
import { type GroundOnWater, GroundOnWaterHint } from './ground-on-water.ts'
import { writeTileBridge } from './project-store-sprite-sets.ts'

const [WATER, PATH, EDGE, FLOWER, WALL, HEDGE] = [0, 1, 2, 3, 4, 5]

const sheet = () =>
  ({
    sprites: [
      { id: WATER, solid: true, tileProperties: { surface: 'water', swimmable: true } },
      { id: PATH, tileProperties: { surface: 'dirt' } },
      { id: EDGE, tileProperties: { surface: 'dirt' } },
      { id: FLOWER },
      { id: WALL, solid: true },
      { id: HEDGE, solid: true },
    ],
    terrains: [{ id: 'path', name: 'Path', overlay: true, tiles: { '0': PATH, '255': EDGE }, members: [HEDGE] }],
  }) as unknown as SpriteSetData

const paint = (kind = 'tile.paint') =>
  ({ kind, payload: {}, footprint: () => ({ layerId: 'l', tiles: [{ tileX: 0, tileY: 0 }] }) }) as unknown as Command

/** One cell, with the pictures of each layer from below. */
const setup = (...layers: (readonly number[])[]) => {
  const data = sheet()
  const game = { canSwim: false }
  const said: GroundOnWater[] = []
  const open = () =>
    ({
      mapData: {
        layers: layers.map((ids, at): LayerData => {
          const sprites = ids.map((spriteId) => ({ x: 0, y: 0, spriteSetId: 's', spriteId }))
          return { id: `${at}`, name: '', visible: true, plane: at > 1 ? 'overlay' : 'ground', sprites }
        }),
      },
      getTileMapForLayer: () => undefined,
      getSpriteSetResource: () => ({ data }),
    }) as unknown as MapResource
  let map = open()
  const hint = new GroundOnWaterHint({ map: () => map, canSwim: () => game.canSwim, say: (one) => said.push(one) })
  const reopen = () => {
    map = open()
  }
  return { data, game, said, hint, reopen }
}

const saidOf = (...layers: (readonly number[])[]) => {
  const { hint, said } = setup(...layers)
  hint.commandDone('m', paint())
  return said.length
}

export default async () => {
  await describe('GroundOnWaterHint', async () => {
    await it('says once for a map that the water under a path stops the hero, and names the tiles that mend it', async () => {
      const { hint, said, reopen } = setup([WATER, PATH])
      hint.commandDone('m', paint())
      hint.commandDone('m', paint())
      expect(said).toStrictEqual([{ spriteSetId: 's', tileIds: [PATH, EDGE] }])
      reopen()
      hint.commandDone('m', paint())
      expect(said.length).toBe(2)
    })

    await it('has nothing to say once they are bridges', async () => {
      const { hint, said, data, reopen } = setup([WATER], [PATH])
      hint.commandDone('m', paint())
      expect(said.length).toBe(1)
      for (const sprite of data.sprites) if (said[0].tileIds.includes(sprite.id)) writeTileBridge(sprite, true)
      reopen()
      hint.commandDone('m', paint())
      expect(said.length).toBe(1)
    })

    await it('sees the path under a flower and under a treetop, not under a wall', async () => {
      expect(saidOf([WATER, PATH, FLOWER])).toBe(1)
      expect(saidOf([WATER], [PATH], [WALL])).toBe(1)
      expect(saidOf([WATER, PATH, WALL])).toBe(0)
    })

    await it('is quiet about a flower on water, a path on land or behind a wall, and water on a path', async () => {
      expect(saidOf([WATER, FLOWER])).toBe(0)
      expect(saidOf([PATH])).toBe(0)
      expect(saidOf([WALL, PATH])).toBe(0)
      expect(saidOf([PATH, WATER])).toBe(0)
      expect(saidOf([WATER, HEDGE])).toBe(0)
    })

    await it('is quiet where the hero swims, about what others paint and about erasing', async () => {
      const { hint, said, game } = setup([WATER, PATH])
      hint.commandDone('m', paint(), 'peer')
      hint.commandDone('m', paint('tile.erase'))
      game.canSwim = true
      hint.commandDone('m', paint())
      expect(said).toStrictEqual([])
    })
  })
}
