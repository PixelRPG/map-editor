import type { Condition, EntityDefinition, GameProjectData, MapData, ObjectPlacement } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { momentOf, notThereAtFirst } from './not-there-at-first.ts'

const DONE: Condition = { type: 'flag-is', flag: 'boat-found' }
const sign = (id: string, when?: Condition): EntityDefinition => ({
  ...{ id, name: `The ${id}` },
  components: [{ type: 'visual', spriteSetId: 'garden', spriteId: 188 }, ...(when ? [{ type: 'presence', when }] : [])],
})
const at = (defId: string, tileX: number): ObjectPlacement => ({
  id: `p-${defId}-${tileX}`,
  defId,
  tileX,
  tileY: 8,
  layerId: 'things',
})

/** What is said of a game with these things when all of `placed` came with one call. */
function said(things: EntityDefinition[], placed: ObjectPlacement[], isNewMap = false): string[] {
  const flags = [{ id: 'boat-found', name: 'Boat found', kind: 'yes-no', initial: false, scope: 'game' }]
  const data = { entityLibrary: things, flags } as unknown as GameProjectData
  const maps = [{ id: 'pond', objectPlacements: placed }] as unknown as MapData[]
  const places = placed.map((after) => ({ mapId: 'pond', id: after.id, before: null, after }))
  const reference = { id: 'pond', path: './maps/pond.json', type: 'map' as const }
  const made = [{ id: 'pond', before: null, after: { reference, data: maps[0] } }]
  return notThereAtFirst({ data, maps }, isNewMap ? { places: [], maps: made } : { places, maps: [] })
}

export default async () => {
  await describe('what a call made that is not there as the game begins', async () => {
    await it('is told with its place, its condition and the call that shows it', async () => {
      expect(said([sign('boat', DONE), sign('tree')], [at('boat', 10), at('boat', 11), at('tree', 3)])).toStrictEqual([
        'Not there as the game begins, so not shown: The boat at pond 10,8 11,8, only while boat-found. ' +
          'To see it: look_at_place {"map":"pond","flags":{"boat-found":true}}',
      ])
    })

    await it('is told on a map that came with the same call', async () => {
      expect(said([sign('boat', DONE)], [at('boat', 10)], true).join()).toContain('The boat at pond 10,8, only while')
    })

    await it('is not told of what is there from the start', async () => {
      const early: Condition = { type: 'flag-is', flag: 'boat-found', equals: false }
      expect(said([sign('boat', early)], [at('boat', 10)])).toStrictEqual([])
    })

    await it('is told of a few, and how many more there are', async () => {
      const ids = ['a', 'b', 'c', 'd', 'e', 'f']
      const lines = said(
        ids.map((id) => sign(id, DONE)),
        ids.map((id, i) => at(id, i)),
      )
      expect(lines.length).toBe(5)
      expect(lines[4]).toBe('And 2 more that are not there yet.')
    })

    await it('says a moment only where look_at_place has the words for it', async () => {
      const boat: Condition = { type: 'has-item', itemId: 'boat' }
      expect(momentOf({ type: 'all', of: [DONE, boat] })).toStrictEqual({
        flags: { 'boat-found': true },
        has: { boat: 1 },
      })
      expect(momentOf({ type: 'any', of: [DONE, boat] })).toStrictEqual({ flags: { 'boat-found': true } })
      expect(momentOf({ flag: 'wind', equals: 'west' })).toStrictEqual({ flags: { wind: 'west' } })
      expect(momentOf({ type: 'not', of: DONE as never })).toBe(null)
      const own = [{ id: 'boat-found', name: 'Boat found', kind: 'yes-no', initial: false, scope: 'thing' }] as const
      expect(momentOf(DONE, [...own])).toBe(null)
      expect(momentOf({ type: 'talked-to', entityId: 'otto' })).toBe(null)
    })
  })
}
