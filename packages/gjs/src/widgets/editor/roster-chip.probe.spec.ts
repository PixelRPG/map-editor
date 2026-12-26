import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate it. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the friends on the chip', async () => {
    const probe = isGjs ? await import('./roster-chip.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: who plays has a mark')
      return
    }

    await it('marks who is playing, also under the disc of the next', async () => {
      expect(probe.marksOnDiscs()).toStrictEqual([false, false])
      expect(probe.marksOnDiscs('mia')).toStrictEqual([true, false])
      expect(probe.marksOnDiscs('mia', 'tom')).toStrictEqual([true, true])
    })

    await it('says it to somebody who does not see the mark', async () => {
      expect(probe.chipWords(true) === probe.chipWords(false)).toBe(false)
      expect(probe.chipWords(true)).toContain('Mia')
    })
  })
}
