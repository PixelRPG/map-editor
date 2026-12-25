/** Where the keyboard is after an action or a flag was made, and the way from words to actions. Needs GTK and a display. */

import type { ActionData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('A thing gets something to do', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./new-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the keyboard stays with what was made')
      return
    }
    const setFlag = { id: 'a', type: 'set-flag', flag: '', value: true } as ActionData

    await it('is in the text of a new "Show text"', async () => {
      const thing = probe.openThing([{ type: 'actions', actions: [] }])
      await thing.press('Add action')
      await thing.choose('Show text')
      expect(thing.actions().map(({ type }) => type)).toStrictEqual(['show-text'])
      expect(thing.focused()).toBe('Text')
      thing.close()
    })

    await it('is back on the flag after "New…" made one', async () => {
      const thing = probe.openThing([{ type: 'actions', actions: [setFlag] }])
      await thing.makeFlag('Lamp')
      expect((thing.actions()[0] as { flag: string }).flag).toBe('lamp')
      expect(thing.focused()).toBe('Flag')
      thing.close()
    })

    await it('is there too for the flag of a condition', async () => {
      const condition = { type: 'flag-is', flag: '', equals: true }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the format of an `if`
      const block = { id: 'i', type: 'if', condition, otherwise: [], then: [] } as unknown as ActionData
      const thing = probe.openThing([{ type: 'actions', actions: [block] }])
      await thing.makeFlag('Lamp')
      expect(thing.focused()).toBe('Flag')
      thing.close()
    })

    await it('leads from the words of a sign to its actions, and keeps the words', async () => {
      const thing = probe.openThing([
        { type: 'dialogue', lines: ['Hello'] },
        { type: 'trigger', on: 'action-button' },
      ])
      await thing.press('Let something happen after that')
      expect(thing.types()).toStrictEqual(['dialogue', 'trigger', 'actions'])
      expect(thing.has('Let something happen after that')).toBe(false)
      expect(thing.focused()).toBe('Add action')
      thing.close()
    })

    for (const button of ['Let something happen after that', 'Ask a question', 'Add a line']) {
      await it(`keeps the line being typed when "${button}" is clicked`, async () => {
        const sign = [
          { type: 'dialogue', lines: [''] },
          { type: 'trigger', on: 'action-button' },
        ]
        const thing = probe.openThing(sign, true)
        await thing.type('Line 1', 'The old bell')
        await thing.click(button)
        expect(thing.shown('Line 1')).toBe('The old bell')
        expect((thing.lines() as string[])[0]).toBe('The old bell')
        thing.close()
      })
    }

    await it('offers that only below words', async () => {
      const thing = probe.openThing([{ type: 'trigger', on: 'action-button' }])
      expect(thing.has('Let something happen after that')).toBe(false)
      thing.close()
    })
  })
}
