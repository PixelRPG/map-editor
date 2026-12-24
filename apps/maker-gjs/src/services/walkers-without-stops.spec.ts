import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { walkersWithoutStops } from './walkers-without-stops.ts'

const PERSON = { type: 'npc-route', behavior: 'route' }
const ENEMY = { type: 'hostile', behaviour: 'patrol' }
const stops = (...at: number[]) => at.map((tileX) => ({ tileX, tileY: 0 }))

/** One map with one placement of each of `kinds`, and what is found on it. */
function found(kinds: Record<string, object[]>, { fights = true, overrides = {} as Record<string, object[]> } = {}) {
  const project = {
    entityLibrary: Object.entries(kinds).map(([id, components]) => ({ id, name: id.toUpperCase(), components })),
    gameSystems: { 'combat-action': { enabled: fights } },
  } as unknown as GameProjectData
  const placements = Object.keys(kinds).map((defId) => ({
    id: `p-${defId}`,
    layerId: 'l',
    tileX: 0,
    tileY: 0,
    defId,
    ...(overrides[defId] && { overrides: { components: overrides[defId] } }),
  }))
  return walkersWithoutStops(project, [{ id: 'yard', objectPlacements: placements } as unknown as MapData])
}

export default async () => {
  await describe('who should walk a round and has no stops', async () => {
    await it('names a person and an enemy, and where they are', async () => {
      expect(found({ ann: [PERSON], beetle: [ENEMY] })).toStrictEqual([
        { mapId: 'yard', placementId: 'p-ann', name: 'ANN' },
        { mapId: 'yard', placementId: 'p-beetle', name: 'BEETLE' },
      ])
    })

    await it('is silent about stops of the kind, stops of the one on the map, and everybody else', async () => {
      const kinds = {
        ann: [{ ...PERSON, waypoints: stops(3) }],
        bob: [PERSON],
        plum: [{ type: 'hostile', behaviour: 'chase' }],
        chest: [{ type: 'visual' }],
      }
      expect(found(kinds, { overrides: { bob: [{ ...PERSON, waypoints: stops(3) }] } })).toStrictEqual([])
    })

    await it('finds one whose stops were taken away here, though its kind has some', async () => {
      const kinds = { ann: [{ ...PERSON, waypoints: stops(3) }] }
      expect(found(kinds, { overrides: { ann: [{ ...PERSON, waypoints: [] }] } }).length).toBe(1)
    })

    await it('leaves enemies out while the project does not fight', async () => {
      expect(found({ beetle: [ENEMY] }, { fights: false })).toStrictEqual([])
    })
  })
}
