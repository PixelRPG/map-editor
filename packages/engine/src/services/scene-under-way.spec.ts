/** Which lists can be brought to their end while nobody is there to answer. */

import { describe, expect, it } from '@gjsify/unit'
import { Entity, Scene } from 'excalibur'
import { type ActionFrame, ActionRunComponent } from '../components/action-run.component.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { canEndWithoutThem } from './scene-under-way.ts'

const FREE = { id: 'flag', type: 'set-flag', flag: 'f', value: true } as ActionData
const END = { id: 'end', type: 'end-game', text: '' } as ActionData
const call = (routineId: string) => ({ id: 'call', type: 'call-routine', routineId }) as ActionData
const repeat = (...actions: ActionData[]) => ({ id: 'again', type: 'repeat', times: 2, actions }) as ActionData
const either = (then: ActionData[], otherwise: ActionData[]) =>
  ({ id: 'if', type: 'if', condition: { type: 'flag-is', flag: 'f' }, then, otherwise }) as ActionData
/** `out`: what the answer does that means "never mind"; absent = there is none. */
const ask = (out?: ActionData[]) =>
  ({
    id: 'ask',
    type: 'ask',
    prompt: '?',
    ...(out && { cancelOptionId: 'no' }),
    options: [
      { id: 'yes', label: 'Yes', actions: [END] },
      { id: 'no', label: 'No', actions: out ?? [] },
    ],
  }) as ActionData

const frame = (actions: ActionData[], cursor = 0, more: Partial<ActionFrame> = {}): ActionFrame => ({
  actions,
  cursor,
  ...more,
})

/** `isWaiting`: for the step before the cursor of the innermost list. */
function canEnd(frames: ActionFrame[], isWaiting = false, routines: Record<string, ActionData[]> = {}): boolean {
  const scene = new Scene()
  const all = Object.entries(routines).map(([id, actions]) => ({ id, name: id, actions }) as RoutineDefinition)
  const run = new ActionRunComponent(frames, true, 'auto', 'me', all)
  if (isWaiting) run.pending = { kind: 'ack', token: 'any' }
  scene.world.add(new Entity([run]))
  return canEndWithoutThem(scene)
}

export default async () => {
  await describe('a list whose player is away', async () => {
    await it('can end when nothing in it is theirs to answer', async () => {
      expect(canEndWithoutThem(new Scene())).toBe(true)
      expect(canEnd([frame([FREE, ask([FREE]), repeat(FREE), either([FREE], [])])])).toBe(true)
    })

    await it('cannot with a question that has no way out, or one that leads to such a one', async () => {
      for (const actions of [[ask()], [ask([ask()])], [repeat(ask())], [either([], [ask()])], [END], [ask([END])]]) {
        expect(canEnd([frame(actions)])).toBe(false)
      }
    })

    await it('cannot while such a question is open, but can once it was answered', async () => {
      expect(canEnd([frame([ask(), FREE], 1)], true)).toBe(false)
      expect(canEnd([frame([ask(), FREE], 1)])).toBe(true)
      expect(canEnd([frame([ask(), FREE], 1), frame([FREE, FREE], 1)], true)).toBe(true)
    })

    await it('looks at what is still to come of every list, and at all of one that goes round again', async () => {
      expect(canEnd([frame([FREE, ask()], 1), frame([FREE])])).toBe(false)
      expect(canEnd([frame([ask(), FREE], 1, { repeatLeft: 0 })])).toBe(true)
      expect(canEnd([frame([ask(), FREE], 1, { repeatLeft: 1 })])).toBe(false)
    })

    await it('looks into the routines it calls, also into one that calls itself', async () => {
      expect(canEnd([frame([call('a')])], false, { a: [call('b')], b: [ask()] })).toBe(false)
      expect(canEnd([frame([call('a')])], false, { a: [FREE, call('a')] })).toBe(true)
      expect(canEnd([frame([call('gone')])])).toBe(true)
    })
  })
}
