import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityDefinition, MapData } from '@pixelrpg/engine'

import { buildGameCheckup } from './game-checkup.model.ts'
import { isMeantSo, type LeftToDo, leftToDo, meantSoKey } from './left-to-do.ts'

const thing = (id: string, category: string, ...components: ComponentData[]): EntityDefinition => ({
  id,
  name: id,
  components: [{ type: 'visual' }, { type: 'movement', tilesPerSec: 3 }, ...components],
  editorData: { category },
})
const person = (id: string, ...more: ComponentData[]) =>
  thing(id, 'npc', { type: 'trigger', on: 'action-button' }, ...more)
const map = (id: string, ...defIds: string[]) =>
  ({ id, name: id, objectPlacements: defIds.map((defId, i) => ({ id: `${i}`, defId })) }) as unknown as MapData

const NOTHING = { items: [], sounds: [], routines: [], flags: [] }
const found = (left: readonly LeftToDo[]) => left.map(({ kind, id }) => `${kind} ${id}`)

export default async () => {
  await describe('what is left to do', async () => {
    await it('knows people who say and do nothing, and nobody else', async () => {
      const entityLibrary = [
        person('hero'),
        person('mute', { type: 'dialogue', lines: [''] }, { type: 'npc-route', behavior: 'still' }),
        person('talks', { type: 'dialogue', lines: ['Hi'] }),
        person('walks', { type: 'npc-route', behavior: 'wander' }),
        person('sells', { type: 'shop', stock: [] }),
        person('acts', { type: 'actions', actions: [{ id: 'a', type: 'wait', ms: 1 }] }),
        thing('tree', 'object'),
      ]
      const project = { entityLibrary, playerActorId: 'hero' }
      expect(found(leftToDo({ ...NOTHING, project, maps: [] }))).toStrictEqual(['mute-person mute'])
      // Whom a second player plays need not say anything either.
      expect(found(leftToDo({ ...NOTHING, project: { ...project, moreHeroes: ['mute'] }, maps: [] }))).toStrictEqual([])
      // The Checkup has a hint of its own about somebody on a map who has a place for words and none in it.
      expect(found(leftToDo({ ...NOTHING, project, maps: [map('m', 'mute')] }))).toStrictEqual([])
    })

    await it('knows maps nothing stands on, but not the only one of a new game', async () => {
      const project = { entityLibrary: [] }
      expect(found(leftToDo({ ...NOTHING, project, maps: [map('a')] }))).toStrictEqual([])
      expect(found(leftToDo({ ...NOTHING, project, maps: [map('a', 'x'), map('b')] }))).toStrictEqual(['empty-map b'])
    })

    await it('knows items, sounds, scenes and flags nobody uses', async () => {
      const all = (id: string) => [
        { id, name: id, usages: [], isListed: true },
        { id: `${id} in use`, name: id, usages: [1], isListed: true },
      ]
      const lists = { items: all('i'), sounds: all('s'), routines: all('r'), flags: all('f') }
      expect(found(leftToDo({ ...lists, project: {}, maps: [] }))).toStrictEqual([
        'item i',
        'sound s',
        'scene r',
        'flag f',
      ])
    })
  })

  await describe('the Checkup of what is left to do', async () => {
    const left = ['b', 'c'].map(
      (id): LeftToDo => ({ kind: 'item', id, name: id, link: { action: 'win.edit-item', target: id } }),
    )
    const rows = (isMeant: (one: LeftToDo) => boolean) =>
      buildGameCheckup({
        playerActorId: 'hero',
        startMapId: 'm',
        maps: [{ id: 'm' }],
        left,
        isMeantSo: isMeant,
      }).map(({ id, severity, left: those = [] }) => [id, severity, those.map((one) => one.id).join('')])

    await it('is quiet, below "Ready to play", which stays', async () => {
      expect(rows(() => false)).toStrictEqual([
        ['ready', 'ready', ''],
        ['left:item', 'note', 'bc'],
      ])
    })

    await it('keeps what is meant to be so in a row of its own', async () => {
      const properties = { [meantSoKey(left[0])]: true }
      expect(rows((one) => isMeantSo(properties, one))).toStrictEqual([
        ['ready', 'ready', ''],
        ['left:item', 'note', 'c'],
        ['left:meant-so', 'note', 'b'],
      ])
      expect(isMeantSo({ [meantSoKey(left[0])]: 'yes' }, left[0])).toBe(false)
      expect(isMeantSo(undefined, left[0])).toBe(false)
    })
  })
}
