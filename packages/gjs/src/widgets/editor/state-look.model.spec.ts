import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityState } from '@pixelrpg/engine'

import { lookOf, withStateLook } from './state-look.model.ts'

const picture = (spriteId: number): ComponentData => ({ type: 'visual', spriteSetId: 'garden', spriteId })
const STEPS: ComponentData = { type: 'actions', actions: [] }
const FREE: ComponentData = { type: 'collision', blocking: false }

export default async () => {
  await describe('what a thing looks like in a state', async () => {
    const states = (...open: ComponentData[]): EntityState[] => [
      { id: 'empty', components: [picture(1)] },
      { id: 'open', when: { flag: 'opened', equals: true }, components: open },
    ]

    await it('is changed in that state alone, and beside what it does then', async () => {
      const next = withStateLook(states(STEPS, picture(2), FREE), 'open', picture(3))
      expect(next).toStrictEqual(states(STEPS, picture(3), FREE))
      expect(withStateLook(states(STEPS, FREE), 'open', picture(3))).toStrictEqual(states(picture(3), STEPS, FREE))
    })

    await it('is as usual again without a picture of its own', async () => {
      const next = withStateLook(states(picture(2), FREE), 'open', null)
      expect(next).toStrictEqual(states(FREE))
      expect(lookOf(next[1])).toBe(null)
    })

    await it('leaves a state that has none just as it is', async () => {
      const [, open] = states(STEPS, FREE)
      expect(withStateLook([open], 'open', null)[0]).toBe(open)
      expect(withStateLook([open], 'gone', picture(3))[0]).toBe(open)
    })
  })
}
