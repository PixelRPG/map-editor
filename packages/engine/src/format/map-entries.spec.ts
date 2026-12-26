import { describe, expect, it } from '@gjsify/unit'

import type { MapData } from '../types/index.ts'
import { MapFormat, MapValidationError } from './MapFormat.ts'
import { unreadMapEntriesOf } from './map-entries.ts'

const layer = (id: string, more: object = {}) => ({ id, name: id, visible: true, ...more })
const thing = (id: string, more: object = {}) => ({
  id,
  layerId: 'ground',
  tileX: 1,
  tileY: 1,
  defId: 'chest',
  ...more,
})
const zone = (id: string, row: number, more: object = {}) => ({ id, name: id, cells: [[row, 0, 2]], ...more })

const TILES = [{ x: 0, y: 0, spriteSetId: 'floor', spriteId: 1 }]
const CIRCLE = { id: 'pond', name: 'Pond', shape: 'circle', radius: 3 }
const SKY = layer('sky', { plane: 'sky', sprites: TILES })
const JUKEBOX = thing('jukebox', {
  defId: undefined,
  inline: { id: 'j', name: 'J', components: [{ type: 'jukebox' }] },
})

function file(more: object = {}): string {
  const map = {
    id: 'cave',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 8,
    rows: 4,
    layers: [layer('ground', { sprites: TILES })],
    ...more,
  }
  return JSON.stringify(map, null, 2)
}

/** The lists of the map that opens, by id, and what was put aside. */
function opened(more: object) {
  const map = MapFormat.open(file(more))
  const ids = (list: readonly { id: string }[] = []) => list.map(({ id }) => id)
  return {
    map,
    layers: ids(map.layers),
    zones: ids(map.zones),
    things: ids(map.objectPlacements),
    aside: unreadMapEntriesOf(map).map(({ list, index }) => (index === undefined ? list : `${list}[${index}]`)),
  }
}

/** Why the map stays shut. */
function shutBy(more: object): string | null | undefined {
  try {
    MapFormat.open(file(more))
    return null
  } catch (error) {
    if (error instanceof MapValidationError) return error.field
    throw error
  }
}

export default async () => {
  await describe('MapFormat.open: a map from a newer app', async () => {
    await it('opens without what it cannot read, and writes it back in its place', async () => {
      const newer = {
        layers: [SKY, layer('ground', { sprites: TILES }), layer('deep', { elevation: -1 }), layer('top')],
        zones: [zone('wood', 0), CIRCLE, zone('path', 1)],
        objectPlacements: [
          thing('a'),
          JUKEBOX,
          thing('b'),
          { id: 'c', at: 'the pond' },
          thing('bird', { layerId: 'sky' }),
        ],
        music: { playlist: ['one', 'two'] },
        floor: 'grass',
      }
      const { map, layers, zones, things, aside } = opened(newer)
      expect(layers).toStrictEqual(['ground', 'top'])
      expect(zones).toStrictEqual(['wood', 'path'])
      expect(things).toStrictEqual(['a', 'b'])
      expect([map.music, map.floor]).toStrictEqual([undefined, undefined])
      expect(aside).toStrictEqual([
        'layers[0]',
        'layers[2]',
        'zones[1]',
        'objectPlacements[1]',
        'objectPlacements[3]',
        'objectPlacements[4]',
        'music',
        'floor',
      ])
      const written = JSON.parse(MapFormat.serialize(map))
      expect(written).toStrictEqual(JSON.parse(file(newer)))
    })

    await it('says it once, in one line', async () => {
      const lines: string[] = []
      const warn = console.warn
      console.warn = (line: string) => void lines.push(line)
      try {
        opened({ zones: [CIRCLE], objectPlacements: [JUKEBOX] })
      } finally {
        console.warn = warn
      }
      expect(lines.length).toBe(1)
      expect(lines[0]).toContain('Map "cave"')
      expect(lines[0]).toContain('"jukebox"')
    })

    await it('keeps the entry through edits, copies and the size of the map', async () => {
      const { map } = opened({ zones: [zone('wood', 0), zone('path', 1), CIRCLE], objectPlacements: [JUKEBOX] })
      const copy = { ...(JSON.parse(JSON.stringify(map)) as MapData), id: 'copy', columns: 3, rows: 2 }
      copy.zones = copy.zones?.slice(0, 1)
      copy.objectPlacements?.push(thing('new') as never)
      const again = MapFormat.open(MapFormat.serialize(copy))
      expect(again.zones?.map(({ id }) => id)).toStrictEqual(['wood'])
      const written = JSON.parse(MapFormat.serialize(again))
      expect(written.zones).toStrictEqual([zone('wood', 0), CIRCLE])
      expect(written.objectPlacements.map(({ id }: { id: string }) => id)).toStrictEqual(['jukebox', 'new'])
      expect('unread' in written).toBe(false)
    })

    await it('keeps a thing whose layer has been deleted', async () => {
      const { map } = opened({
        layers: [layer('ground'), layer('top')],
        objectPlacements: [thing('jukebox', { ...JUKEBOX, layerId: 'top' })],
      })
      map.layers.pop()
      const again = opened(JSON.parse(MapFormat.serialize(map)))
      expect(again.layers).toStrictEqual(['ground'])
      expect(again.aside).toStrictEqual(['objectPlacements[0]'])
    })

    await it('takes the first of two with one id, and keeps the other', async () => {
      const both = [zone('wood', 0), zone('wood', 2), zone('late', 0)]
      const { map, zones, aside } = opened({ zones: both, layers: [layer('ground'), layer('ground', { name: 'two' })] })
      expect(zones).toStrictEqual(['wood'])
      expect(aside).toStrictEqual(['layers[1]', 'zones[1]', 'zones[2]'])
      expect(JSON.parse(MapFormat.serialize(map)).zones).toStrictEqual(both)
    })

    await it('keeps a value beside the one somebody has chosen since', async () => {
      const { map } = opened({ music: { playlist: [] }, zones: { round: [CIRCLE] } })
      map.music = { soundId: 'rain' }
      const written = JSON.parse(MapFormat.serialize(map))
      expect(written.music).toStrictEqual({ soundId: 'rain' })
      expect(written.zones).toStrictEqual({ round: [CIRCLE] })
      expect(written.unread).toStrictEqual([{ list: 'music', entry: { playlist: [] } }])
      const again = MapFormat.open(JSON.stringify(written))
      expect(again.music).toStrictEqual({ soundId: 'rain' })
      expect(JSON.parse(MapFormat.serialize(again))).toStrictEqual(written)
    })

    await it('reads what an older app had put aside', async () => {
      const { map, zones } = opened({
        zones: [zone('wood', 0)],
        unread: [{ list: 'zones', index: 0, entry: zone('path', 1) }],
      })
      expect(zones).toStrictEqual(['path', 'wood'])
      expect('unread' in map).toBe(false)
    })

    await it('takes no harm from an "unread" it does not know', async () => {
      for (const unread of [7, 'x', [null, { list: 'rows', entry: 9 }, { list: 'zones', index: -1, entry: 1 }]]) {
        const { map, aside } = opened({ unread })
        expect(aside).toStrictEqual([])
        expect(JSON.parse(MapFormat.serialize(map)).unread).toStrictEqual(unread as never)
      }
    })

    await it('stays shut when a guess would be written over the tiles', async () => {
      expect(shutBy({})).toBe(null)
      expect(shutBy({ columns: { from: 0, to: 9 } })).toBe('columns')
      expect(shutBy({ origin: 'middle' })).toBe('origin')
      expect(shutBy({ layers: { ground: {} } })).toBe('layers')
      expect(shutBy({ layers: [SKY] })).toBe('layers')
      expect(shutBy({ layers: [layer('ground', { sprites: 'AAEC' })] })).toBe('layers[0].sprites')
      expect(shutBy({ layers: [layer('ground', { sprites: [[0, 0, 1]] })] })).toBe('layers[0].sprites')
      expect(shutBy({ spriteSets: [{ id: 'floor', path: 'f.json', type: 'model' }] })).toBe('spriteSets[0].type')
    })
  })

  await describe('MapFormat.serialize', async () => {
    await it('writes a map into which a friend brought something newer', async () => {
      const { map } = opened({ objectPlacements: [thing('a')] })
      map.objectPlacements?.push(JUKEBOX as never)
      map.layers.push(SKY as never, { ...SKY, id: 'far', sprites: 'AAEC' } as never)
      const text = MapFormat.serialize(map)
      expect(JSON.parse(text).objectPlacements[1].id).toBe('jukebox')
      expect(opened(JSON.parse(text)).aside).toStrictEqual(['layers[1]', 'layers[2]', 'objectPlacements[1]'])
    })
  })
}
