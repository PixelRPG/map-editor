/** That the Game page makes a section once somebody opens it, and that it is whole and right by then. Needs a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game. */
const PATIENT = { timeout: 60_000 }
const NOTHING = { rules: 0, look: 0, checkup: 0, 'edits of a rule': 0, 'edits of the look': 0 }

export default async () => {
  await describe('the sections of the Game page', async () => {
    const probe = isGjs ? await import('./game-page-when-seen.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: what opening the page makes, and each section')
      return
    }

    await it(
      'are made by who opens them, each once and in the same moment, which is no edit',
      async () => {
        const at = await probe.openExample()
        expect(at.counted(at.openPage)).toStrictEqual(NOTHING)
        for (const section of ['rules', 'look', 'checkup'] as const) {
          const made = at.counted(() => at.open(section))
          expect([section, made]).toStrictEqual([section, { ...NOTHING, [section]: 1 }])
        }
        expect(Object.keys(at.rules()).length > 5).toBe(true)
        expect([at.skin(), at.saysWhatItFound()]).toStrictEqual(['wood', true])
        for (const section of ['rules', 'look', 'checkup'] as const)
          expect(at.counted(() => at.open(section))).toStrictEqual(NOTHING)
        at.close()
      },
      PATIENT,
    )

    await it(
      'say what changed while another one was open',
      async () => {
        const at = await probe.openExample()
        at.openPage()
        at.open('rules')
        at.open('look')
        expect(at.rules().Swimming).toBe(true)
        at.open('start')
        at.store.setGameSystemEnabled('swimming', false)
        at.store.setUi({ section: 'skin', value: { base: 'paper' } })
        at.open('rules')
        expect(at.rules().Swimming).toBe(false)
        at.open('look')
        expect(at.skin()).toBe('paper')
        at.close()
      },
      PATIENT,
    )

    await it(
      'have the Checkup ready before anybody opens it, made in many bits',
      async () => {
        const at = await probe.openExample()
        at.openPage()
        expect(await at.checkupIsReady()).toBe(true)
        expect(at.bitsOfTheCheckup()).toBe(10)
        expect(at.counted(() => at.open('checkup')).checkup).toBe(1)
        at.close()
      },
      PATIENT,
    )
  })
}
