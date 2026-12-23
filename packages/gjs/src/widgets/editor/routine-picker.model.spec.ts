import { describe, expect, it } from '@gjsify/unit'

import { existingRoutineId, type RoutineChoice, RoutineProblem, routineProblem } from './routine-picker.model.ts'

const open = { depth: 0, questions: true }
const answer = { depth: 1, questions: false }

const greet: RoutineChoice = { value: 'greet', label: 'Greeting', runs: ['greet'] }
const inn: RoutineChoice = { value: 'inn', label: 'Inn', mayAsk: true, runs: ['inn', 'greet'] }

export default async () => {
  await describe('routine-picker.model', async () => {
    await it('refuses a question only where none may be asked', async () => {
      expect(routineProblem(inn, open, null)).toBe(null)
      expect(routineProblem(inn, answer, null)).toBe(RoutineProblem.Asks)
      expect(routineProblem(greet, answer, null)).toBe(null)
    })

    await it('refuses a routine that would come back to the list it is called from', async () => {
      expect(routineProblem(greet, open, 'greet')).toBe(RoutineProblem.RunsItself)
      expect(routineProblem(inn, open, 'greet')).toBe(RoutineProblem.RunsItself)
      expect(routineProblem(greet, open, 'inn')).toBe(null)
      // The worse of the two is said: running itself is refused everywhere.
      expect(routineProblem(inn, answer, 'greet')).toBe(RoutineProblem.RunsItself)
    })

    await it('finds a routine by its name, whatever the case', async () => {
      expect(existingRoutineId(' greeting ', [greet, inn])).toBe('greet')
      expect(existingRoutineId('Greet', [greet])).toBe(null)
      expect(existingRoutineId(' ', [greet])).toBe(null)
    })
  })
}
