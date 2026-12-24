/** When a scene has something left that a skip would spare the player. */

import { describe, expect, it } from '@gjsify/unit'

import { ActionRunComponent } from '../components/action-run.component.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { hasTimeAhead } from './skip-offer.ts'

const text: ActionData = { id: 't', type: 'show-text', text: 'Hello' }
const wait: ActionData = { id: 'w', type: 'wait', ms: 500 }
const sfx: ActionData = { id: 's', type: 'play-sfx', sound: 'ding' }
const flag: ActionData = { id: 'f', type: 'set-flag', flag: 'seen', value: true }
const stop: ActionData = { id: 'e', type: 'stop' }
const door: ActionData = { id: 'd', type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 }
const bag: ActionData = { id: 'b', type: 'open-bag' }
const ask: ActionData = { id: 'a', type: 'ask', prompt: '?', options: [{ id: 'y', label: 'Y', actions: [text] }] }
const walk = (waits?: boolean): ActionData => ({
  id: 'm',
  type: 'move-route',
  target: 'player',
  steps: [{ kind: 'walk', dir: 'up', tiles: 1 }],
  ...(waits === undefined ? {} : { wait: waits }),
})
const look: ActionData = { id: 'c', type: 'camera-look-at', target: 'player' }
const either = (then: ActionData[], otherwise?: ActionData[]): ActionData => ({
  id: 'i',
  type: 'if',
  condition: { flag: 'seen' },
  then,
  ...(otherwise ? { otherwise } : {}),
})
const call = (routineId: string): ActionData => ({ id: 'r', type: 'call-routine', routineId })

/** What is ahead of a list whose first step is the one going on. */
function ahead(actions: ActionData[], routines: RoutineDefinition[] = [], repeatLeft = 0): boolean {
  const frames = [{ actions, cursor: 1, repeatLeft }]
  return hasTimeAhead(new ActionRunComponent(frames, true, 'action-button', 'me', routines))
}

export default async () => {
  await describe('skip offer — what is still ahead', async () => {
    await it('finds nothing after the only text of a sign, whatever it sets or plays', async () => {
      expect(ahead([text])).toBe(false)
      expect(ahead([text, flag, sfx])).toBe(false)
      expect(ahead([text, { ...wait, ms: 0 } as ActionData, walk(false)])).toBe(false)
    })

    await it('finds a text, a wait, a walk and a camera look', async () => {
      for (const step of [text, wait, walk(), look]) expect(ahead([text, flag, step])).toBe(true)
    })

    await it('does not look past a question, a door or a stop', async () => {
      for (const end of [ask, bag, door, stop]) expect(ahead([text, end, text, wait])).toBe(false)
      expect(ahead([text, wait, ask])).toBe(true)
    })

    await it('looks past a teleport nobody picked a map for, as the run does', async () => {
      expect(ahead([text, { ...door, targetMapId: '' } as ActionData, text])).toBe(true)
    })

    await it('counts either branch, and stops only where both do', async () => {
      expect(ahead([text, either([text])])).toBe(true)
      expect(ahead([text, either([flag], [wait])])).toBe(true)
      expect(ahead([text, either([stop]), text])).toBe(true)
      expect(ahead([text, either([stop], [door]), text])).toBe(false)
    })

    await it('reads into a repeat, and into the turns a running one has left', async () => {
      expect(ahead([text, { id: 'x', type: 'repeat', times: 2, actions: [wait] }])).toBe(true)
      expect(ahead([text, { id: 'x', type: 'repeat', times: 0, actions: [wait] }])).toBe(false)
      expect(ahead([text, flag], [], 1)).toBe(true)
      expect(ahead([text, flag], [], 0)).toBe(false)
    })

    await it('reads into a routine, once if it calls itself', async () => {
      const routines: RoutineDefinition[] = [
        { id: 'greet', name: 'Greet', actions: [flag, text] },
        { id: 'ring', name: 'Ring', actions: [flag, call('ring')] },
      ]
      expect(ahead([text, call('greet')], routines)).toBe(true)
      expect(ahead([text, call('ring')], routines)).toBe(false)
      expect(ahead([text, call('gone')], routines)).toBe(false)
    })

    await it('goes on with the list around a block', async () => {
      const frames = [
        { actions: [either([text]), wait], cursor: 1 },
        { actions: [text], cursor: 1 },
      ]
      expect(hasTimeAhead(new ActionRunComponent(frames, true, 'action-button', 'me'))).toBe(true)
    })
  })
}
