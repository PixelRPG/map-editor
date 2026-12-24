import { describe, expect, it } from '@gjsify/unit'

import { newTaskId } from '../types/data/TaskData.ts'
import type { GameProjectData, TaskData } from '../types/index.ts'
import { classifyOp } from './op-category.ts'
import {
  applyTaskOrder,
  applyTaskRemove,
  applyTaskUpsert,
  createTaskOrderOp,
  createTaskRemoveOp,
  createTaskUpsertOp,
  isProjectOp,
} from './project-operations.ts'

const rest: TaskData = { id: 'rest', title: 'Rest', doneWhen: { type: 'flag-is', flag: 'rested' } }

function project(tasks?: TaskData[]): GameProjectData {
  return { id: 'p', name: 'P', tasks } as unknown as GameProjectData
}

export default async () => {
  const ids = (data: GameProjectData) => data.tasks?.map(({ id }) => id)
  const three = () => project(['a', 'b', 'c'].map((id) => ({ ...rest, id })))

  await describe('task.order', async () => {
    await it('sorts over a JSON wire, and applied twice changes nothing', async () => {
      const op = createTaskOrderOp({ peerId: 'p', seq: 1, taskIds: ['c', 'a', 'b'] })
      expect(op.kind).toBe('__project/task.order')
      expect(classifyOp(op)).toBe('project')
      const data = three()
      const wire = JSON.parse(JSON.stringify(op)) as typeof op
      expect(applyTaskOrder(data, wire.payload.taskIds)).toBe(true)
      expect(applyTaskOrder(data, wire.payload.taskIds)).toBe(false)
      expect(ids(data)).toStrictEqual(['c', 'a', 'b'])
    })

    await it('keeps a task the sender does not know yet behind the named ones', async () => {
      const data = three()
      applyTaskOrder(data, ['gone', 'b', 'a'])
      expect(ids(data)).toStrictEqual(['b', 'a', 'c'])
    })

    await it('ignores what is no list of ids', async () => {
      const data = three()
      for (const bad of [null, 'c', ['c', 1], ['No Good'], { 0: 'c' }]) expect(applyTaskOrder(data, bad)).toBe(false)
      expect(ids(data)).toStrictEqual(['a', 'b', 'c'])
      expect(applyTaskOrder(project(), ['a'])).toBe(false)
    })
  })

  await describe('newTaskId', async () => {
    await it('avoids the ids of tasks and of the flags deleted tasks left behind', async () => {
      const first = newTaskId([], [], 'Find the lantern')
      expect(newTaskId([{ id: first }], [], 'Find the lantern')).toBe(`${first}-2`)
      expect(newTaskId([], [{ id: `${first}-done` }], 'Find the lantern')).toBe(`${first}-2`)
      expect(newTaskId([], [], '   ').startsWith('task')).toBe(true)
    })
  })

  await describe('task.upsert / task.remove', async () => {
    await it('build project ops recognised and classified as project', async () => {
      const up = createTaskUpsertOp({ peerId: 'p1', seq: 1, task: rest })
      const rm = createTaskRemoveOp({ peerId: 'p1', seq: 2, taskId: rest.id })
      expect(up.kind).toBe('__project/task.upsert')
      expect(rm.kind).toBe('__project/task.remove')
      expect(isProjectOp(up)).toBe(true)
      expect(classifyOp(rm)).toBe('project')
    })

    await it('upsert creates and replaces by id over a JSON wire, and applied twice changes nothing', async () => {
      const data = project()
      const wire = JSON.parse(JSON.stringify(createTaskUpsertOp({ peerId: 'p', seq: 1, task: rest }))) as {
        payload: { task: unknown }
      }
      applyTaskUpsert(data, wire.payload.task)
      applyTaskUpsert(data, wire.payload.task)
      expect(data.tasks).toStrictEqual([rest])
      applyTaskUpsert(data, { ...rest, title: 'Sleep' })
      expect(data.tasks).toStrictEqual([{ ...rest, title: 'Sleep' }])
    })

    await it('a peer sending a malformed definition changes nothing', async () => {
      const data = project([rest])
      for (const bad of [null, 'x', { ...rest, id: 'No Good' }, { ...rest, title: ' ' }, { ...rest, doneWhen: {} }]) {
        expect(applyTaskUpsert(data, bad)).toBe(null)
      }
      expect(data.tasks).toStrictEqual([rest])
    })

    await it('two people who edit two tasks keep both edits, whichever arrives first', async () => {
      const home: TaskData = { ...rest, id: 'home', title: 'Go home' }
      const [mine, theirs] = [project([rest, home]), project([rest, home])]
      const edits = [
        { ...rest, title: 'Sleep' },
        { ...home, title: 'Run home' },
      ]
      for (const edit of edits) applyTaskUpsert(mine, edit)
      for (const edit of [...edits].reverse()) applyTaskUpsert(theirs, edit)
      expect(mine.tasks).toStrictEqual(edits)
      expect(theirs.tasks).toStrictEqual(edits)
    })

    await it('remove drops by id, applied twice is a no-op, unknown id is false', async () => {
      const data = project([rest])
      expect(applyTaskRemove(data, 'rest')).toBe(true)
      expect(applyTaskRemove(data, 'rest')).toBe(false)
      expect(data.tasks).toStrictEqual([])
      expect(applyTaskRemove(project(), 'rest')).toBe(false)
    })
  })
}
