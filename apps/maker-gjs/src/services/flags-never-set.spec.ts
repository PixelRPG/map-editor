import { describe, expect, it } from '@gjsify/unit'
import type { Condition, FlagData, GameProjectData, MapData } from '@pixelrpg/engine'

import { flagsNeverSet } from './flags-never-set.ts'
import { buildGameCheckup } from './game-checkup.model.ts'

const UP: Condition = { flag: 'up' }
const does = (...list: object[]) => ({ type: 'actions', actions: list.map((one, i) => ({ id: `s${i}`, ...one })) })
// biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block, never a function.
const asks = (condition: Condition) => does({ type: 'if', condition, then: [] })
const sets = (value: unknown, flag = 'up') => does({ type: 'set-flag', flag, value })
const FLAGS = [
  { id: 'up', name: 'Bridge is up', kind: 'yes-no', scope: 'game', initial: false },
  { id: 'count', name: 'Pumpkins', kind: 'number', scope: 'game', initial: 0 },
] as FlagData[]

/** Who waits in vain in a game with these things on its map. */
function missing(things: Record<string, object[]>, { project = {}, states = [] as object[] } = {}) {
  const objectPlacements = Object.entries(things).map(([id, components]) => ({
    id,
    inline: { id, name: id, components, states },
    tileX: 0,
    tileY: 0,
  }))
  const maps = [{ id: 'yard', name: 'Yard', columns: 9, rows: 9, objectPlacements }] as unknown as MapData[]
  const data = { maps: [{ id: 'yard' }], entityLibrary: [], flags: FLAGS, ...project } as unknown as GameProjectData
  return flagsNeverSet({ project: data, maps, characterIds: [] })
}
const found = (...game: Parameters<typeof missing>) =>
  missing(...game).map(({ flagName, asker }) => `${asker.ownerName}: ${flagName}`)

export default async () => {
  await describe('flags somebody waits for and no step sets', async () => {
    await it('are named with a question, a state and somebody who is only there then', async () => {
      const states = [{ id: 'z', when: UP, components: [] }]
      expect(found({ owl: [asks(UP)] })).toStrictEqual(['owl: Bridge is up'])
      expect(found({ owl: [] }, { states })).toStrictEqual(['owl: Bridge is up'])
      expect(found({ owl: [{ type: 'presence', when: UP }] })).toStrictEqual(['owl: Bridge is up'])
      const [{ asker }] = missing({ owl: [] }, { states })
      expect(asker.link?.row).toStrictEqual({ kind: 'state', state: 'z' })
    })

    await it('are none once anybody sets them, wherever that is', async () => {
      expect(found({ owl: [asks(UP)], lever: [sets(true)] })).toStrictEqual([])
      const use = { actions: sets(true).actions }
      expect(found({ owl: [asks(UP)] }, { project: { items: [{ id: 'horn', name: 'Horn', use }] } })).toStrictEqual([])
      const count: Condition = { type: 'counter', flag: 'count', op: '≥', value: 3 }
      const counts = does({ type: 'change-counter', flag: 'count', amount: 1 })
      expect(found({ owl: [asks(count)] })).toStrictEqual(['owl: Pumpkins'])
      expect(found({ owl: [asks(count)], pumpkin: [counts] })).toStrictEqual([])
      // It stays what it is from the start.
      expect(found({ owl: [asks(UP)], lever: [sets(false)] })).toStrictEqual(['owl: Bridge is up'])
    })

    await it('are also those that change, but never to what is asked for', async () => {
      const weather = { id: 'weather', name: 'Weather', kind: 'text', scope: 'game', initial: 'sun' }
      const project = { flags: [...FLAGS, weather] }
      const snow: Condition = { type: 'flag-is', flag: 'weather', equals: 'snow' }
      const five: Condition = { type: 'counter', flag: 'count', op: '≥', value: 5 }
      const rains = [sets('rain', 'weather')]
      expect(missing({ owl: [asks(snow)], cloud: rains }, { project })).toMatchObject([
        { flagName: 'Weather', isChanged: true },
      ])
      expect(found({ owl: [asks({ ...snow, equals: 'rain' })], cloud: rains }, { project })).toStrictEqual([])
      expect(found({ owl: [asks({ type: 'not', of: snow })], cloud: rains }, { project })).toStrictEqual([])
      expect(found({ owl: [asks(five)], heap: [sets(3, 'count')] })).toStrictEqual(['owl: Pumpkins'])
      expect(found({ owl: [asks(five)], heap: [sets(7, 'count')] })).toStrictEqual([])
      // Whoever counts may get there.
      const adds = does({ type: 'change-counter', flag: 'count', amount: 1 })
      expect(found({ owl: [asks(five)], heap: [sets(3, 'count')], pumpkin: [adds] })).toStrictEqual([])
    })

    await it('leaves alone what can come true all the same, and what is not certain', async () => {
      expect(found({ owl: [asks({ flag: 'up', equals: false })] })).toStrictEqual([])
      expect(found({ owl: [asks({ type: 'not', of: UP })] })).toStrictEqual([])
      expect(found({ owl: [asks({ type: 'any', of: [UP, { flag: 'up', equals: false }] })] })).toStrictEqual([])
      expect(found({ owl: [asks({ flag: 'gone' })] })).toStrictEqual([])
      const project = { maps: [{ id: 'yard' }, { id: 'broken' }] }
      expect(found({ owl: [asks(UP)] }, { project })).toStrictEqual([])
    })

    await it('are one hint in the Checkup, without whoever another row tells of', async () => {
      const waiting = missing({ gate: [asks(UP)], owl: [asks(UP)] })
      const [gate, owl] = waiting.map(({ asker }) => asker)
      const rows = (more: object = {}) =>
        buildGameCheckup({ flagsNeverSet: waiting, ...more }).filter(({ id }) => id === 'waits-in-vain')
      const fact = { kind: 'waits-in-vain', owner: gate, flagName: 'Bridge is up', isChanged: false, others: 1 }
      expect(rows()).toStrictEqual([
        { id: 'waits-in-vain', fact, severity: 'hint', link: gate.link, places: [gate, owl] },
      ])
      const waits = { asker: gate, waitsFor: 'flag', name: 'Bridge is up', giver: 'nobody' }
      const shut = {
        id: 'stays-shut',
        fact: { kind: 'stays-shut', name: 'gate', mapName: 'Yard', waits },
        severity: 'hint',
        link: { ...gate.link, row: { kind: 'presence' } },
      }
      expect(rows({ noEnd: { shut } }).map(({ link }) => link)).toStrictEqual([owl.link])
    })
  })
}
