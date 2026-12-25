import { describe, expect, it } from '@gjsify/unit'
import { personEntries, personName } from './person-picker.model.ts'
import type { ThingChoice } from './thing-picker.model.ts'

const at = (value: string, entityId: string, mapId: string, more: Partial<ThingChoice> = {}): ThingChoice => ({
  value,
  label: entityId.toUpperCase(),
  entityId,
  mapId,
  mapName: `Map ${mapId}`,
  tileX: 0,
  tileY: 0,
  walks: true,
  ...more,
})

export default async () => {
  await describe('the picker of a person', async () => {
    const things = [
      at('p2', 'ben', '1'),
      at('p1', 'ann', '1'),
      at('p3', 'ann', '2', { label: 'Aunt Ann', entityName: 'ANN' }),
      at('p4', 'ann', '2'),
      at('p5', 'sign', '1', { walks: false, talks: true }),
      at('p6', '', '1'),
    ]

    await it('has one row for somebody on two maps, and only who can come along', async () => {
      expect(personEntries(things, 'comes-along', '?')).toStrictEqual([
        { value: 'ann', label: 'ANN', detail: 'Map 1, Map 2' },
        { value: 'ben', label: 'BEN', detail: 'Map 1' },
      ])
      expect(personEntries(things, 'talked-to', '?')).toStrictEqual([{ value: 'sign', label: 'SIGN', detail: 'Map 1' }])
    })

    await it('calls them what the library does, and knows who is nowhere', async () => {
      expect(personName([things[2]], 'ann')).toBe('ANN')
      expect(personName(things, 'sign')).toBe('SIGN')
      expect(personName(things, 'gone')).toBe(null)
    })
  })
}
