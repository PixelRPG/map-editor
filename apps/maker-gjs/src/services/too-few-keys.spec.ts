import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { ENTITY_TEMPLATES } from './entity-templates.ts'
import { tooFewKeys } from './too-few-keys.ts'

type Thing = { id: string; name: string; components: object[]; states?: object[] }

/** A chest, a gate or a door as "New thing" makes it, with the key in it. */
function made(id: string, templateId: string): Thing {
  const template = ENTITY_TEMPLATES.find((one) => one.id === templateId)
  const { components, states } = JSON.parse(
    JSON.stringify(template).replaceAll('"itemId":""', '"itemId":"key"'),
  ) as Thing
  return { id, name: id, components, states }
}
const FLAGS = ENTITY_TEMPLATES.flatMap(({ flags = [] }) => flags)
const hand = { type: 'trigger', on: 'action-button' }
const does = (...actions: object[]) => ({ type: 'actions', actions })
const gives = { id: 'g', type: 'give-item', itemId: 'key' }

const GATE = made('Gate', 'lock')
const CHEST = made('Chest', 'chest')
const KEY = made('Key', 'item')

/** What is found in a game with one map that holds these things of the Library, by name. */
function found(library: Thing[], onMap: string[], more: object = {}, change: (maps: MapData[]) => void = () => {}) {
  const objectPlacements = onMap.map((defId, i) => ({ id: `${defId}${i}`, defId, tileX: i, tileY: 0 }))
  const maps = [{ id: 'm', name: 'Cellar', objectPlacements }] as unknown as MapData[]
  change(maps)
  const project = {
    entityLibrary: library,
    items: [{ id: 'key', name: 'Golden key' }],
    flags: FLAGS,
    maps: maps.map(({ id }) => ({ id })),
    ...more,
  } as unknown as GameProjectData
  return tooFewKeys({ project, maps, characterIds: [] })
}
const short = (...game: Parameters<typeof found>) =>
  found(...game).map(({ itemName, count, gates }) => `${count} ${itemName} for ${gates.length}`)

export default async () => {
  await describe('gates that use up more keys than there are', async () => {
    await it('names them all, with the way to the question of each', async () => {
      const [row, ...others] = found([GATE, CHEST], ['Chest', 'Gate', 'Gate'])
      expect(others).toStrictEqual([])
      expect([row.itemName, row.count]).toStrictEqual(['Golden key', 1])
      expect(row.gates.map(({ link }) => link)).toStrictEqual(
        ['Gate1', 'Gate2'].map((id) => ({
          action: 'win.focus-placement',
          target: ['m', id],
          row: { kind: 'step', place: { path: [], action: 'a-if' } },
        })),
      )
    })

    await it('counts every key that lies about, is in a chest or is given once', async () => {
      const Uncle = { id: 'Uncle', name: 'Uncle', components: [hand, does({ ...gives, once: true })] }
      const all = [GATE, CHEST, KEY, Uncle]
      expect(short(all, ['Gate', 'Gate', 'Gate', 'Chest', 'Key'])).toStrictEqual(['2 Golden key for 3'])
      expect(short(all, ['Gate', 'Gate', 'Gate', 'Chest', 'Key', 'Uncle'])).toStrictEqual([])
      const two = JSON.parse(JSON.stringify(CHEST).replace('"qty":1', '"qty":2'))
      expect(short([GATE, two], ['Gate', 'Gate', 'Chest'])).toStrictEqual([])
    })

    await it('has nothing to say about one gate, one key for each, or none at all', async () => {
      expect(short([GATE, CHEST], ['Gate', 'Chest'])).toStrictEqual([])
      expect(short([GATE, CHEST], ['Gate', 'Gate', 'Chest', 'Chest'])).toStrictEqual([])
      expect(short([GATE], ['Gate', 'Gate'])).toStrictEqual([])
    })

    await it('counts the one in a pot that breaks once', async () => {
      const Pot = { id: 'Pot', name: 'Pot', components: [{ type: 'carriable', breaks: true, dropItemId: 'key' }] }
      expect(short([GATE, Pot], ['Gate', 'Gate', 'Pot'])).toStrictEqual(['1 Golden key for 2'])
      expect(short([GATE, Pot], ['Gate', 'Gate', 'Pot', 'Pot'])).toStrictEqual([])
    })

    await it('leaves a key alone that can be had again and again', async () => {
      const ways: object[][] = [
        [hand, does(gives)],
        [hand, does({ id: 'r', type: 'repeat', times: 3, actions: [{ ...gives, once: false }] })],
        [hand, { type: 'shop', stock: [{ itemId: 'key', price: 5 }] }],
        [{ type: 'hostile', dropItemId: 'key' }],
      ]
      for (const components of ways) {
        const Who = { id: 'Who', name: 'Who', components }
        expect(short([GATE, KEY, Who], ['Gate', 'Gate', 'Key', 'Who'])).toStrictEqual([])
      }
      const actions = [gives]
      expect(
        short([GATE, KEY], ['Gate', 'Gate', 'Key'], { routines: [{ id: 'r', name: 'R', actions }] }),
      ).toStrictEqual([])
      const items = [{ id: 'key', name: 'Key', use: { actions } }]
      expect(short([GATE, KEY], ['Gate', 'Gate', 'Key'], { items })).toStrictEqual([])
    })

    await it('leaves a gate alone that keeps no key, or opens in another way as well', async () => {
      const other = (change: (gate: string) => string) => ({ ...JSON.parse(change(JSON.stringify(GATE))), id: 'Other' })
      const onMap = ['Gate', 'Other', 'Key']
      expect(short([GATE, KEY, other((gate) => gate)], onMap)).toStrictEqual(['1 Golden key for 2'])
      const changes: ((gate: string) => string)[] = [
        (gate) => gate.replace('"take-item"', '"give-item"'),
        // Opened by a step of its own that asks for nothing.
        (gate) =>
          gate.replace('"otherwise":[', '"otherwise":[{"id":"z","type":"set-flag","flag":"gate-open","value":true},'),
        (gate) => gate.replace('"otherwise":[', '"otherwise":[{"id":"z","type":"go-away","target":"this"},'),
        (gate) =>
          gate.replace(
            /"condition":\{[^}]*\}/,
            '"condition":{"type":"any","of":[{"type":"has-item","itemId":"key"},{"flag":"day"}]}',
          ),
      ]
      for (const change of changes) expect(short([GATE, KEY, other(change)], onMap)).toStrictEqual([])
      // Somebody else takes it away.
      const away = { id: 'a', type: 'go-away', target: 'placement', targetPlacementId: 'Gate0' }
      const Smith = { id: 'Smith', name: 'Smith', components: [hand, does(away)] }
      expect(short([GATE, KEY, Smith], ['Gate', 'Gate', 'Key', 'Smith'])).toStrictEqual([])
      // Both remember the same: one key opens both.
      const flags = FLAGS.map((flag) => ({ ...flag, scope: 'game' }))
      expect(short([GATE, KEY], ['Gate', 'Gate', 'Key'], { flags })).toStrictEqual([])
    })

    await it('knows a locked door that stays open, too', async () => {
      const text = JSON.stringify(GATE).replace(
        /"condition":\{[^}]*\}/,
        '"condition":{"type":"any","of":[{"type":"has-item","itemId":"key"},{"type":"flag-is","flag":"gate-open","equals":true}]}',
      )
      const Door = { ...JSON.parse(text.replace('"type":"take-item"', '"type":"take-item","once":true')), id: 'Door' }
      expect(short([Door, KEY], ['Door', 'Door', 'Key'])).toStrictEqual(['1 Golden key for 2'])
    })

    await it('says nothing where it is not certain', async () => {
      const Dancer = { id: 'Dancer', name: 'Dancer', components: [hand, does({ id: 'd', type: 'dance' })] }
      expect(short([GATE, KEY, Dancer], ['Gate', 'Gate', 'Key', 'Dancer'])).toStrictEqual([])
      expect(short([GATE, KEY], ['Gate', 'Gate', 'Key'], { maps: [{ id: 'm' }, { id: 'not open' }] })).toStrictEqual([])
    })
  })
}
