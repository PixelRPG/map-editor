/** A map has one start: a second one moves the first. */

import { describe, expect, it } from '@gjsify/unit'

import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { asPlaced, startFlags } from './start-flag.ts'

const LIBRARY = [
  { id: 'start', name: 'Start', components: [{ type: 'spawn-point' }] },
  { id: 'exit', name: 'Exit', components: [{ type: 'spawn-point', spawnId: 'exit' }] },
  { id: 'sign', name: 'Sign', components: [] },
] as unknown as EntityDefinition[]

const at = (id: string, defId: string, tileX: number, layerId = 'ground'): ObjectPlacement => ({
  id,
  defId,
  layerId,
  tileX,
  tileY: 0,
})

const open = () => false

export default async () => {
  await describe('the start of a map', async () => {
    await it('is moved by a second one, which keeps its id and names what was there', async () => {
      const first = { ...at('a', 'start', 1), overrides: { name: 'Home' } }
      const map = { objectPlacements: [at('s', 'sign', 0), first] }
      expect(asPlaced(at('b', 'start', 5, 'top'), map, LIBRARY, open)).toStrictEqual({
        placement: { ...first, tileX: 5, layerId: 'top' },
        replaced: first,
      })
    })

    await it('says what was there also on its own tile, so an undo leaves it', async () => {
      const first = at('a', 'start', 1)
      expect(asPlaced(at('b', 'start', 1), { objectPlacements: [first] }, LIBRARY, open)?.replaced).toBe(first)
    })

    await it('stays where it is on a locked layer', async () => {
      const map = { objectPlacements: [at('a', 'start', 1, 'top')] }
      const isLocked = (layerId: string) => layerId === 'top'
      expect(asPlaced(at('b', 'start', 5), map, LIBRARY, isLocked)).toBe(null)
      expect(asPlaced(at('b', 'sign', 5), map, LIBRARY, isLocked)?.placement.id).toBe('b')
    })

    await it('leaves alone what is no start of the hero', async () => {
      const map = { objectPlacements: [at('a', 'start', 1), at('e', 'exit', 2), at('s', 'sign', 3)] }
      for (const defId of ['exit', 'sign']) {
        const placement = at('b', defId, 5)
        expect(asPlaced(placement, map, LIBRARY, open)).toStrictEqual({ placement })
      }
      expect(startFlags(map, LIBRARY).map(({ id }) => id)).toStrictEqual(['a'])
    })

    await it('is simply placed on a map without one', async () => {
      const placement = at('b', 'start', 5)
      expect(asPlaced(placement, { objectPlacements: [] }, LIBRARY, open)).toStrictEqual({ placement })
    })
  })
}
