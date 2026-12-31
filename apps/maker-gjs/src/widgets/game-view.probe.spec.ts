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

    await it('is not led through all its sections by Tab', async () => {
      expect(probe.tabPassesSections()).toBe(true)
    })

    await it('leads from the name on Info to where it is changed', async () => {
      expect(probe.sectionAfterNameTap()).toBe('start')
    })

    await it('says the new name on Info as soon as the game has it', async () => {
      expect(probe.nameOnAboutAfterRename('Dragon Cave')).toStrictEqual(['Dragon Cave', 'Dragon Cave'])
    })

    await it('keeps the switch under your finger when a friend turns on another rule', async () => {
      const seen = probe.flipWhileAFriendFlips('tasks', 'companion')
      expect(seen.stays).toBe(true)
      expect(seen.on).toBe(true)
      expect(seen.said).toBe(0)
      expect(seen.flips).toStrictEqual([['tasks', true]])
      expect(seen.open).toBe(false)
    })

    await it('keeps the question about empty hearts in its place and greys it while nobody fights', async () => {
      const [off, on, offAgain] = probe.heartsRow()
      expect(on).toStrictEqual({ there: true, usable: true })
      expect(off).toStrictEqual({ there: true, usable: false })
      expect(offAgain).toStrictEqual(off)
    })

    await it('keeps what was put right in the Checkup in its place until the page is left', async () => {
      const [swimming, sound] = ['Turn on “swimming”', 'Turn on “sound”']
      expect(probe.checkupAcrossAFix()).toStrictEqual([[swimming, sound], [`${swimming} (done)`, sound], [sound]])
    })

    await it('opens a finding about several to name each, with its own way there', async () => {
      expect(probe.checkupNamesAll()).toStrictEqual({
        rows: ['Inn | On the map “Town”.', 'Shop | On the map “Town”.'],
        led: ['Shop'],
        staysOpen: true,
      })
    })

    await it('puts away what is meant so and brings it back, apart from what is wrong', async () => {
      const { seen, titles, focus, faults, isGone } = probe.putAwayAndBack()
      expect(seen).toStrictEqual([
        ['2 items are not used (open)'],
        ['1 item is not used (open)', '1 is meant so'],
        ['2 items are not used (open)'],
      ])
      // A new game has only "no end yet", as before.
      expect(titles).toStrictEqual(['', 'Not finished yet'])
      expect(focus).toBe('meant-so-item-lamp')
      expect(faults).toBe(false)
      expect(isGone).toBe(true)
    })

    await it('shows an unused item with its picture, which may come later', async () => {
      const { seen, staysThere } = probe.pictureOfUnusedItem()
      const none = 'package-x-generic-symbolic'
      expect(seen).toStrictEqual([
        [none, none],
        ['its own', none],
      ])
      expect(staysThere).toBe(true)
    })

    await it('leaves a map and an entry that did not open where they are, and drops them once they open', async () => {
      const map = 'The map “Cave” did not open'
      const [part, button] = ['“swimming” is switched off', 'Turn on “swimming”']
      const entries = '1 thing in this game did not open'
      const onSheet = '2 pictures in “Trees” did not open'
      const onMap = '3 things on “Wood” did not open'
      expect(probe.checkupAroundWhatDidNotOpen()).toStrictEqual([
        [map, part, button, onSheet, onMap, entries],
        [map, part, button, onSheet, onMap, entries],
        [part, button, entries],
      ])
    })

    await it('lays a visited routine over the page, each once, and leads back', async () => {
      const { open, back, stays } = probe.visitRoutines()
      expect(open).toStrictEqual(['a', 'ab', 'a', ''])
      expect(back).toStrictEqual(['b', 'a'])
      expect(stays).toBe(true)
    })
  })
}
