import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '../types'
import { MAP_MOODS } from '../types/data/MapMood'
import { MapFormat } from './MapFormat'

function makeMap(mood?: unknown, ofZone?: unknown): MapData {
  return {
    id: 'm',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 8,
    rows: 4,
    layers: [{ id: 'l1', name: 'Layer 1', visible: true }],
    ...(mood === undefined ? {} : { mood }),
    zones: [{ id: 'pond', name: 'Pond', ...(ofZone === undefined ? {} : { mood: ofZone }), cells: [[1, 0, 3]] }],
  } as MapData
}

/** What `act` returns, and what it warned about. */
function heard<T>(act: () => T): { result: T; warnings: string[] } {
  const original = console.warn
  const warnings: string[] = []
  console.warn = (...args: unknown[]) => void warnings.push(args.join(' '))
  try {
    return { result: act(), warnings }
  } finally {
    console.warn = original
  }
}

export default async () => {
  await describe('MapFormat mood', async () => {
    await it('takes every mood on a map and on a zone, and gives it back', async () => {
      for (const mood of MAP_MOODS) {
        const map = makeMap(mood, mood)
        const { result, warnings } = heard(() => MapFormat.deserialize(MapFormat.serialize(map)))
        expect(result).toStrictEqual(map)
        expect(warnings).toStrictEqual([])
      }
    })

    await it('says nothing about a map without one', async () => {
      const { result, warnings } = heard(() => MapFormat.serialize(makeMap()))
      expect(result.includes('mood')).toBe(false)
      expect(warnings).toStrictEqual([])
    })

    await it('opens a map with one it does not know, reports it and keeps it', async () => {
      const json = JSON.stringify(makeMap('aurora', 7))
      const { result, warnings } = heard(() => MapFormat.deserialize(json))
      expect(JSON.stringify(result)).toBe(json)
      expect(warnings.length).toBe(2)
      expect(warnings[0].includes('Map: mood "aurora"')).toBe(true)
      expect(warnings[1].includes('Zone "pond": mood 7')).toBe(true)
    })
  })
}
