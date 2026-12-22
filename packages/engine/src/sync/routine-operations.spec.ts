import { describe, expect, it } from '@gjsify/unit'

import type { GameProjectData, RoutineDefinition } from '../types/index.ts'
import { classifyOp } from './op-category.ts'
import {
  applyRoutineRemove,
  applyRoutineUpsert,
  createRoutineRemoveOp,
  createRoutineUpsertOp,
  isProjectOp,
} from './project-operations.ts'

const rest: RoutineDefinition = { id: 'rest', name: 'Rest', actions: [{ id: 'a1', type: 'heal', amount: 'full' }] }

function project(routines?: RoutineDefinition[]): GameProjectData {
  return { id: 'p', name: 'P', routines } as unknown as GameProjectData
}

export default async () => {
  await describe('routine.upsert / routine.remove', async () => {
    await it('build project ops recognised and classified as project', async () => {
      const up = createRoutineUpsertOp({ peerId: 'p1', seq: 1, routine: rest })
      const rm = createRoutineRemoveOp({ peerId: 'p1', seq: 2, routineId: rest.id })
      expect(up.kind).toBe('__project/routine.upsert')
      expect(rm.kind).toBe('__project/routine.remove')
      expect(isProjectOp(up)).toBe(true)
      expect(classifyOp(rm)).toBe('project')
    })

    await it('upsert creates and replaces by id over a JSON wire, and applied twice changes nothing', async () => {
      const data = project()
      const wire = JSON.parse(JSON.stringify(createRoutineUpsertOp({ peerId: 'p', seq: 1, routine: rest }))) as {
        payload: { routine: unknown }
      }
      applyRoutineUpsert(data, wire.payload.routine)
      applyRoutineUpsert(data, wire.payload.routine)
      expect(data.routines).toStrictEqual([rest])
      applyRoutineUpsert(data, { ...rest, name: 'Sleep' })
      expect(data.routines).toStrictEqual([{ ...rest, name: 'Sleep' }])
    })

    await it('a peer sending a malformed definition changes nothing', async () => {
      const data = project([rest])
      for (const bad of [null, 'x', { ...rest, id: 'No Good' }, { ...rest, name: ' ' }, { ...rest, actions: [{}] }]) {
        expect(applyRoutineUpsert(data, bad)).toBe(null)
      }
      expect(data.routines).toStrictEqual([rest])
    })

    await it('remove drops by id, applied twice is a no-op, unknown id is false', async () => {
      const data = project([rest])
      expect(applyRoutineRemove(data, 'rest')).toBe(true)
      expect(applyRoutineRemove(data, 'rest')).toBe(false)
      expect(data.routines).toStrictEqual([])
      expect(applyRoutineRemove(project(), 'rest')).toBe(false)
    })
  })
}
