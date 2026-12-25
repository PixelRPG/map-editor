/** Opening a section of the Game page. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the Game page on a phone', async () => {
    const probe = isGjs ? await import('./game-view.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: opening Info raises no keyboard')
      return
    }

    await it('opens Info and Start without putting the cursor into a text', async () => {
      expect(probe.textFocusAfterOpening('about')).toBe(false)
      expect(probe.textFocusAfterOpening('start')).toBe(false)
    })

    await it('leads from the name on Info to where it is changed', async () => {
      expect(probe.sectionAfterNameTap()).toBe('start')
    })

    await it('keeps the switch under your finger when a friend turns on another rule', async () => {
      const seen = probe.flipWhileAFriendFlips('tasks', 'companion')
      expect(seen.stays).toBe(true)
      expect(seen.on).toBe(true)
      expect(seen.said).toBe(0)
      expect(seen.flips).toStrictEqual([['tasks', true]])
      expect(seen.open).toBe(false)
    })

    await it('asks about empty hearts only while there is fighting', async () => {
      expect(probe.heartsRowShows()).toStrictEqual([false, true, false])
    })

    await it('lays a visited routine over the page, each once, and leads back', async () => {
      const { open, back, stays } = probe.visitRoutines()
      expect(open).toStrictEqual(['a', 'ab', 'a', ''])
      expect(back).toStrictEqual(['b', 'a'])
      expect(stays).toBe(true)
    })
  })
}
