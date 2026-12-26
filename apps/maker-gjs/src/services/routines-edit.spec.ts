import type { RoutineDefinition } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { DeletedParts } from './deleted-parts.ts'
import { type RoutineStore, removeRoutineWithUndo, saveRoutine } from './routines-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

const rest: RoutineDefinition = { id: 'rest', name: 'Rest', actions: [] }

export default async () => {
  await describe('removeRoutineWithUndo', async () => {
    await it('reports the removal and Undo puts the routine back', async () => {
      let list = [rest]
      const store: RoutineStore = {
        deleted: new DeletedParts(),
        routines: () => list,
        upsertRoutine: (routine) => {
          list = [...list, routine]
          return { routine, previous: null }
        },
        removeRoutine: (id) => {
          const previous = list.find((r) => r.id === id)
          if (!previous) return { removed: false, reason: 'unknown' }
          if (id === 'used') return { removed: false, reason: 'in-use', usage: [{}, {}] as never }
          list = list.filter((r) => r !== previous)
          return { removed: true, previous }
        },
      }
      const reports: { name: string; offer: UndoOffer }[] = []
      const refusals: string[] = []
      const host = {
        reportRoutineRemoved: (name: string, offer: UndoOffer) => void reports.push({ name, offer }),
        reportRoutineInUse: (name: string, count: number) => void refusals.push(`${name} ${count}`),
      }
      expect(removeRoutineWithUndo(store, host, 'gone').removed).toBe(false)
      expect(reports.length).toBe(0)
      removeRoutineWithUndo(store, host, 'rest')
      expect(list).toStrictEqual([])
      expect(reports[0].name).toBe('Rest')
      reports[0].offer.undo()
      expect(list).toStrictEqual([rest])
      list = [{ id: 'used', name: 'Busy', actions: [] }]
      expect(removeRoutineWithUndo(store, host, 'used').removed).toBe(false)
      expect(refusals).toStrictEqual(['Busy 2'])
      expect(reports.length).toBe(1)
    })
  })

  await describe('saveRoutine', async () => {
    await it('stores an edit, and never brings a routine back', async () => {
      const written: string[] = []
      const store: RoutineStore = {
        deleted: new DeletedParts(),
        routines: () => [rest],
        upsertRoutine: (routine) => {
          written.push(routine.name)
          return { routine, previous: rest }
        },
        removeRoutine: () => ({ removed: false, reason: 'unknown' }),
      }
      saveRoutine(store, { ...rest, name: 'Sleep' })
      expect(saveRoutine(store, { id: 'gone', name: 'Ghost', actions: [] })).toBe(null)
      expect(written).toStrictEqual(['Sleep'])
    })
  })
}
