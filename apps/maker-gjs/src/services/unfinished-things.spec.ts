import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityDefinition, GameProjectData, MapData } from '@pixelrpg/engine'

import { unfinishedThings } from './unfinished-things.ts'

const thing = (id: string, components: unknown[], states?: unknown[]) =>
  ({ id, name: id, components: components as ComponentData[], ...(states ? { states } : {}) }) as EntityDefinition

export default async () => {
  await describe('unfinished things', async () => {
    const all = (project: Partial<GameProjectData>, maps: MapData[] = []) =>
      unfinishedThings({
        project: { maps: [{ id: 'town' }] as GameProjectData['maps'], ...project },
        maps,
        characterIds: [],
      })
    const found = (...entityLibrary: EntityDefinition[]) => all({ entityLibrary }).map(({ name }) => name)

    await it('finds what is still to be chosen, at any depth', async () => {
      const give = { id: 'g', type: 'give-item', itemId: '' }
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      const asks = { id: 'a', type: 'if', condition: { type: 'comes-along', entityId: '' }, then: [] }
      const nested = { id: 'r', type: 'repeat', times: 2, actions: [give] }
      expect(
        found(
          thing('shop', [{ type: 'shop', stock: [{ itemId: 'herb' }, { itemId: '' }] }]),
          thing('pickup', [{ type: 'item', itemId: '', qty: 1 }]),
          thing('chest', [{ type: 'actions', actions: [nested] }]),
          thing('lever', [], [{ id: 'on', components: [{ type: 'actions', actions: [give] }] }]),
          thing('gate', [{ type: 'actions', actions: [asks] }]),
        ),
      ).toStrictEqual(['shop', 'pickup', 'chest', 'lever', 'gate'])
    })

    await it('finds a step that has no picture to show yet', async () => {
      const does = (action: object) => [{ type: 'actions', actions: [{ id: 's', ...action }] }]
      const picture = { spriteSetId: 'floor', spriteId: 0 }
      const own = { type: 'show-sign', target: 'this', sign: 'own' }
      expect(
        found(
          thing('flour', does({ type: 'leave-trace', tiles: 8 })),
          thing('mud', does({ type: 'leave-trace', tiles: 8, ...picture })),
          thing('bubble', does(own)),
          thing('star', does({ ...own, ...picture })),
          thing('heart', does({ ...own, sign: 'heart' })),
        ),
      ).toStrictEqual(['flour', 'bubble'])
    })

    await it('is a thing that leaves a picture nobody has picked', async () => {
      const sign = (id: string, more: object) => thing(id, [{ type: 'carriable', ...more }])
      const picture = { spriteSetId: 'ground', spriteId: 0 }
      expect(
        found(
          sign('bare', { leaves: 'picture' }),
          sign('patch', { leaves: 'picture', ...picture }),
          sign('hole', { leaves: 'hole' }),
          sign('pot', {}),
        ),
      ).toStrictEqual(['bare'])
    })

    await it('passes over an empty chest that is filled wherever it stands', async () => {
      const gives = (itemId: string) => ({ type: 'actions', actions: [{ id: 'g', type: 'give-item', itemId }] })
      const chest = thing('chest', [gives('')])
      const filled = { id: 'p1', defId: 'chest', overrides: { components: [gives('cookie')] } }
      const names = (...objectPlacements: unknown[]) =>
        all({ entityLibrary: [chest] }, [{ id: 'town', objectPlacements } as unknown as MapData]).map(
          ({ name }) => name,
        )
      expect(names(filled)).toStrictEqual([])
      expect(names(filled, { id: 'p2', defId: 'chest' })).toStrictEqual(['chest'])
      expect(names()).toStrictEqual(['chest'])
    })

    await it('finds a teleport step without a map, or to one that is gone, wherever it is', async () => {
      const to = (targetMapId: string) => ({ id: 't', type: 'teleport', targetMapId, targetTileX: 0, targetTileY: 0 })
      const steps = (targetMapId: string) => ({
        type: 'actions',
        actions: [{ id: 'r', type: 'repeat', actions: [to(targetMapId)] }],
      })
      const map = {
        id: 'town',
        objectPlacements: [
          { id: 'p1', inline: thing('Lever', [steps('')]) },
          { id: 'p2', defId: 'sign', overrides: { name: 'Old sign', components: [steps('burnt')] } },
          { id: 'p3', inline: thing('Stairs', [steps('town')]) },
        ],
      } as unknown as MapData
      const project = {
        entityLibrary: [thing('sign', [])],
        items: [{ id: 'i', name: { en: 'Feather' }, use: { actions: [to('')] } }],
        routines: [{ id: 'home', name: 'Go home', actions: [to('burnt')] }],
      } as unknown as Partial<GameProjectData>
      expect(all(project, [map])).toStrictEqual([
        {
          name: 'Feather',
          mapName: null,
          link: { action: 'win.edit-item', target: 'i', row: { kind: 'step', place: { path: [], action: 't' } } },
        },
        {
          name: 'Go home',
          mapName: null,
          link: { action: 'win.edit-routine', target: 'home', row: { kind: 'step', place: { path: [], action: 't' } } },
        },
        {
          name: 'Lever',
          mapName: 'town',
          link: {
            action: 'win.focus-placement',
            target: ['town', 'p1'],
            row: { kind: 'step', place: { path: [{ action: 'r', body: 'actions' }], action: 't' } },
          },
        },
        {
          name: 'Old sign',
          mapName: 'town',
          link: {
            action: 'win.focus-placement',
            target: ['town', 'p2'],
            row: { kind: 'step', place: { path: [{ action: 'r', body: 'actions' }], action: 't' } },
          },
        },
      ])
    })

    await it('leaves alone what may be empty', async () => {
      expect(
        found(
          thing('shop', [{ type: 'shop', stock: [{ itemId: 'herb' }] }]),
          thing('sign', [{ type: 'dialogue', lines: [{ en: '' }], voice: '' }]),
          thing('ghost', [{ type: 'visual', spriteSetId: '' }]),
          // Each door on a map has a row of its own.
          thing('door', [{ type: 'teleport', targetMapId: '' }]),
        ),
      ).toStrictEqual([])
    })
  })
}
