import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { seenAtTheStart } from './seen-at-the-start.ts'

const chaser = (id: string, more: object = {}) => ({
  id,
  name: id,
  components: [{ type: 'hostile', behaviour: 'chase', aggroTiles: 4, ...more }],
})

const project = {
  startup: { initialMapId: 'field' },
  gameSystems: { 'combat-action': { enabled: true } },
  entityLibrary: [
    { id: 'start', name: 'Start', components: [{ type: 'spawn-point' }] },
    chaser('wolf'),
    chaser('guard', { behaviour: 'patrol' }),
    chaser('mole', { aggroTiles: 0 }),
  ],
} as unknown as GameProjectData

const at = (defId: string, tileX: number, tileY = 5) => ({ id: `${defId}-${tileX}`, layerId: 'l', defId, tileX, tileY })
const map = (id: string, ...objectPlacements: object[]) => ({ id, objectPlacements }) as unknown as MapData
const ids = (...maps: MapData[]) => seenAtTheStart(project, maps).map(({ placementId }) => placementId)

export default async () => {
  await describe('enemies that notice the hero at the very start', async () => {
    await it('are those who come and whose sight reaches the start, the edge of it included', async () => {
      const field = map('field', at('start', 5), at('wolf', 9), at('wolf', 10), at('guard', 6), at('mole', 5))
      expect(ids(field)).toStrictEqual(['wolf-9'])
    })

    await it('see in a circle, as they do in a run', async () => {
      expect(ids(map('field', at('start', 5, 5), at('wolf', 8, 8)))).toStrictEqual([])
      expect(ids(map('field', at('start', 5, 5), at('wolf', 7, 8)))).toStrictEqual(['wolf-7'])
    })

    await it('are left out while they are not there yet', async () => {
      const later = (initial: boolean) => ({
        ...project,
        flags: [{ id: 'dark', name: 'Dark', initial }],
        entityLibrary: [
          project.entityLibrary?.[0],
          {
            ...chaser('ghost'),
            components: [...chaser('ghost').components, { type: 'presence', when: { type: 'flag-is', flag: 'dark' } }],
          },
        ],
      })
      const field = map('field', at('start', 5), at('ghost', 6))
      const seen = (initial: boolean) => seenAtTheStart(later(initial) as unknown as GameProjectData, [field]).length
      expect([seen(false), seen(true)]).toStrictEqual([0, 1])
    })

    await it('are looked for on the map the game begins on, and only with fighting on', async () => {
      const cave = map('cave', at('start', 5), at('wolf', 6))
      expect(ids(cave, map('field', at('start', 5)))).toStrictEqual([])
      const calm = { ...project, gameSystems: { 'combat-action': { enabled: false } } } as GameProjectData
      expect(seenAtTheStart(calm, [map('field', at('start', 5), at('wolf', 6))])).toStrictEqual([])
    })
  })
}
