/** "Animation" on the page of a thing. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the animation of a thing', async () => {
    const probe = isGjs ? await import('./animation-picker-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: chooses an animation')
      return
    }

    await it('is chosen by a moving picture and a word, not typed', async () => {
      const thing = await probe.openAnimatedThing('walk-down')
      const before = thing.says()
      const list = await thing.list()
      thing.choose('ring')
      const after = thing.says()
      thing.close()
      expect([before, after]).toStrictEqual(['Walk down', 'ring'])
      expect(list).toStrictEqual([
        ['No animation', ''],
        ['ring', ''],
        ['Walk down', ''],
      ])
      expect(thing.written).toStrictEqual([{ type: 'visual', spriteSetId: 'bell', spriteId: 0, animationId: 'ring' }])
    })

    await it('can be taken away', async () => {
      const thing = await probe.openAnimatedThing('ring')
      await thing.list()
      const before = thing.picture()
      thing.choose('No animation')
      await until(() => thing.picture() !== before)
      // At first it says only the name of the set.
      await until(thing.isRead)
      const after = thing.picture()
      thing.close()
      expect([before, after]).toStrictEqual(['Bell · number 1', 'Bell · number 0'])
      expect(thing.written).toStrictEqual([{ type: 'visual', spriteSetId: 'bell', spriteId: 0 }])
    })

    await it('keeps the own name of an older game, and says that the pictures lack it', async () => {
      const thing = await probe.openAnimatedThing('flap')
      const says = thing.says()
      const list = await thing.list()
      thing.close()
      expect(says).toBe('flap\nThese pictures do not have it')
      expect(list.at(-1)).toStrictEqual(['flap', 'These pictures do not have it'])
      expect(thing.written).toStrictEqual([])
    })

    await it('is no question where the pictures do not move', async () => {
      const thing = await probe.openAnimatedThing(undefined, false)
      const says = thing.says()
      thing.close()
      expect(says).toBe(null)
    })
  })
}
