/** What the fingers hold while the buttons of a game change under them. */
import { describe, expect, it } from '@gjsify/unit'
import { Scene } from 'excalibur'

import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { declareTouchVerbs } from './scene-touch.ts'

const ATTACK = { verb: 'attack', order: 0 } as const
const ACTION = { verb: 'action', order: 1 } as const
const AT = { x: 1, y: 1 }

export default async () => {
  await describe('the buttons on the screen when a rule goes off in a run', async () => {
    await it('leave the thumb on the stick, and let go of a button that is gone', async () => {
      const scene = new Scene()
      declareTouchVerbs(scene, [ACTION, ATTACK])
      const before = SessionState.get(scene, TouchControlsComponent)
      const stick = { pointerId: 1, origin: AT, knob: AT, from: AT, heldMs: 90, steers: true }
      const held = (['attack', 'action', 'pause'] as const).map((verb, at) => ({ pointerId: at + 2, verb, on: true }))
      Object.assign(before ?? {}, { stick, buttons: held, tapped: ['attack', 'pause'] })
      declareTouchVerbs(scene, [ACTION])
      const now = SessionState.get(scene, TouchControlsComponent)
      expect([before?.declared, now?.declared]).toStrictEqual([['attack', 'action'], ['action']])
      expect([now?.stick, now?.buttons, now?.tapped]).toStrictEqual([stick, held.slice(1), ['pause']])
    })
  })
}
