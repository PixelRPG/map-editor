import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

import type { MapData } from '../types'
import { MapFormat, MapValidationError } from './MapFormat'

/** The suites run in the folder of their package. */
const GAMES = '../../games'

function makeMap(zones?: unknown): MapData {
  return {
    id: 'm',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 8,
    rows: 4,
    layers: [{ id: 'l1', name: 'Layer 1', visible: true }],
    ...(zones === undefined ? {} : { zones }),
  } as MapData
}

/** The field a map with these zones is refused for, or `null` when it is accepted. */
function refusedField(zones: unknown): string | null | undefined {
  try {
    MapFormat.validate(makeMap(zones))
    return null
  } catch (error) {
    if (error instanceof MapValidationError) return error.field
    throw error
  }
}

const pond = (over: object = {}) => ({ id: 'pond', name: 'Pond', cells: [[1, 0, 3]], ...over })
const withCells = (...cells: unknown[]) => [pond({ cells })]

export default async () => {
  await describe('MapFormat zones', async () => {
    await it('takes zones, writes them and reads them back', async () => {
      const zones = [
        pond({
          music: { soundId: 'water', volume: 0.5 },
          cells: [
            [1, 0, 3],
            [1, 5, 7],
            [2, 0, 0],
          ],
        }),
        { id: 'zone-2', name: 'New', cells: [] },
      ]
      expect(MapFormat.deserialize(MapFormat.serialize(makeMap(zones))).zones).toStrictEqual(zones)
      expect(refusedField([])).toBe(null)
    })

    await it('writes no key for a map without zones', async () => {
      expect(MapFormat.serialize(makeMap()).includes('zones')).toBe(false)
    })

    await it('refuses a zone with a broken id, name or music, and names the field', async () => {
      expect(refusedField({})).toBe('zones')
      expect(refusedField(null)).toBe('zones')
      expect(refusedField([null])).toBe('zones[0].id')
      expect(refusedField([pond({ id: 'Not An Id' })])).toBe('zones[0].id')
      expect(refusedField([pond(), pond({ cells: [] })])).toBe('zones[1].id')
      expect(refusedField([pond({ name: ' ' })])).toBe('zones[0].name')
      expect(refusedField([pond({ music: { soundId: '' } })])).toBe('zones[0].music')
      expect(refusedField([pond({ music: null })])).toBe('zones[0].music')
    })

    await it('refuses runs that are malformed, off the map, unsorted, touching or shared', async () => {
      const cells = 'zones[0].cells'
      expect(refusedField([pond({ cells: undefined })])).toBe(cells)
      expect(refusedField(withCells([1, 0]))).toBe(cells)
      expect(refusedField(withCells([1, 0, '3']))).toBe(cells)
      expect(refusedField(withCells([1, 0.5, 3]))).toBe(cells)
      expect(refusedField(withCells([1, 3, 0]))).toBe(cells)
      expect(refusedField(withCells([4, 0, 3]))).toBe(cells)
      expect(refusedField(withCells([-1, 0, 3]))).toBe(cells)
      expect(refusedField(withCells([1, -1, 3]))).toBe(cells)
      expect(refusedField(withCells([1, 0, 8]))).toBe(cells)
      expect(refusedField(withCells([2, 0, 1], [1, 0, 1]))).toBe(cells)
      expect(refusedField(withCells([1, 4, 5], [1, 0, 1]))).toBe(cells)
      expect(refusedField(withCells([1, 0, 3], [1, 2, 5]))).toBe(cells)
      expect(refusedField(withCells([1, 0, 3], [1, 4, 5]))).toBe(cells)
      expect(refusedField([pond(), { id: 'wood', name: 'Wood', cells: [[1, 3, 5]] }])).toBe('zones[1].cells')
      expect(refusedField([pond(), { id: 'wood', name: 'Wood', cells: [[1, 4, 5]] }])).toBe(null)
    })

    await it('gives every shipped map back as it was', async () => {
      const files = readdirSync(GAMES)
        .map((game) => `${GAMES}/${game}/maps`)
        .filter((folder) => existsSync(folder))
        .flatMap((folder) => readdirSync(folder).map((file) => `${folder}/${file}`))
        .filter((file) => file.endsWith('.json'))
      expect(files.length).toBeGreaterThan(1)
      for (const file of files) {
        const text = readFileSync(file, 'utf8')
        const saved = MapFormat.serialize(MapFormat.deserialize(text))
        expect(JSON.stringify(JSON.parse(saved)) === JSON.stringify(JSON.parse(text))).toBe(true)
      }
    })
  })
}
