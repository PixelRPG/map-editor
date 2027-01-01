import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData, ObjectPlacement } from '@pixelrpg/engine'

import { thingsNeeded } from './needed-things.ts'

const thing = (id: string, tileX: number, ...components: object[]) =>
  ({ id, layerId: 'l', tileX, tileY: 1, inline: { id: `${id}-def`, name: id, components } }) as ObjectPlacement
const map = (id: string, ...objectPlacements: ObjectPlacement[]) => ({ id, name: id, objectPlacements }) as MapData
const door = (x: number) => ({ type: 'teleport', targetMapId: 'square', targetTileX: x, targetTileY: 1 })

export default async () => {
  await describe('what the rest of the game needs of a map', async () => {
    await it('is what a scene looks at, a task asks about, and what lies where one comes in, but not its door', async () => {
      const project = {
        routines: [
          {
            ...{ id: 'scene', name: 'Scene' },
            actions: [{ id: 'a', type: 'camera-look-at', target: 'placement', targetPlacementId: 'statue' }],
          },
        ],
        tasks: [{ id: 'read', title: 'Read it', doneWhen: { type: 'talked-to', entityId: 'sign-def' } }],
      } as unknown as GameProjectData
      const square = map('square', thing('statue', 1), thing('sign', 2), thing('mat', 3), thing('shop', 4, door(9)))
      const shop = map('shop', thing('out', 1, door(3)), thing('back', 2, door(4)))
      expect([...thingsNeeded(project, [square, shop])].sort()).toStrictEqual(['mat', 'sign', 'statue'])
    })

    await it('is nothing where nobody asks', async () => {
      expect(thingsNeeded({} as GameProjectData, [map('square', thing('light', 1))]).size).toBe(0)
    })
  })
}
