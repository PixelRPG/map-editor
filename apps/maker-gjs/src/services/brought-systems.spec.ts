import { describe, expect, it } from '@gjsify/unit'

import { BroughtSystems } from './brought-systems.ts'

/** A game with Friends off, and the switch that an action with a friend in it turns on. */
function rig() {
  const on = new Set<string>()
  const state = { uses: 0 }
  const brought = new BroughtSystems({
    isOn: (id) => on.has(id),
    set: (id, isOn) => void (isOn ? on.add(id) : on.delete(id)),
    isUsed: () => state.uses > 0,
  })
  const use = (uses: number) => {
    state.uses = uses
    brought.refresh()
  }
  const bring = () => {
    on.add('friends')
    brought.bring('friends')
  }
  return { on, brought, use, bring, isOn: () => on.has('friends') }
}

export default async () => {
  await describe('a part of the game that came with an action', async () => {
    await it('goes with the last action that needs it, and comes back with its Undo', async () => {
      const { use, bring, isOn } = rig()
      bring()
      use(2)
      use(1)
      expect(isOn()).toBe(true)
      use(0)
      expect(isOn()).toBe(false)
      use(1)
      expect(isOn()).toBe(true)
    })

    await it('stays while the action is not stored yet', async () => {
      const { use, bring, isOn } = rig()
      bring()
      use(0)
      expect(isOn()).toBe(true)
    })

    await it('belongs to whoever switched it by hand', async () => {
      const { on, use, bring, isOn } = rig()
      bring()
      use(1)
      on.delete('friends')
      use(1)
      on.add('friends')
      use(0)
      expect(isOn()).toBe(true)
    })

    await it('is not touched when it was on before, or in another project', async () => {
      const { on, brought, use, bring, isOn } = rig()
      on.add('friends')
      use(1)
      use(0)
      expect(isOn()).toBe(true)
      bring()
      use(1)
      brought.clear()
      use(0)
      expect(isOn()).toBe(true)
    })
  })
}
