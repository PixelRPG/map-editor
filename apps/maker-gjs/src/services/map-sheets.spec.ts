import { describe, expect, it } from '@gjsify/unit'
import type { MapData, SpriteSetReference } from '@pixelrpg/engine'

import { listedSheets, offeredSheets, sheetsNotOnMap } from './map-sheets.ts'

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

    await it('are one for all that somebody drew, the first of them', async () => {
      const sheet = (id: string, fit: 'same' | 'bigger') => ({ id, name: id, fit })
      const drawn = [sheet('own-pieces', 'bigger'), sheet('own-drawings', 'bigger')]
      expect(offeredSheets([sheet('castle', 'same'), ...drawn])).toStrictEqual([
        sheet('own-drawings', 'bigger'),
        sheet('castle', 'same'),
      ])
      expect(offeredSheets([drawn[0], sheet('own-pieces-2', 'same')])).toStrictEqual([
        { id: 'own-pieces', name: 'Own drawings', fit: 'same' },
      ])
      expect(offeredSheets([sheet('castle', 'same')])).toStrictEqual([sheet('castle', 'same')])
    })
  })

  await describe('the sheets a map has', async () => {
    await it('are listed with all that somebody drew as one, used as soon as one of them is', async () => {
      const sheet = (id: string, tiles: number, isFloor = false) => ({ id, name: id, tiles, isFloor })
      const onMap = [sheet('ground', 9, true), sheet('own-pieces', 4), sheet('own-drawings', 3)]
      expect(listedSheets(onMap)).toStrictEqual([sheet('own-drawings', 7), sheet('ground', 9, true)])
      expect(listedSheets([sheet('own-drawings', 0), sheet('own-pieces', 0, true)])).toStrictEqual([
        sheet('own-drawings', 0, true),
      ])
    })
  })
}
