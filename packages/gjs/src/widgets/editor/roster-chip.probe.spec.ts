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

    await it('marks who is playing, each on their own disc', async () => {
      expect(probe.marksOnDiscs()).toStrictEqual([false, false])
      expect(probe.marksOnDiscs('mia')).toStrictEqual([true, false])
      expect(probe.marksOnDiscs('mia', 'tom')).toStrictEqual([true, true])
    })

    await it('shows who waits for the next run beside those who build, and alone', async () => {
      expect(probe.chipWithBen(0)).toStrictEqual(['Ben waits', 1])
      const [words, size] = probe.chipWithBen(2)
      expect([words.split('\n').at(-1), size]).toStrictEqual(['Ben waits', 3])
      expect(probe.chipWithBen(0, false)[1]).toBe(0)
      expect(probe.chipWithBen(0, false)[0]).not.toContain('Ben')
      expect([probe.drawsBen(0, true), probe.drawsBen(2, true), probe.drawsBen(2, false)]).toStrictEqual([
        true,
        true,
        false,
      ])
    })

    await it('says it to somebody who does not see the mark', async () => {
      expect(probe.chipWords(true) === probe.chipWords(false)).toBe(false)
      expect(probe.chipWords(true)).toContain('Mia')
    })
  })
}
