import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GLib; a node build stubs `gi://` and must never evaluate it. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const later = (ms: number) =>
  new Promise<void>((resolve) => {
    // Behind everything that is due by then.
    GLib.timeout_add(GLib.PRIORITY_LOW, ms, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })

export default async () => {
  await describe('reading what a run remembers', async () => {
    if (!isGjs) {
      await it.skip('needs GJS: once for a burst')
      return
    }
    const { LiveRefresh } = await import('./live-refresh.ts')

    await it('is done once for a burst, not at once, and once more after a tick', async () => {
      let reads = 0
      const live = new LiveRefresh(() => reads++)
      for (let i = 0; i < 3; i++) live.schedule()
      expect(reads).toBe(0)
      await later(300)
      expect(reads).toBe(2)
      live.schedule()
      await later(300)
      expect(reads).toBe(4)
    })

    await it('waits for the tick after the last change', async () => {
      let reads = 0
      const live = new LiveRefresh(() => reads++)
      live.afterTick()
      live.afterTick()
      expect(reads).toBe(0)
      await later(300)
      expect(reads).toBe(1)
    })

    await it('does not come any more once the window went', async () => {
      let reads = 0
      const live = new LiveRefresh(() => reads++)
      live.afterTick()
      live.stop()
      await later(300)
      expect(reads).toBe(0)
    })
  })
}
