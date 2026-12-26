import { describe, expect, it } from '@gjsify/unit'

import { onEndSignal } from './end-signals.ts'

export default async () => {
  await describe('onEndSignal', async () => {
    await it('ends once, and leaves a signal that came alone after that', async () => {
      const handlers = new Map<number, () => boolean>()
      let ended = 0
      onEndSignal(
        (_priority, signal, handler) => handlers.set(signal, handler).size,
        () => ended++,
      )
      expect([...handlers.keys()]).toStrictEqual([1, 2, 15])

      // GLib takes a handler out that does not answer `true`, and the next SIGTERM ends the process.
      expect(handlers.get(15)?.()).toBe(false)
      expect(handlers.get(1)?.()).toBe(false)
      expect(ended).toBe(1)
    })

    await it('does nothing on a system without such signals', async () => {
      let ended = 0
      onEndSignal(undefined, () => ended++)
      expect(ended).toBe(0)
    })
  })
}
