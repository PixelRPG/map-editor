import { describe, expect, it } from '@gjsify/unit'
import { PickupToasts } from './pickup-toasts.ts'

function rig() {
  const shown: string[] = []
  const queue: Array<() => void> = []
  const toasts = new PickupToasts(
    (id, qty, held) => shown.push(`${id}×${qty}${held ? ' held' : ''}`),
    (flush) => queue.push(flush),
  )
  return {
    toasts,
    shown,
    run: () => {
      for (const f of queue.splice(0)) f()
    },
  }
}

export default () => {
  describe('PickupToasts', () => {
    it('waits one turn so a pickup that equipped itself says so in ONE toast', () => {
      const { toasts, shown, run } = rig()
      toasts.picked('sword', 1)
      toasts.heldNow('sword')
      expect(shown.length).toBe(0)
      run()
      expect(shown).toStrictEqual(['sword×1 held'])
    })

    it('a plain pickup, and a second sword that waits in the bag, are plain toasts', () => {
      const { toasts, shown, run } = rig()
      toasts.picked('potion', 2)
      toasts.picked('sword-2', 1)
      run()
      expect(shown).toStrictEqual(['potion×2', 'sword-2×1'])
    })

    it('forgets what it held once shown', () => {
      const { toasts, shown, run } = rig()
      toasts.picked('sword', 1)
      toasts.heldNow('sword')
      run()
      toasts.picked('sword', 1)
      run()
      expect(shown).toStrictEqual(['sword×1 held', 'sword×1'])
    })
  })
}
