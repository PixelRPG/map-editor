import type { RoutineDefinition } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { type RoutineStore, removeRoutineWithUndo } from './routines-edit.ts'

const rest: RoutineDefinition = { id: 'rest', name: 'Rest', actions: [] }

export default async () => {
  await describe('removeRoutineWithUndo', async () => {
    await it('reports the removal and Undo puts the routine back', async () => {
      let list = [rest]
      const store: RoutineStore = {
        routines: () => list,
        upsertRoutine: (routine) => {
          list = [...list, routine]
          return { routine, previous: null }
        },
        removeRoutine: (id) => {
          const previous = list.find((r) => r.id === id)
          if (!previous) return { removed: false, reason: 'unknown' }
          list = list.filter((r) => r !== previous)
          return { removed: true, previous }
        },
      }
      const reports: { name: string; undo: () => void }[] = []
      const host = { reportRoutineRemoved: (name: string, undo: () => void) => void reports.push({ name, undo }) }
      expect(removeRoutineWithUndo(store, host, 'gone').removed).toBe(false)
      expect(reports.length).toBe(0)
      removeRoutineWithUndo(store, host, 'rest')
      expect(list).toStrictEqual([])
      expect(reports[0].name).toBe('Rest')
      reports[0].undo()
      expect(list).toStrictEqual([rest])
    })
  })
}
