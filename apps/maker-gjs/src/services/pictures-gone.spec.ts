import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData, SpriteSetData } from '@pixelrpg/engine'

import { GonePictures, picturesGone, tilesGone } from './pictures-gone.ts'

const sheet = {
  sprites: [{ id: 0 }, { id: 7 }],
  animations: [{ id: 'burn' }],
  characterAnimations: [{ id: 'idle-down' }],
} as unknown as SpriteSetData
const gone = new GonePictures([['town', sheet]], new Set(['late']))
const visual = (spriteSetId: string, spriteId?: number, animationId?: string) => ({
  type: 'visual',
  spriteSetId,
  spriteId,
  animationId,
})
const thing = (id: string, ...components: object[]) => ({ id, name: id, components })

function told(project: object, objectPlacements: object[] = []): string[] {
  const maps = [{ id: 'yard', name: 'Yard', objectPlacements }] as unknown as MapData[]
  const input = { project: project as unknown as GameProjectData, maps, characterIds: [] }
  return picturesGone(input, gone).map(({ ownerKind, ownerName, mapName }) =>
    [ownerKind, ownerName, mapName].filter(Boolean).join(' '),
  )
}

export default async () => {
  await describe('a picture that is gone', async () => {
    await it('is one of a sheet that is gone, or one its sheet does not have', async () => {
      const entityLibrary = [
        thing('ok', visual('town', 7)),
        thing('sheet', visual('forest', 0)),
        thing('sprite', visual('town', 3)),
      ]
      expect(told({ entityLibrary })).toStrictEqual(['thing sheet', 'thing sprite'])
    })

    await it('is none that was never chosen, whose sheet may come back, or that something else stands in for', async () => {
      const entityLibrary = [
        thing('none', visual(''), { type: 'visual', spriteId: 3 }),
        thing('late', visual('late', 3)),
        thing('burns', visual('town', 3, 'burn')),
        thing('stands', visual('town', 3, 'idle-down')),
        thing('still', visual('town', 7, 'gone')),
        // The clothes of a figure name a sheet and no picture.
        thing('sheet only', visual('town')),
      ]
      expect(told({ entityLibrary })).toStrictEqual([])
    })

    await it('is found in a state, an item, a scene and on one thing on a map', async () => {
      const entityLibrary = [{ ...thing('lamp'), states: [{ id: 'on', components: [visual('forest', 0)] }] }]
      const items = [{ id: 'hat', name: 'Hat', icon: { spriteSetId: 'forest', spriteId: 0 } }]
      const trace = { id: 't', type: 'leave-trace', spriteSetId: 'town', spriteId: 3, tiles: 2 }
      const ask = { id: 'i', type: 'ask', options: [{ id: 'o', label: 'Snow', actions: [trace] }] }
      const routines = [{ id: 'r', name: 'Snow', actions: [ask] }]
      const placed = [
        { id: 'a', defId: 'lamp' },
        { id: 'b', inline: thing('Own', visual('forest', 0)) },
        { id: 'c', defId: 'lamp', overrides: { name: 'Red lamp', components: [visual('town', 3)] } },
      ]
      expect(told({ entityLibrary, items, routines }, placed)).toStrictEqual([
        ...['thing lamp', 'item Hat', 'routine Snow', 'thing Own Yard', 'thing Red lamp Yard'],
      ])
    })
  })

  await describe('the way to a picture that is gone', async () => {
    const trace = { id: 't', type: 'leave-trace', spriteSetId: 'forest', spriteId: 3, tiles: 2 }
    const inside = { id: 'i', type: 'ask', options: [{ id: 'o', label: 'Snow', actions: [trace] }] }
    const wayTo = (...components: object[]) => {
      const project = { entityLibrary: [thing('lamp', ...components)] } as unknown as GameProjectData
      return picturesGone({ project, maps: [], characterIds: [] }, gone).map(({ link }) => link?.row)
    }

    await it('leads into the step that shows it', async () => {
      const steps = { type: 'actions', actions: [{ id: 'w', type: 'wait', ms: 100 }, inside] }
      const [row] = wayTo(visual('town', 7), steps)
      expect(row).toStrictEqual({ kind: 'picture', place: { path: [{ action: 'i', body: 'o' }], action: 't' } })
    })

    await it('leads to what the thing looks like first', async () => {
      expect(wayTo({ type: 'actions', actions: [inside] }, visual('forest', 0))).toStrictEqual([{ kind: 'picture' }])
    })

    await it('leads to the picture of a state, and to the state for one of its steps', async () => {
      const wayToState = (...components: object[]) => {
        const states = [
          { id: 'off', components: [visual('town', 7)] },
          { id: 'on', components },
        ]
        const lamp = { ...thing('lamp', visual('town', 7)), states }
        const project = { entityLibrary: [lamp] } as unknown as GameProjectData
        return picturesGone({ project, maps: [], characterIds: [] }, gone)[0].link?.row
      }
      const steps = { type: 'actions', actions: [inside] }
      expect(wayToState(visual('forest', 0))).toStrictEqual({ kind: 'picture' })
      expect(wayToState(visual('forest', 0), steps)).toStrictEqual({ kind: 'picture' })
      expect(wayToState(steps)).toStrictEqual({ kind: 'state', state: 'on' })
    })
  })

  await describe('tiles whose picture is gone', async () => {
    await it('are counted by cells, on what the game shows', async () => {
      const at = (x: number, y: number, spriteSetId: string, spriteId: number) => ({ x, y, spriteSetId, spriteId })
      const map = (id: string, ...layers: object[]) => ({ id, columns: 3, rows: 3, layers }) as unknown as MapData
      const maps = [
        map('good', { sprites: [at(0, 0, 'town', 7), at(1, 0, 'late', 5)] }, {}),
        map(
          'bad',
          { sprites: [at(0, 0, 'town', 3), at(1, 0, 'forest', 0), at(2, 0, 'town', 0), at(9, 9, 'forest', 0)] },
          { sprites: [at(0, 0, 'forest', 1)] },
        ),
        map('hidden', { visible: false, sprites: [at(0, 0, 'forest', 1)] }),
      ]
      expect(tilesGone(maps, gone)).toStrictEqual([{ mapId: 'bad', count: 2 }])
    })
  })
}
