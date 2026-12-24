import { describe, expect, it } from '@gjsify/unit'

import type { ActionData } from './ActionData.ts'
import { endBefore, routineEndsIn } from './action-ends.ts'
import type { RoutineDefinition } from './routines.ts'

const door: ActionData = { id: 'door', type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 }
const text: ActionData = { id: 'text', type: 'show-text', text: 'Where am I?' }
const call = (routineId: string): ActionData => ({ id: `call-${routineId}`, type: 'call-routine', routineId })
const either = (then: ActionData[], otherwise?: ActionData[]): ActionData => ({
  id: 'if',
  type: 'if',
  condition: { type: 'flag-is', flag: 'f', equals: true },
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block, never a function.
  then,
  otherwise,
})
const loop = (times: number, actions: ActionData[]): ActionData => ({ id: 'loop', type: 'repeat', times, actions })
const ask = (...answers: ActionData[][]): ActionData => ({
  id: 'ask',
  type: 'ask',
  prompt: '?',
  options: answers.map((actions, i) => ({ id: `o${i}`, label: 'x', actions })),
})
const routine = (id: string, ...actions: ActionData[]): RoutineDefinition => ({ id, name: id, actions })

/** Whether a text behind `step` is out of reach. */
const cutsOff = (step: ActionData, routines: RoutineDefinition[] = []) =>
  endBefore([step, text], 1, routineEndsIn(routines)) === step

export default async () => {
  await describe('endBefore', async () => {
    await it('knows the three steps that end a run, and leaves the ones before them alone', async () => {
      expect(cutsOff(door)).toBe(true)
      expect(cutsOff({ id: 's', type: 'stop' })).toBe(true)
      expect(cutsOff({ id: 'e', type: 'end-game' })).toBe(true)
      expect(cutsOff({ id: 'w', type: 'wait', ms: 1 })).toBe(false)
      // Without a map it is passed over.
      expect(cutsOff({ ...door, targetMapId: '' } as ActionData)).toBe(false)
      expect(endBefore([text, door], 1, () => false)).toBe(undefined)
    })

    await it('counts an "if" only when both ways end', async () => {
      expect(cutsOff(either([text, door], [door]))).toBe(true)
      expect(cutsOff(either([door]))).toBe(false)
      expect(cutsOff(either([door], [text]))).toBe(false)
    })

    await it('counts a repeat that runs at least once', async () => {
      expect(cutsOff(loop(2, [door]))).toBe(true)
      expect(cutsOff(loop(0, [door]))).toBe(false)
    })

    await it('counts a question only when every answer ends', async () => {
      expect(cutsOff(ask([door], [door]))).toBe(true)
      expect(cutsOff(ask([door], []))).toBe(false)
    })

    await it('looks into a routine, and into the ones that calls', async () => {
      expect(cutsOff(call('go'), [routine('go', door)])).toBe(true)
      expect(cutsOff(call('a'), [routine('a', call('go')), routine('go', door)])).toBe(true)
      expect(cutsOff(call('gone'))).toBe(false)
    })

    await it('is not certain about a routine the game may refuse to run', async () => {
      expect(cutsOff(call('asks'), [routine('asks', ask([], []), door)])).toBe(false)
      expect(cutsOff(call('a'), [routine('a', call('b'), text), routine('b', call('a'), door)])).toBe(false)
    })

    await it('looks into each routine once, however many paths lead there', async () => {
      const DEPTH = 60
      const twice = Array.from({ length: DEPTH }, (_unused, i) =>
        routine(`r${i}`, call(`r${i + 1}`), call(`r${i + 1}`)),
      )
      expect(cutsOff(call('r0'), [...twice, routine(`r${DEPTH}`, door)])).toBe(true)
      expect(cutsOff(call('r0'), [...twice, routine(`r${DEPTH}`, text)])).toBe(false)
    })
  })
}
