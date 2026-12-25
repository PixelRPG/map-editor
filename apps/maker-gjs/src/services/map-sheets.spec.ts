import { describe, expect, it } from '@gjsify/unit'
import type { MapData, SpriteSetReference } from '@pixelrpg/engine'

import { sheetsNotOnMap } from './map-sheets.ts'

type Project = Parameters<typeof sheetsNotOnMap>[0]

const ref = (id: string): SpriteSetReference => ({ id, path: `./${id}.json`, type: 'spriteset', firstGid: 1 })
const map = (spriteSets?: SpriteSetReference[]) => ({ tileWidth: 16, tileHeight: 16, spriteSets }) as MapData

function project(sheets: Record<string, { size?: number; kind?: 'character'; name?: string }>): Project {
  return {
    data: { spriteSets: [...Object.keys(sheets), 'not-loaded'].map(ref), entityLibrary: [] },
    spriteSets: new Map(
      Object.entries(sheets).map(([id, { size = 16, kind, name }]) => [
        id,
        { data: { name, kind, spriteWidth: size, spriteHeight: size } },
      ]),
    ),
  } as unknown as Project
}

export default async () => {
  await describe('the sheets a map can still get', async () => {
    await it('are those one paints with, without the ones it has and the starter packs', async () => {
      const game = project({
        ground: {},
        castle: { name: 'My castle' },
        hero: { kind: 'character' },
        pack: {},
      })
      expect(sheetsNotOnMap(game, map([ref('ground')]), new Set(['pack']))).toStrictEqual([
        { id: 'castle', name: 'My castle', fit: 'same' },
      ])
    })

    await it('say when their tiles are not as big as a square of the map', async () => {
      const game = project({ house: { size: 32 }, dot: { size: 8 } })
      expect(sheetsNotOnMap(game, map([]), new Set()).map(({ fit }) => fit)).toStrictEqual(['bigger', 'smaller'])
    })

    await it('are none for a map that names no sheets: it has all of them', async () => {
      expect(sheetsNotOnMap(project({ castle: {} }), map(), new Set())).toStrictEqual([])
    })
  })
}
