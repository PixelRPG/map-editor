import { describe, expect, it } from '@gjsify/unit'
import { initialSaveRecord } from '../components/game-save-state.component.ts'
import type { FlagData, FlagKind } from '../types/data/FlagData.ts'
import { renewFlagValues } from './renew-flags.ts'

const flag = (id: string, kind: FlagKind, initial: FlagData['initial']): FlagData => ({
  id,
  name: id,
  kind,
  initial,
  scope: 'game',
})

export default async () => {
  await describe('flags that are others now', async () => {
    await it('begin from their first value where nobody set them, and nothing that was set is lost', async () => {
      const before = [flag('untouched', 'number', 1), flag('set', 'number', 1), flag('deleted', 'yes-no', true)]
      const { world } = initialSaveRecord(before)
      world.flags.set = 7
      const now = [flag('untouched', 'number', 2), flag('set', 'number', 2), flag('new', 'text', 'x')]
      renewFlagValues(world, before, now)
      expect(world.flags).toStrictEqual({ untouched: 2, set: 7, deleted: true, new: 'x' })
    })

    await it('begin anew where they cannot hold what was set, also of one thing', async () => {
      const before = [flag('lit', 'number', 0)]
      const { world } = initialSaveRecord(before)
      world.flags.lit = 4
      world.things = { lamp: { lit: 2, state: 'x' }, stove: { lit: true } }
      renewFlagValues(world, before, [flag('lit', 'yes-no', false)])
      expect([world.flags, world.things]).toStrictEqual([
        { lit: false },
        { lamp: { state: 'x' }, stove: { lit: true } },
      ])
    })
  })
}
