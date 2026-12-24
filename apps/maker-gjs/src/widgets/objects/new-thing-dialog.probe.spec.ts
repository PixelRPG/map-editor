import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('New thing dialog', async () => {
    const probe = isGjs ? await import('./new-thing-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the cards under the keyboard')
      return
    }

    await it('opens the card the keyboard is on', async () => {
      expect(probe.enterOnFirstCard()).toBe('NPC')
    })

    await it('suggests a figure until one is chosen', async () => {
      expect(probe.figureThroughSuggestions()).toStrictEqual(['plum', 'corn', 'beetle', 'beetle'])
    })
  })
}
