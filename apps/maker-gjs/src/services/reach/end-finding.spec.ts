import { describe, expect, it } from '@gjsify/unit'
import type { ConditionLeaf, GameProjectData, MapData } from '@pixelrpg/engine'

import { buildGameCheckup, type GameCheckupInput } from '../game-checkup.model.ts'
import type { UsagePlace } from '../usage-owner.model.ts'
import type { EndAnswer } from './can-be-finished.ts'
import { endFinding } from './end-finding.ts'

const at = (placementId: string): UsagePlace => ({
  mapId: 'one',
  placementId,
  owner: { kind: 'thing', id: placementId },
})
const project = {
  entityLibrary: ['gate', 'chest', 'dragon'].map((id) => ({ id, name: id.toUpperCase(), components: [] })),
  items: [{ id: 'key', name: 'Old key', kind: 'key' }],
  flags: [{ id: 'f', name: 'Bridge is up', initial: false }],
} as unknown as GameProjectData
const maps = [
  { id: 'one', name: 'Meadow', objectPlacements: ['gate', 'chest', 'dragon'].map((id) => ({ id, defId: id })) },
  { id: 'two', name: 'Island' },
] as unknown as MapData[]
const found = (reason: EndAnswer) => endFinding(reason, { project, maps, characterIds: [] })
const rows = (reason: EndAnswer, more: GameCheckupInput = {}) => {
  const all = buildGameCheckup({ playerActorId: 'h', startMapId: 'one', maps, ...more, noEnd: found(reason) })
  return all.map(({ id }) => id)
}
const key: ConditionLeaf = { type: 'has-item', itemId: 'key' }
const waits = { why: 'waits', leaf: key, asker: at('gate'), row: { kind: 'state', state: 'open' } } as const

export default async () => {
  await describe('the row for a game nobody can finish', async () => {
    await it('is not there for one somebody can', async () => {
      expect(found(null)).toBe(null)
      const ready = buildGameCheckup({ playerActorId: 'h', startMapId: 'one', maps: [maps[0]], noEnd: null })
      expect(ready.map(({ id }) => id)).toStrictEqual(['ready'])
    })

    await it('is a note below the rest for a game without an end, and leaves it ready to play', async () => {
      const none = { why: 'none-yet', shut: null } as const
      expect(found(none)?.row.severity).toBe('note')
      const connected = { maps: [maps[0]] }
      expect(rows(none, connected)).toStrictEqual(['ready', 'no-end-yet'])
      expect(rows(none)).toStrictEqual(['map-unreachable:two', 'no-end-yet'])
    })

    await it('names a gate of such a game that never opens, and leads to it', async () => {
      const shut = { gate: at('gate'), waits: { ...waits, giver: 'behind', givenAt: at('chest') } } as const
      const finding = found({ why: 'none-yet', shut })
      expect(finding?.shut?.severity).toBe('hint')
      expect(finding?.shut?.link).toStrictEqual({
        action: 'win.focus-placement',
        target: ['one', 'gate'],
        row: waits.row,
      })
      expect(finding?.shut?.places?.map(({ ownerName }) => ownerName)).toStrictEqual(['GATE', 'CHEST'])
      const { fact } = finding?.shut ?? {}
      expect(fact?.kind === 'stays-shut' && [fact.name, fact.waits.name, fact.waits.giverName]).toStrictEqual([
        'GATE',
        'Old key',
        'CHEST',
      ])
      expect(rows({ why: 'none-yet', shut })).toStrictEqual(['stays-shut', 'map-unreachable:two', 'no-end-yet'])
    })

    await it('names such a gate in a game somebody can finish, only as a hint', async () => {
      const finding = found({ why: 'side-gate', shut: { gate: at('gate'), waits: { ...waits, giver: 'nobody' } } })
      expect(finding?.row).toBe(undefined)
      expect(finding?.shut?.severity).toBe('hint')
      const { fact } = finding?.shut ?? {}
      expect(fact?.kind === 'stays-shut' && [fact.name, fact.mapName]).toStrictEqual(['GATE', 'Meadow'])
      const all = buildGameCheckup({ playerActorId: 'h', startMapId: 'one', maps: [maps[0]], noEnd: finding })
      expect(all.map(({ id }) => id)).toStrictEqual(['stays-shut'])
    })

    await it('says of somebody with a step to another place that they never take the hero there', async () => {
      const shut = { gate: at('gate'), isByStep: true, waits: { ...waits, giver: 'nobody' } } as const
      expect(rows({ why: 'none-yet', shut })).toStrictEqual(['takes-nowhere', 'map-unreachable:two', 'no-end-yet'])
      expect(found({ why: 'none-yet', shut })?.shut?.severity).toBe('hint')
    })

    await it('is a problem that leads to the wall, or to the map without a way in', async () => {
      const wall = found({ why: 'wall', place: at('dragon') })?.row
      expect(wall?.severity).toBe('problem')
      expect(wall?.link).toStrictEqual({ action: 'win.focus-placement', target: ['one', 'dragon'] })
      expect(wall?.fact).toStrictEqual({ kind: 'no-end', why: 'wall', name: 'DRAGON', mapName: 'Meadow' })
      const door = found({ why: 'wall', place: at('gate'), endMapId: 'two' })?.row.fact
      expect(door).toStrictEqual({ kind: 'no-end', why: 'door', name: 'GATE', mapName: 'Meadow', endMapName: 'Island' })
      const way = found({ why: 'no-way', endMapId: 'two', lastMapId: 'one' })?.row
      expect(way?.fact).toStrictEqual({ kind: 'no-end', why: 'no-way', endMapName: 'Island', lastMapName: 'Meadow' })
      expect(way?.link).toStrictEqual({ action: 'win.show-in-world', target: 'two' })
    })

    await it('names the gate and the key, and leads to both where both are on a map', async () => {
      const nobody = found({ ...waits, giver: 'nobody' })?.row
      expect(nobody?.link).toStrictEqual({ action: 'win.focus-placement', target: ['one', 'gate'], row: waits.row })
      expect(nobody?.places).toBe(undefined)
      expect(nobody?.fact.kind === 'no-end' && nobody.fact.why === 'waits' && nobody.fact.name).toBe('Old key')
      const behind = found({ ...waits, giver: 'behind', givenAt: at('chest') })?.row
      expect(behind?.places?.map(({ ownerName }) => ownerName)).toStrictEqual(['GATE', 'CHEST'])
      const flagged = found({ ...waits, leaf: { flag: 'f' }, giver: 'nobody' })?.row.fact
      expect(flagged?.kind === 'no-end' && flagged.why === 'waits' && flagged.name).toBe('Bridge is up')
    })

    await it('says the question and the answer in their words', async () => {
      const ask = {
        id: 'q',
        type: 'ask',
        prompt: 'May I?',
        options: [{ id: 'yes', label: { en: 'Yes', de: 'Ja' }, actions: [] }],
      }
      const asks = { id: 'dragon', name: 'DRAGON', components: [{ type: 'actions', actions: [ask] }] }
      const leaf = { type: 'answered', askedBy: { kind: 'thing', id: 'dragon' }, askId: 'q', optionId: 'yes' } as const
      const game = { ...project, entityLibrary: [asks] } as unknown as GameProjectData
      const fact = endFinding({ ...waits, leaf, giver: 'nobody' }, { project: game, maps, characterIds: [] })?.row.fact
      if (fact?.kind !== 'no-end' || fact.why !== 'waits') throw new Error('another row')
      expect([fact.waitsFor, fact.name, fact.answer]).toStrictEqual(['answered', 'May I?', 'Yes'])
    })

    await it('stands for the other rows about the same place, item or map, and for no more', async () => {
      const walledIn = ['gate', 'dragon'].map((id) => ({
        mapId: 'one',
        placementId: id,
        name: id,
        walled: 'around' as const,
      }))
      const asker = { ownerKind: 'thing', ownerName: 'GATE', mapName: 'Meadow', link: null } as const
      const itemsNobodyGives = ['Old key', 'Plum'].map((itemName) => ({ itemName, askers: [asker] }))
      const more = { walledIn, itemsNobodyGives }
      const others = ['walled-in:around', 'item-nobody-gives:Old key', 'item-nobody-gives:Plum', 'map-unreachable:two']
      const without = (gone: string) => ['no-end', ...others.filter((id) => id !== gone)]
      expect(rows({ ...waits, giver: 'nobody' }, more)).toStrictEqual(without('item-nobody-gives:Old key'))
      expect(rows({ why: 'no-way', endMapId: 'two', lastMapId: 'one' }, more)).toStrictEqual(
        without('map-unreachable:two'),
      )
      const one = { ...more, walledIn: walledIn.slice(1) }
      expect(rows({ why: 'wall', place: at('dragon') }, one)).toStrictEqual(without('walled-in:around'))
    })
  })
}
