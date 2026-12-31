import { describe, expect, it } from '@gjsify/unit'

import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetReference } from '../types/reference/SpriteSetReference.ts'
import type { SpriteIndex } from '../types/SpriteIndex.ts'
import {
  fillMissingFirstGids,
  findSpriteInfoForTileId,
  findTileIdForSpriteInfo,
  firstGidOfAdded,
  getSpriteGidSpan,
  nextFirstGid,
  tileNumbers,
  withOwnPlaces,
} from './sprite-info.resolver.ts'

function makeSpriteIndex(spriteIds: number[]): SpriteIndex {
  return {
    sprites: Object.fromEntries(spriteIds.map((id) => [id, {}])),
    data: {
      version: '1.0.0',
      id: 'set',
      name: 'set',
      spriteWidth: 16,
      spriteHeight: 16,
      columns: 1,
      rows: 1,
      sprites: spriteIds.map((id) => ({ id, col: 0, row: id })),
    },
  }
}

function makeMapResource(opts: {
  spriteSetResources: Map<string, SpriteIndex>
  spriteSetRefs: Array<{ id: string; firstGid: number }>
}): MapResource {
  return {
    getAllSpriteSetResources: () => opts.spriteSetResources,
    mapData: { spriteSets: opts.spriteSetRefs },
    // biome-ignore lint/suspicious/noExplicitAny: test stub mirrors only the methods exercised
  } as any
}

const ref = (id: string, firstGid?: number) =>
  ({ id, path: `../spritesets/${id}.json`, type: 'spriteset', firstGid }) as SpriteSetReference

/**
 * Silence `console.warn` for the body of `fn`. @gjsify/unit has no
 * `vi.spyOn` equivalent, so the simpler shim here saves the original
 * reference + restores it in `finally`.
 */
async function muteWarn<T>(fn: () => Promise<T> | T): Promise<T> {
  const original = console.warn
  console.warn = () => {}
  try {
    return await fn()
  } finally {
    console.warn = original
  }
}

export default async () => {
  await describe('findSpriteInfoForTileId', async () => {
    await it('returns null and warns for negative tile ids', async () => {
      const mapResource = makeMapResource({ spriteSetResources: new Map(), spriteSetRefs: [] })
      const result = await muteWarn(() => findSpriteInfoForTileId(mapResource, -1))
      expect(result).toBeNull()
    })

    await it('knows a tile of a sheet that is not loaded yet, and none of a loaded sheet that lacks it', async () => {
      const mapResource = makeMapResource({
        spriteSetResources: new Map([['terrain', makeSpriteIndex([0, 1])]]),
        spriteSetRefs: [
          { id: 'coming', firstGid: 1000 },
          { id: 'terrain', firstGid: 1 },
        ],
      })
      expect(findSpriteInfoForTileId(mapResource, 1007)).toStrictEqual({ spriteSetId: 'coming', spriteId: 7 })
      expect(await muteWarn(() => findSpriteInfoForTileId(mapResource, 500))).toBeNull()
    })

    await it('resolves a tile id to its local sprite within the matching set', async () => {
      const setA = makeSpriteIndex([0, 1, 2, 3])
      const setB = makeSpriteIndex([0, 1])
      const mapResource = makeMapResource({
        spriteSetResources: new Map([
          ['terrain', setA],
          ['objects', setB],
        ]),
        spriteSetRefs: [
          { id: 'terrain', firstGid: 1 },
          { id: 'objects', firstGid: 5 },
        ],
      })

      expect(findSpriteInfoForTileId(mapResource, 1)).toStrictEqual({ spriteSetId: 'terrain', spriteId: 0 })
      expect(findSpriteInfoForTileId(mapResource, 4)).toStrictEqual({ spriteSetId: 'terrain', spriteId: 3 })
      expect(findSpriteInfoForTileId(mapResource, 5)).toStrictEqual({ spriteSetId: 'objects', spriteId: 0 })
      expect(findSpriteInfoForTileId(mapResource, 6)).toStrictEqual({ spriteSetId: 'objects', spriteId: 1 })
    })

    await it('returns null when tile id falls outside every sprite set range', async () => {
      const set = makeSpriteIndex([0, 1])
      const mapResource = makeMapResource({
        spriteSetResources: new Map([['terrain', set]]),
        spriteSetRefs: [{ id: 'terrain', firstGid: 1 }],
      })
      const result = await muteWarn(() => findSpriteInfoForTileId(mapResource, 99))
      expect(result).toBeNull()
    })

    await it('knows the tiles of a set whose picture did not load', async () => {
      const broken = { ...makeSpriteIndex([0, 1, 2]), sprites: {} }
      const mapResource = makeMapResource({
        spriteSetResources: new Map([['terrain', broken]]),
        spriteSetRefs: [{ id: 'terrain', firstGid: 1 }],
      })
      expect(findSpriteInfoForTileId(mapResource, 3)).toStrictEqual({ spriteSetId: 'terrain', spriteId: 2 })
      expect(await muteWarn(() => findSpriteInfoForTileId(mapResource, 4))).toBeNull()
    })

    await it('skips sprite-set references without a numeric firstGid', async () => {
      const set = makeSpriteIndex([0, 1])
      const mapResource = makeMapResource({
        spriteSetResources: new Map([['terrain', set]]),
        spriteSetRefs: [{ id: 'terrain' } as { id: string; firstGid: number }],
      })
      const result = await muteWarn(() => findSpriteInfoForTileId(mapResource, 1))
      expect(result).toBeNull()
    })
  })

  await describe('a sheet that grew into the next one', async () => {
    const grown = (loaded: string[] = ['terrain', 'objects']) =>
      makeMapResource({
        spriteSetResources: new Map(
          [
            ['terrain', makeSpriteIndex([0, 1, 2, 3, 4, 5])] as const,
            ['objects', makeSpriteIndex([0, 1])] as const,
          ].filter(([id]) => loaded.includes(id)),
        ),
        spriteSetRefs: [
          { id: 'terrain', firstGid: 1 },
          { id: 'objects', firstGid: 5 },
        ],
      })
    const tilesOf = (id: string, count: number) =>
      Array.from({ length: count }, (_, spriteId) => [id, spriteId] as const)

    await it('keeps the number of every tile, and each new one has its own', async () => {
      const map = grown()
      const tiles = [...tilesOf('terrain', 6), ...tilesOf('objects', 2)]
      const numbers = tiles.map(([id, spriteId]) => findTileIdForSpriteInfo(map, id, spriteId))

      expect(numbers.slice(0, 4)).toStrictEqual([1, 2, 3, 4])
      expect(numbers.slice(6)).toStrictEqual([5, 6])
      expect(new Set(numbers).size).toBe(tiles.length)
      expect(numbers.map((number) => findSpriteInfoForTileId(map, number ?? 0))).toStrictEqual(
        tiles.map(([spriteSetId, spriteId]) => ({ spriteSetId, spriteId })),
      )
    })

    await it('is known by its new tiles before it is loaded, too', async () => {
      const number = findTileIdForSpriteInfo(grown(), 'terrain', 5) ?? 0
      expect(findSpriteInfoForTileId(grown(['objects']), number)).toStrictEqual({ spriteSetId: 'terrain', spriteId: 5 })
    })

    await it('answers for its own numbers only, wherever the two begin', async () => {
      const last = 0x7ffe * 0x10000
      const sheets = [ref('low', last), ref('high', last + 2)]
      const [low, high] = [tileNumbers('low', sheets), tileNumbers('high', sheets)]
      const apart = low.toMap(0xffff)
      expect(Number.isSafeInteger(apart)).toBe(true)
      expect([low.toSheet(apart), high.toSheet(apart)]).toStrictEqual([0xffff, null])
      expect([low.toSheet(last + 2), high.toSheet(last + 2)]).toStrictEqual([null, 0])
    })
  })

  await describe('getSpriteGidSpan', async () => {
    await it('returns maxLocalId + 1 (a span, not a count) for a sparse set', async () => {
      // Sparse ids: 5 sprites but the span reaches the largest id + 1.
      expect(getSpriteGidSpan(makeSpriteIndex([0, 1, 2, 7, 9]))).toBe(10)
      expect(getSpriteGidSpan(makeSpriteIndex([0, 1, 2, 3]))).toBe(4)
    })

    await it('returns 0 for an empty sprite set', async () => {
      expect(getSpriteGidSpan(makeSpriteIndex([]))).toBe(0)
    })
  })

  await describe('nextFirstGid', async () => {
    await it('starts at 1 where there is no set yet', async () => {
      expect(nextFirstGid([], () => 0)).toBe(1)
    })

    await it('lands one past the highest gid any set occupies', async () => {
      const spans: Record<string, number> = { a: 4, b: 10 }
      expect(nextFirstGid([ref('a', 1), ref('b', 5)], (id) => spans[id] ?? 0)).toBe(15)
    })

    await it('ignores a set that is referenced but not loaded (span 0)', async () => {
      expect(nextFirstGid([ref('a', 1), ref('unloaded', 9)], () => 0)).toBe(9)
    })

    await it('falls back to the running gid for a reference without one', async () => {
      expect(nextFirstGid([ref('a')], () => 3)).toBe(4)
    })
  })

  await describe('firstGidOfAdded', async () => {
    const span = (sizes: Record<string, number>) => (id: string) => sizes[id] ?? 0

    await it('gives two sheets that two people add at once two places, and one sheet the same one', async () => {
      const there = [ref('ground', 1)]
      const spans = span({ ground: 2000 })
      const mine = firstGidOfAdded('my-castle', there, spans)
      const theirs = firstGidOfAdded('my-boat', there, spans)
      expect(Math.abs(mine - theirs) >= 0x10000).toBe(true)
      expect(firstGidOfAdded('my-castle', [ref('other', 1), ref('my-boat', theirs)], spans)).toBe(mine)
      expect(mine < 2 ** 31).toBe(true)
    })

    await it('takes the next place when somebody has that one, of whatever size the sheet there is', async () => {
      const wanted = firstGidOfAdded('a', [], span({}))
      for (const sizes of [{ b: 10 }, {}] as Record<string, number>[]) {
        const next = firstGidOfAdded('a', [ref('b', wanted + 5)], span(sizes))
        expect(next >= wanted + 0x10000 || next + 0x10000 <= wanted + 5).toBe(true)
      }
    })
  })

  await describe('withOwnPlaces', async () => {
    const PLACE = 0x10000

    await it('gives two sheets of one place two, the same whatever the order', async () => {
      const [a, b] = [ref('a', 3 * PLACE), ref('b', 3 * PLACE)]
      expect(withOwnPlaces([a, b]).map((r) => r.firstGid)).toStrictEqual([3 * PLACE, 4 * PLACE])
      expect(withOwnPlaces([b, a]).map((r) => r.firstGid)).toStrictEqual([4 * PLACE, 3 * PLACE])
      const last = 0x7ffe * PLACE
      expect(withOwnPlaces([ref('a', last), ref('b', last)]).map((r) => r.firstGid)).toStrictEqual([last, PLACE])
    })

    await it('comes to an end whatever a friend sends', async () => {
      for (const first of [1e300, -PLACE, 0.5, PLACE + 0.5, 2 ** 53]) {
        expect(withOwnPlaces([ref('a', first), ref('b', first)]).map((r) => r.firstGid)).toStrictEqual([first, first])
      }
      const many = Array.from({ length: 40_000 }, (_, i) => ref(`s${i}`, PLACE))
      const places = withOwnPlaces(many).map((r) => r.firstGid)
      expect(new Set(places).size).toBe(0x7ffe)
    })
  })

  await describe('fillMissingFirstGids', async () => {
    await it('puts the sets without an id behind the others and leaves those alone', async () => {
      const refs = [ref('new'), ref('old', 1), ref('other', 0)]
      fillMissingFirstGids(refs, () => 10)
      expect(refs.map((r) => r.firstGid)).toStrictEqual([11, 1, 21])
    })
  })
}
