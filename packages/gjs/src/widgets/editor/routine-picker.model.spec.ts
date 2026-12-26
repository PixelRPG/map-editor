import { describe, expect, it } from '@gjsify/unit'

import { existingRoutineId, type RoutineChoice, runsItself } from './routine-picker.model.ts'

const greet: RoutineChoice = { value: 'greet', label: 'Greeting', runs: ['greet'] }
const inn: RoutineChoice = { value: 'inn', label: 'Inn', runs: ['inn', 'greet'] }

export default async () => {
  await describe('routine-picker.model', async () => {
    await it('refuses a routine that would come back to the list it is called from', async () => {
      expect(runsItself(greet, 'greet')).toBe(true)
      expect(runsItself(inn, 'greet')).toBe(true)
      expect(runsItself(greet, 'inn')).toBe(false)
      expect(runsItself(inn, null)).toBe(false)
    })

    await it('finds a routine by its name, whatever the case', async () => {
      expect(existingRoutineId(' greeting ', [greet, inn])).toBe('greet')
      expect(existingRoutineId('Greet', [greet])).toBe(null)
      expect(existingRoutineId(' ', [greet])).toBe(null)
    })
  })
}
