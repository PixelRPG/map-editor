/** Three read a record of a game: its file, who builds along and who plays along. They have to agree. */

import { describe, expect, it } from '@gjsify/unit'
import { setUnreadAside, unreadEntriesOf } from '../../format/unread-entries.ts'
import { projectWordIn } from '../../play-line/game-words.ts'
import type { GameProjectData } from '../../types/data/index.ts'
import {
  applyEntityUpsert,
  applyFlagUpsert,
  applyItemUpsert,
  applyRoutineUpsert,
  applyTaskOrder,
  applyTaskUpsert,
  ENTITY_UPSERT_KIND,
  FLAG_UPSERT_KIND,
  ITEM_UPSERT_KIND,
  ROUTINE_UPSERT_KIND,
  TASK_ORDER_KIND,
  TASK_UPSERT_KIND,
} from '../project-operations.ts'

const EMPTY = {
  version: '1',
  id: 'p',
  name: 'P',
  startup: { initialMapId: 'a' },
  maps: [{ id: 'a', name: 'A', path: 'maps/a.json', type: 'map' }],
  spriteSets: [],
}
const game = (more: object = {}) => structuredClone({ ...EMPTY, ...more }) as unknown as GameProjectData

const inRun = (kind: string, payload: object): boolean => projectWordIn({ edits: [{ kind, payload }] }) !== null

const FLAG = { id: 'f', name: 'Rain', kind: 'yes-no', initial: true, scope: 'game' }
const PEAR = { id: 'pear', name: 'Pear', kind: 'key' }
const ROUTINE = { id: 'r', name: 'Dance', actions: [] }
const TASK = { id: 't', title: 'Find Ann', doneWhen: { type: 'flag-is', flag: 'f' } }
const ANN = { id: 'ann', name: 'Ann', components: [{ type: 'collision' }] }

const NOTHING = [null, undefined, 3, 'x', [], {}]

/** Of every list: its name in the file, its edit, and records that are fine and that are not. */
const LISTS = [
  {
    list: 'flags',
    kind: FLAG_UPSERT_KIND,
    field: 'flag',
    apply: applyFlagUpsert,
    good: [FLAG, { ...FLAG, ofTomorrow: 1 }],
    bad: [
      { ...FLAG, id: '../f' },
      { ...FLAG, name: ' ' },
      { ...FLAG, initial: 'yes' },
      { ...FLAG, scope: 'moon' },
    ],
  },
  {
    list: 'items',
    kind: ITEM_UPSERT_KIND,
    field: 'item',
    apply: applyItemUpsert,
    good: [PEAR, { ...PEAR, name: { en: 'Pear', de: 'Birne' }, price: 0 }, { ...PEAR, ofTomorrow: 1 }],
    bad: [
      { ...PEAR, id: 5 },
      { ...PEAR, kind: 'fruit' },
      { ...PEAR, price: -1 },
      { ...PEAR, icon: {} },
    ],
  },
  {
    list: 'routines',
    kind: ROUTINE_UPSERT_KIND,
    field: 'routine',
    apply: applyRoutineUpsert,
    good: [ROUTINE, { ...ROUTINE, note: 'at noon' }],
    bad: [
      { ...ROUTINE, name: '' },
      { ...ROUTINE, actions: 'x' },
      { ...ROUTINE, note: 4 },
    ],
  },
  {
    list: 'tasks',
    kind: TASK_UPSERT_KIND,
    field: 'task',
    apply: applyTaskUpsert,
    good: [TASK, { ...TASK, note: 'by the well' }],
    bad: [
      { ...TASK, title: 5 },
      { ...TASK, doneWhen: { type: 'made-up' } },
      { ...TASK, showWhen: 'x' },
    ],
  },
] as const

const inFile = (list: string, record: unknown): boolean => {
  const data = game({ [list]: [record] })
  setUnreadAside(data)
  return unreadEntriesOf(data).length === 0
}

/** Who takes an entity: its file, who builds along, who plays along. */
const whoTakes = (entity: unknown) => ({
  file: inFile('entityLibrary', entity),
  building: applyEntityUpsert(game(), entity as never) !== null,
  run: inRun(ENTITY_UPSERT_KIND, { entity }),
})

export default async () => {
  await describe('a record of the game, from another device', async () => {
    for (const { list, kind, field, apply, good, bad } of LISTS) {
      await it(`takes of the ${list} what the file takes, to build and to play along`, async () => {
        const who = (record: unknown) => [
          inFile(list, record),
          apply(game(), record as never) !== null,
          inRun(kind, { [field]: record }),
        ]
        for (const record of good) expect(who(record)).toStrictEqual([true, true, true])
        for (const record of [...bad, ...NOTHING]) expect(who(record)).toStrictEqual([false, false, false])
      })
    }

    await it('takes a person with a component of a newer app everywhere, and loses nothing of them', async () => {
      const newer = { ...ANN, components: [...ANN.components, { type: 'made-up', n: 1 }] }
      for (const entity of [ANN, newer]) {
        expect(whoTakes(entity)).toStrictEqual({ file: true, building: true, run: true })
      }
      const data = game({ entityLibrary: [ANN] })
      applyEntityUpsert(data, newer as never, ANN as never)
      expect(data.entityLibrary as unknown).toStrictEqual([newer])
    })

    await it('keeps a person with a fault for who builds along, and builds no body out of them in a run', async () => {
      const faulty = [
        { ...ANN, components: [{ type: 'shop', stock: 'x' }] },
        { ...ANN, components: [{ type: 'made-up' }, { type: 'shop', stock: 'x' }] },
      ]
      for (const entity of faulty) {
        expect(whoTakes(entity)).toStrictEqual({ file: false, building: true, run: false })
      }
      const shapeless = [
        { ...ANN, id: 7 },
        { ...ANN, components: 'x' },
        { ...ANN, editorData: 'x' },
        { ...ANN, states: [{ components: [] }] },
      ]
      for (const entity of [...NOTHING, ...shapeless]) {
        expect(whoTakes(entity)).toStrictEqual({ file: false, building: false, run: false })
      }
    })

    await it('takes the same order of the tasks to build and to play along', async () => {
      const both = (taskIds: unknown) => [
        applyTaskOrder(game({ tasks: [TASK, { ...TASK, id: 'u' }] }), taskIds),
        inRun(TASK_ORDER_KIND, { taskIds }),
      ]
      expect(both(['u', 't'])).toStrictEqual([true, true])
      for (const order of ['ut', null, ['u', null], ['u', '../t'], { 0: 'u' }]) {
        expect(both(order)).toStrictEqual([false, false])
      }
    })
  })
}
