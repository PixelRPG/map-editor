import { describe, expect, it } from '@gjsify/unit'

import blankStarter from '../../../../games/blank-starter/game-project.json' with { type: 'json' }
import { wholeGame } from '../utils/shipped-game.fixture.ts'
import type { GameProjectData, MapData } from '../types'
import { findItemUsages } from './item-usages'

const project = {
  entityLibrary: [
    {
      id: 'chest',
      name: 'Chest',
      components: [
        { type: 'item', itemId: 'potion', qty: 1 },
        { type: 'hostile', behaviour: 'chase', dropItemId: 'berry' },
        { type: 'carriable', breaks: true, dropItemId: 'coin' },
        { type: 'actions', actions: [{ id: 'g', type: 'give-item', itemId: 'key' }] },
      ],
      states: [
        {
          id: 'open',
          when: {
            type: 'all',
            of: [
              { type: 'has-item', itemId: 'key' },
              { type: 'not', of: { type: 'has-item', itemId: 'potion' } },
            ],
          },
          components: [],
        },
      ],
    },
  ],
} as unknown as GameProjectData

const map = {
  id: 'm',
  objectPlacements: [
    {
      id: 'sign',
      defId: 'chest',
      overrides: {
        components: [
          {
            type: 'actions',
            actions: [
              {
                id: 'y',
                type: 'ask',
                prompt: 'q',
                options: [{ id: 'o', label: 'a', actions: [{ id: 'z', type: 'give-item', itemId: 'gem' }] }],
              },
            ],
          },
        ],
      },
    },
    {
      id: 'foe',
      inline: { id: 'foe-def', name: 'F', components: [{ type: 'hostile', dropItemId: 'berry' }] },
    },
  ],
} as unknown as MapData

export default async () => {
  await describe('findItemUsages', async () => {
    await it('counts what a shop sells, in the library and changed on a map', async () => {
      const shop = (...ids: string[]) => ({ type: 'shop', stock: ids.map((itemId) => ({ itemId, price: 3 })) })
      const data = { entityLibrary: [{ id: 'counter', name: 'Counter', components: [shop('potion', '')] }] }
      const placed = { id: 'p', defId: 'counter', overrides: { components: [shop('map')] } }
      const usages = findItemUsages(data as never, [{ id: 'm', objectPlacements: [placed] }] as never)
      const vias = [...usages].map(([id, list]) => [id, list.map(({ via, mapId }) => [via, mapId])])
      expect(vias).toStrictEqual([
        ['potion', [['shop', null]]],
        ['map', [['shop', 'm']]],
      ])
    })

    await it('counts what somebody wears and holds, at each place', async () => {
      const outfit = { type: 'outfit', hand: 'twig', head: 'hat', body: '' }
      const data = { entityLibrary: [{ id: 'guard', name: 'Guard', components: [outfit] }] }
      const usages = findItemUsages(data as never, [])
      expect([...usages].map(([id, list]) => [id, list.map(({ via }) => via)])).toStrictEqual([
        ['twig', ['outfit']],
        ['hat', ['outfit']],
      ])
    })

    await it("finds items an item's use list gives or takes", async () => {
      const data = {
        entityLibrary: [],
        items: [
          {
            id: 'elixir',
            name: 'E',
            kind: 'thing',
            use: { actions: [{ id: 'g', type: 'give-item', itemId: 'vial' }] },
          },
        ],
      } as unknown as GameProjectData
      const usages = findItemUsages(data, [])
      expect(usages.get('vial')!.map((u) => [u.via, u.owner])).toStrictEqual([
        ['give-item', { kind: 'item', id: 'elixir' }],
      ])
    })

    await it('names every way an item id is written, with state and action index', async () => {
      const usages = findItemUsages(project, [])
      expect(usages.get('potion')!.map((u) => [u.via, u.stateIndex, u.actionIndex])).toStrictEqual([
        ['item-component', null, null],
        ['has-item', 0, null],
      ])
      expect(usages.get('berry')!.map((u) => u.via)).toStrictEqual(['hostile-drop'])
      expect(usages.get('coin')!.map((u) => u.via)).toStrictEqual(['inside'])
      expect(usages.get('key')!.map((u) => [u.via, u.stateIndex, u.actionIndex])).toStrictEqual([
        ['give-item', null, 0],
        ['has-item', 0, null],
      ])
      expect(usages.get('key')![0]).toMatchObject({
        mapId: null,
        placementId: null,
        owner: { kind: 'thing', id: 'chest' },
      })
    })

    await it('counts a take-item action as a usage', async () => {
      const taker = {
        entityLibrary: [
          {
            id: 'toll',
            name: 'Toll',
            components: [{ type: 'actions', actions: [{ id: 't', type: 'take-item', itemId: 'coin' }] }],
          },
        ],
      } as unknown as GameProjectData
      expect(
        findItemUsages(taker, [])
          .get('coin')!
          .map((u) => [u.via, u.actionIndex]),
      ).toStrictEqual([['take-item', 0]])
    })

    await it('counts an equip action as a usage', async () => {
      const smith = {
        entityLibrary: [
          {
            id: 'smith',
            name: 'Smith',
            components: [{ type: 'actions', actions: [{ id: 'e', type: 'equip', itemId: 'sword' }] }],
          },
        ],
      } as unknown as GameProjectData
      expect(
        findItemUsages(smith, [])
          .get('sword')!
          .map((u) => [u.via, u.actionIndex]),
      ).toStrictEqual([['equip', 0]])
    })

    await it('carries map and placement, nested ask answers and inline definitions', async () => {
      const usages = findItemUsages(project, [map])
      expect(usages.get('gem')).toStrictEqual([
        {
          itemId: 'gem',
          via: 'give-item',
          mapId: 'm',
          placementId: 'sign',
          owner: { kind: 'thing', id: 'chest' },
          stateIndex: null,
          actionIndex: 0,
        },
      ])
      expect(usages.get('berry')!.map((u) => [u.mapId, u.placementId, u.owner.id])).toStrictEqual([
        [null, null, 'chest'],
        ['m', 'foe', 'foe-def'],
      ])
    })

    await it('finds nothing for an item nothing names, and every item of the example', async () => {
      expect(findItemUsages(project, [map]).get('unused')).toBe(undefined)
      expect(findItemUsages(blankStarter as unknown as GameProjectData, []).size).toBe(0)
      const { project: harvest, maps } = wholeGame('harvest')
      const items = (harvest.items ?? []).map(({ id }) => id).sort()
      expect(items.length).toBeGreaterThan(10)
      expect([...findItemUsages(harvest, maps).keys()].sort()).toStrictEqual(items)
    })
  })
}
