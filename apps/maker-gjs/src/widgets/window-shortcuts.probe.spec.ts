/**
 * The window's keys against a real window: each one reaches its action,
 * and the capture half stays quiet unless the game has the focus.
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('window shortcuts', async () => {
    const probe = isGjs ? await import('./window-shortcuts.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: bound keys reach their actions')
      return
    }

    await it('reaches the window action from a focused widget', async () => {
      expect(probe.press('b', { phase: 'bubble', focus: 'beside' })).toStrictEqual(['set-tool pencil'])
      expect(probe.press('Escape', { phase: 'bubble', focus: 'beside' })).toStrictEqual(['escape'])
      expect(probe.press('<Alt>Left', { phase: 'bubble', focus: 'beside' })).toStrictEqual(['back'])
    })

    await it('types nothing at the map under an open dialog', async () => {
      const covered = { phase: 'bubble', focus: 'beside', underDialog: true } as const
      for (const key of ['g', 'v', '0', '<Control>z']) expect(probe.press(key, covered)).toStrictEqual([])
      expect(probe.press('g', { ...covered, phase: 'capture', focus: 'game' })).toStrictEqual([])
      expect(probe.press('Escape', covered)).toStrictEqual(['escape'])
    })

    await it('hears a letter of the map only where somebody sees the map', async () => {
      const beside = { phase: 'bubble', focus: 'beside' } as const
      expect(probe.press('e', { ...beside, onOtherPage: true })).toStrictEqual([])
      expect(probe.press('e', { phase: 'bubble', focus: 'popover' })).toStrictEqual([])
      expect(probe.press('Escape', { ...beside, onOtherPage: true })).toStrictEqual(['escape'])
      expect(probe.press('Delete', { phase: 'capture', focus: 'game', onOtherPage: true })).toStrictEqual([])
    })

    await it('takes the key before the game only while the game has the focus', async () => {
      expect(probe.press('b', { phase: 'capture', focus: 'game' })).toStrictEqual(['set-tool pencil'])
      expect(probe.press('b', { phase: 'capture', focus: 'beside' })).toStrictEqual([])
    })

    await it('leaves the game every key but back in a test run', async () => {
      expect(probe.press('b', { phase: 'capture', focus: 'game', running: true })).toStrictEqual([])
      expect(probe.press('Escape', { phase: 'capture', focus: 'game', running: true })).toStrictEqual(['escape'])
    })

    await it('pauses a run once with P from a button beside the game, and leaves the key to the game', async () => {
      const beside = { phase: 'bubble', focus: 'beside', running: true } as const
      expect(probe.press('p', beside)).toStrictEqual(['pause'])
      expect(probe.press('p', { ...beside, times: 3 })).toStrictEqual(['pause'])
      expect(probe.press('p', { phase: 'capture', focus: 'game', running: true })).toStrictEqual([])
    })

    await it('deletes the thing only while the map has the keys, and never in a run', async () => {
      for (const key of ['Delete', 'KP_Delete', 'BackSpace']) {
        expect(probe.press(key, { phase: 'capture', focus: 'game' })).toStrictEqual(['delete'])
        expect(probe.press(key, { phase: 'capture', focus: 'game', running: true })).toStrictEqual([])
        for (const focus of ['text', 'beside'] as const) {
          for (const running of [false, true]) {
            for (const phase of ['capture', 'bubble'] as const) {
              expect(probe.press(key, { phase, focus, running })).toStrictEqual([])
            }
          }
        }
      }
    })
  })
}
