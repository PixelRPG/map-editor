import { describe, expect, it } from '@gjsify/unit'
import { findThing, isOnAnotherMap, type ThingChoice, type ThingWords, thingEntries } from './thing-picker.model.ts'

const words: ThingWords = { unnamed: 'Unnamed', scenery: 'Scenery', at: (map, x, y) => `${map} @ ${x},${y}` }
const thing = (value: string, label: string, mapId: string, tileX = 0): ThingChoice => ({
  value,
  label,
  mapId,
  mapName: mapId.toUpperCase(),
  tileX,
  tileY: 0,
})

export default async () => {
  await describe('thing picker model', async () => {
    const things = [thing('s', 'Sign', 'a'), thing('b', 'Box', 'b'), thing('a', 'Apple', 'b')]

    await it('lists the current map first, each map by name', async () => {
      expect(thingEntries(things, words, 'b').map((e) => e.value)).toStrictEqual(['a', 'b', 's'])
      expect(thingEntries(things, words).map((e) => e.value)).toStrictEqual(['s', 'a', 'b'])
    })

    await it('tells namesakes on one map apart by their place, and no others', async () => {
      const entries = thingEntries(
        [thing('1', 'Box', 'a', 1), thing('2', 'Box', 'a', 7), thing('3', 'Box', 'b'), thing('4', '', 'b')],
        words,
      )
      expect(entries.map((e) => e.detail)).toStrictEqual(['A @ 1,0', 'A @ 7,0', 'B', 'B'])
      expect(entries[3]?.label).toBe('Unnamed')
    })

    await it('puts what only has a picture last, under a heading, and counts like a person', async () => {
      const grass = ['Grass 10', 'Grass 9'].map((label) => ({ ...thing(label, label, 'a'), scenery: true }))
      const entries = thingEntries([...grass, ...things], words, 'a')
      expect(entries.map((e) => e.label)).toStrictEqual(['Sign', 'Apple', 'Box', 'Grass 9', 'Grass 10'])
      expect(entries.map((e) => e.heading ?? '')).toStrictEqual(['', '', '', 'Scenery', 'Scenery'])
    })

    await it('has one row for an id that a copied map repeats', async () => {
      const copied = [thing('s', 'Sign', 'a'), thing('s', 'Old sign', 'b')]
      expect(thingEntries(copied, words, 'b')).toStrictEqual([{ value: 's', label: 'Old sign', detail: 'B, A' }])
      expect(findThing(copied, 's', 'b')?.label).toBe('Old sign')
      expect(findThing(copied, 's', 'z')?.label).toBe('Sign')
    })

    await it('knows a thing that is only elsewhere, not a missing one', async () => {
      expect(isOnAnotherMap(things, 's', 'b')).toBe(true)
      expect(isOnAnotherMap(things, 'b', 'b')).toBe(false)
      expect(isOnAnotherMap(things, 'gone', 'b')).toBe(false)
      expect(isOnAnotherMap(things, 's')).toBe(false)
    })
  })
}
