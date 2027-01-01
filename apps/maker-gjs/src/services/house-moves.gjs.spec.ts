/** What the window says of a house that was copied or deleted. */

import { describe, expect, it } from '@gjsify/unit'
import type { Engine, EngineEvent, EngineEventMap, ObjectPlacement } from '@pixelrpg/engine'

import { noteInput } from '@pixelrpg/gjs'

import { HouseMoves, type HouseMovesHost } from './house-moves.ts'

const door = (id: string, targetMapId = ''): ObjectPlacement => ({
  ...{ id, layerId: 'walls', tileX: 1, tileY: 1 },
  inline: { id, name: id, components: [{ type: 'teleport', targetMapId, targetTileX: 1, targetTileY: 1 }] },
})
const light: ObjectPlacement = {
  ...{ id: 'light', layerId: 'walls', tileX: 1, tileY: 1 },
  inline: { id: 'light', name: 'Light', components: [] },
}

/** A game with a bakery and a cellar; `asked` is the new door a question is about. */
function open(asked?: string) {
  const said: string[] = []
  const maps = ['Bakery', 'Cellar'].map((name) => ({ id: name.toLowerCase(), name }))
  // The second tile of the sheet is a part of a tree.
  const sprites = [0, 1].map((id) => ({ id, col: id, row: 0, ...(id === 1 ? { name: 'Tree' } : {}) }))
  const sheet = { data: { id: 's', name: 's', columns: 2, rows: 1, sprites }, path: 's.json' }
  const houses = new HouseMoves({
    store: { data: { entityLibrary: [] }, mapDatas: () => maps, resource: { spriteSets: new Map([['s', sheet]]) } },
    seen: { isSeen: () => true, markSeen: () => {} },
    window: {},
    toasts: {
      askForMap: (say: () => unknown) => say(),
      showNotice: (words: string) => (said.push(words), { dismiss: () => void said.push('tip gone') }),
      showToast: (words: string) => void said.push(words),
    },
    madeWithSteps: { add: () => {} },
    engine: () => ({ askOfHouse: (verb: string) => said.push(verb) > 0 }) as unknown as Engine,
    mapView: () => ({ setHouseMarked: () => {} }),
    isAskedAbout: (id: string) => id === asked,
    offerStepBack: (words: string) => void said.push(`${words} [Undo]`),
  } as unknown as HouseMovesHost)
  const gone = (doors: ObjectPlacement[], spriteId = 1, plan?: object) => {
    const house = { plan, cells: [{ spriteSetId: 's', spriteId }] }
    houses.deleted({ house, doors } as unknown as EngineEventMap[EngineEvent.HOUSE_DELETED])
    return said.pop()
  }
  return { houses, said, gone }
}

export default async () => {
  await describe('a house that was deleted', async () => {
    await it('is called by its name where it is a picture with one, and can be had back', async () => {
      const { gone } = open()
      expect(gone([])).toBe('Deleted “Tree” [Undo]')
      expect(gone([], 0)).toBe('Deleted the building [Undo]')
      // Its tiles are called wall and window.
      expect(gone([], 1, {})).toBe('Deleted the building [Undo]')
    })

    await it('names the door that went with it, by what is behind it', async () => {
      const { gone } = open()
      expect(gone([door('a', 'bakery')], 0)).toBe('Deleted the building. The door to “Bakery” went with it. [Undo]')
      expect(gone([door('a', 'bakery'), door('b', 'cellar')], 0)).toBe(
        'Deleted the building. Its doors went with it. [Undo]',
      )
      expect(gone([door('a')], 0)).toBe('Deleted the building. Its door went with it. [Undo]')
    })
  })

  await describe('a house that was copied', async () => {
    await it('says where its door leads, unless a question about it says so', async () => {
      const words = 'This door leads into the same room as the first.'
      const [free, asked] = [open(), open('a')]
      for (const { houses } of [free, asked]) houses.copied([light, door('a', 'bakery')])
      expect([free.said, asked.said]).toStrictEqual([[words], []])
    })

    await it('says nothing without a door that leads somewhere', async () => {
      const { houses, said } = open()
      houses.copied([light, door('a')])
      expect(said).toStrictEqual([])
    })
  })

  await describe('the tip for the tap that puts a copy down', async () => {
    await it('goes when the copy is seen, or given up', async () => {
      noteInput(false)
      for (const end of ['held', 'letGo'] as const) {
        const { houses, said } = open()
        houses.sayTapForCopy()
        houses[end]()
        expect(said.slice(0, 2)).toStrictEqual(['Click the map to put it there.', 'tip gone'])
      }
    })
  })

  await describe('a marked house', async () => {
    await it('is let go of by one step back', async () => {
      const { houses, said } = open()
      houses.marked(true)
      expect(houses.isMarked).toBe(true)
      houses.letGo()
      houses.marked(false)
      expect([houses.isMarked, said.join()]).toStrictEqual([false, 'leave'])
    })
  })
}
