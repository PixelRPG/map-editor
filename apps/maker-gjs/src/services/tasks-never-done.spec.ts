import { describe, expect, it } from '@gjsify/unit'
import type { ActionData, Condition, GameProjectData, MapData } from '@pixelrpg/engine'

import { tasksNeverDone } from './tasks-never-done.ts'

const TASKS = { gameSystems: { tasks: { enabled: true } } }
const actions = (...list: object[]) => ({ type: 'actions', actions: list as ActionData[] })
const setFlag = (value: unknown) => ({ id: 's', type: 'set-flag', flag: 'found', value })

/** The ids of the tasks nothing finishes, in a game whose one task is done when `doneWhen`. */
function found(doneWhen: Condition, project: object = {}, maps: object[] = []) {
  const data = {
    ...TASKS,
    flags: [
      { id: 'found', name: 'Found', kind: 'yes-no', initial: false },
      { id: 'shells', name: 'Shells', kind: 'number', initial: 0 },
    ],
    items: [{ id: 'crown', name: 'Crown' }],
    tasks: [{ id: 'look', title: { en: 'Find the crown' }, doneWhen }],
    ...project,
  } as unknown as GameProjectData
  return tasksNeverDone({ project: data, maps: maps as MapData[], characterIds: [] })
}

const onMap = (...components: object[]) => [
  { id: 'town', objectPlacements: [{ id: 'p', inline: { id: 'x', name: 'X', components } }] },
]
const FLAG: Condition = { type: 'flag-is', flag: 'found' }
const CROWN: Condition = { type: 'has-item', itemId: 'crown' }
const NEVER = [{ taskId: 'look', title: 'Find the crown' }]
/** The same task, held up by the crown alone. */
const NO_CROWN = [{ ...NEVER[0], itemNobodyGives: 'Crown' }]

export default async () => {
  await describe('tasks nothing ever ticks off', async () => {
    await it('names a task whose flag nobody sets, or sets to something else', async () => {
      expect(found(FLAG)).toStrictEqual(NEVER)
      expect(found(FLAG, {}, onMap(actions(setFlag(false))))).toStrictEqual(NEVER)
    })

    await it('is silent once a step sets it, however deep', async () => {
      const deep = { id: 'r', type: 'repeat', times: 2, actions: [setFlag(true)] }
      expect(found(FLAG, {}, onMap(actions(deep)))).toStrictEqual([])
      const routines = [{ id: 'r', name: 'R', actions: [setFlag(true)] }]
      const call = { id: 'c', type: 'call-routine', routineId: 'r' }
      expect(found(FLAG, { routines }, onMap(actions(call)))).toStrictEqual([])
      expect(found(FLAG, { routines })).toStrictEqual(NEVER)
    })

    await it('names an item nobody has to give, and knows every way to get one', async () => {
      expect(found(CROWN)).toStrictEqual(NO_CROWN)
      expect(found(CROWN, {}, onMap(actions({ id: 't', type: 'take-item', itemId: 'crown' })))).toStrictEqual(NO_CROWN)
      for (const source of [
        { type: 'item', itemId: 'crown' },
        { type: 'hostile', dropItemId: 'crown' },
        { type: 'shop', stock: [{ itemId: 'crown' }] },
        actions({ id: 'g', type: 'give-item', itemId: 'crown' }),
      ]) {
        expect(found(CROWN, {}, onMap(source))).toStrictEqual([])
      }
    })

    await it('does not count who stands on no map, unless one did not open', async () => {
      const entityLibrary = [{ id: 'inga', name: 'Inga', components: [{ type: 'item', itemId: 'crown' }] }]
      expect(found(CROWN, { entityLibrary })).toStrictEqual(NO_CROWN)
      expect(found(CROWN, { entityLibrary, maps: [{ id: 'broken' }] })).toStrictEqual([])
      expect(found(CROWN, { entityLibrary, playerActorId: 'inga' })).toStrictEqual([])
      const placed = [{ id: 'town', objectPlacements: [{ id: 'p', defId: 'inga' }] }]
      expect(found(CROWN, { entityLibrary }, placed)).toStrictEqual([])
    })

    await it('takes a counter that moves for one that gets there', async () => {
      const three: Condition = { type: 'counter', flag: 'shells', op: '≥', value: 3 }
      expect(found(three)).toStrictEqual(NEVER)
      expect(
        found(three, {}, onMap(actions({ id: 'c', type: 'change-counter', flag: 'shells', amount: 1 }))),
      ).toStrictEqual([])
    })

    await it('needs all of "all", one of "any", and nothing for "not"', async () => {
      const gives = onMap({ type: 'item', itemId: 'crown' })
      expect(found({ type: 'all', of: [CROWN, FLAG] }, {}, gives)).toStrictEqual(NEVER)
      expect(found({ type: 'any', of: [CROWN, FLAG] }, {}, gives)).toStrictEqual([])
      expect(found({ type: 'not', of: FLAG })).toStrictEqual([])
    })

    await it('names somebody nobody brings along, and knows every way to be brought', async () => {
      const ann: Condition = { type: 'comes-along', entityId: 'x' }
      const join = (more: object) => actions({ id: 'j', type: 'friend-join', ...more })
      expect(found(ann, {}, onMap())).toStrictEqual(NEVER)
      expect(found(ann, {}, onMap(join({ target: 'placement', targetPlacementId: 'q' })))).toStrictEqual(NEVER)
      expect(found(ann, {}, onMap(join({ target: 'placement', targetPlacementId: 'p' })))).toStrictEqual([])
      expect(found(ann, {}, onMap(join({ target: 'this' })))).toStrictEqual([])
      const routines = [{ id: 'r', name: 'R', actions: join({ target: 'this' }).actions }]
      const call = { id: 'c', type: 'call-routine', routineId: 'r' }
      expect(found(ann, { routines }, onMap(actions(call)))).toStrictEqual([])
      expect(found({ ...ann, equals: false }, {}, onMap())).toStrictEqual([])
    })

    await it('names a talk with somebody who has nothing to say, or is nowhere', async () => {
      const talk: Condition = { type: 'talked-to', entityId: 'x' }
      const says = { type: 'dialogue', lines: ['Hello'] }
      expect(found(talk, {}, onMap())).toStrictEqual(NEVER)
      expect(found(talk, {}, onMap(says))).toStrictEqual([])
      const entityLibrary = [{ id: 'x', name: 'X', components: [says] }]
      expect(found(talk, { entityLibrary } as never)).toStrictEqual(NEVER)
    })

    await it('names a task that waits for one of those', async () => {
      const after = (taskId: string): Condition => ({ type: 'task-done', taskId })
      const tasks = [
        { id: 'look', title: 'Look', doneWhen: after('first') },
        { id: 'first', title: 'First', doneWhen: FLAG },
        { id: 'free', title: 'Free', doneWhen: { ...after('look'), equals: false } },
        { id: 'lost', title: 'Lost', doneWhen: after('gone') },
      ]
      expect(found(FLAG, { tasks }).map(({ taskId }) => taskId)).toStrictEqual(['look', 'first'])
      expect(found(FLAG, { tasks }, onMap(actions(setFlag(true))))).toStrictEqual([])
    })

    await it('names tasks that wait for each other or for themselves, and whoever waits for those', async () => {
      const after = (taskId: string) => ({ type: 'task-done', taskId }) as const
      const task = (id: string, doneWhen: Condition) => ({ id, title: id, doneWhen })
      const ring = [task('a', after('b')), task('b', after('a')), task('self', after('self')), task('last', after('a'))]
      const ids = (tasks: object[]) => found(FLAG, { tasks }, onMap(actions(setFlag(true)))).map(({ taskId }) => taskId)
      expect(ids(ring)).toStrictEqual(['a', 'b', 'self', 'last'])
      // The other way out of the ring opens all but the one that waits for itself.
      const wayOut = task('b', { type: 'any', of: [after('a'), { type: 'flag-is', flag: 'found' }] })
      expect(ids(ring.map((one) => (one.id === 'b' ? wayOut : one)))).toStrictEqual(['self'])
    })

    await it('leaves what is gone to its own row, and says nothing while tasks are off', async () => {
      expect(found({ type: 'flag-is', flag: 'gone' })).toStrictEqual([])
      expect(found({ type: 'has-item', itemId: '' })).toStrictEqual([])
      expect(found({ type: 'comes-along', entityId: 'gone' })).toStrictEqual([])
      expect(found(FLAG, { gameSystems: { tasks: { enabled: false } } })).toStrictEqual([])
    })
  })
}
