/** Where one stands after going to what was found. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('going to what a link is about', async () => {
    const probe = isGjs ? await import('./go-to.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: going to a thing')
      return
    }

    await it('opens the page of a thing on a map, and takes the brush out of the hand', async () => {
      const { inField, ...there } = await probe.goToFound('Welcome sign')
      expect(there).toStrictEqual({ view: 'map', tool: 'select', page: 'selected', inDialog: false })
      // The next key must not write over its name.
      expect(inField).toBe(null)
    }, 30_000)

    await it('begins its page with the name, however far down one was before', async () => {
      expect(await probe.scrolledAfterGoing('p-sign-welcome')).toStrictEqual([120, 0])
    }, 30_000)

    await it('puts the cursor into the line that says a sentence', async () => {
      const line = 'The pond is deep. Please do not throw stones in it.'
      const { view, inField } = await probe.goToFound(line)
      expect([view, inField]).toStrictEqual(['library', line])
    }, 30_000)

    await it('opens the steps inside a step that say it', async () => {
      const line = 'Still in the lead! Sorry, I know I am shouting. It is very exciting.'
      const { inField, inDialog } = await probe.goToFound(line)
      expect([inField, inDialog]).toStrictEqual([line, true])
    }, 30_000)

    await it('opens the step that names a flag, in sight and with the focus', async () => {
      const { title, ...there } = await probe.goToStepNaming('event', 'met-the-snail-coach-683cf2d9')
      expect(title).toContain('If')
      expect(there).toStrictEqual({ isInSight: true, isOpen: true })
    }, 30_000)

    await it('keeps the maps behind the name in the order of the project, whichever is open', async () => {
      const { project, seen } = await probe.mapsBehindTheName()
      expect(project.length).toBeGreaterThan(1)
      expect(seen).toStrictEqual(project.toReversed().map((open) => ({ open, maps: project })))
    }, 30_000)

    await it('opens the row of what the game remembers', async () => {
      expect(await probe.goToRemembered('met-the-snail-coach-683cf2d9')).toBe('Met the snail coach')
    }, 30_000)

    await it('goes back to where one searched with the button of a phone, and can search from every page', async () => {
      expect(await probe.backOnAPhone()).toStrictEqual({ back: 'game', canFind: [true, true] })
    }, 30_000)

    await it('leads to when a state is on, and to what is missing where nothing starts', async () => {
      expect(await probe.goToRowOf({ kind: 'state', state: 'wet' })).toContain('When')
      expect(await probe.goToRowOf({ kind: 'start' })).toBe('Nothing happens here in the game yet')
    }, 30_000)

    await it('leads to the empty line of somebody without words', async () => {
      expect(await probe.goToEmptyWords()).toBe('Line 1')
    }, 30_000)

    await it('calls the kind of the thing by its new name at once', async () => {
      expect(await probe.kindAfterRename('Tom & <Tim>')).toStrictEqual({
        names: ['Welcome sign', 'Tom & <Tim>'],
        shown: 'Tom & <Tim>',
      })
    }, 30_000)
  }, 120_000)
}
