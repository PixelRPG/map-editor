/** "When…" on real rows: who is offered "It is defeated", and that a value that is set stays. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const DEFEATED = 'It is defeated'
const HOW_FAR = 'From how many tiles away'

export default async () => {
  await describe('When… — "It is defeated"', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./trigger-when.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the choice on an enemy')
      return
    }

    await it('is offered on an enemy, stored, and renames "once"', async () => {
      const when = probe.openWhen('action-button', ['hostile'])
      expect(when.has('Only once per visit')).toBe(true)
      when.choose(DEFEATED)
      expect(when.stored()?.on).toBe('defeated')
      expect(when.has('Only the first time')).toBe(true)
    })

    await it('tells a new scene only the first time, and says so at its actions', async () => {
      const when = probe.openWhen('walk-onto', ['actions'])
      when.choose('On entering the map')
      expect(when.stored()).toStrictEqual({ type: 'trigger', on: 'auto', once: true })
      expect(when.has('Only the first time')).toBe(true)
      expect(when.aboutActions()).toBe('This happens on entering the map, only the first time.')
      expect(probe.openWhen('auto', ['actions']).aboutActions()).toBe('This happens every time one enters the map.')
    })

    await it('asks from how far away somebody is near, and says so at its actions', async () => {
      const when = probe.openWhen('walk-onto', ['actions'])
      expect(when.has(HOW_FAR)).toBe(false)
      when.choose('Your hero comes near')
      expect(when.stored()?.on).toBe('near')
      expect(when.has(HOW_FAR)).toBe(true)
      expect(when.aboutActions()).toBe('This happens when your hero comes near, and again when they come back.')
      when.choose('Your hero walks onto it')
      expect([when.has(HOW_FAR), when.aboutActions()]).toStrictEqual([false, ''])
      expect(probe.openWhen('near', ['actions'], { once: true }).aboutActions()).toBe(
        'This happens when your hero comes near, once per visit.',
      )
    })

    await it('says what is chosen, also when that is the first of the list', async () => {
      expect(probe.openWhen('walk-onto', []).said()).toBe('Your hero walks onto it')
      expect(probe.openWhen('auto', []).said()).toBe('On entering the map')
    })

    await it('is not offered on another thing, nor while fighting is off', async () => {
      expect(probe.openWhen('auto', []).words().includes(DEFEATED)).toBe(false)
      expect(probe.openWhen('auto', ['hostile'], { fighting: false }).words().includes(DEFEATED)).toBe(false)
    })

    await it('is said at the actions of an enemy, as long as it holds', async () => {
      const when = probe.openWhen('defeated', ['hostile', 'actions'])
      expect(when.aboutActions()).toBe('This happens when it is defeated.')
      when.choose('Your hero walks onto it')
      expect(when.aboutActions()).toBe('')
      when.choose(DEFEATED)
      expect(when.aboutActions()).toBe('This happens when it is defeated.')
      expect(probe.openWhen('defeated', ['actions']).aboutActions()).toBe('')
    })

    await it('stays where it is set while fighting is off, and is not written anew', async () => {
      const when = probe.openWhen('defeated', ['hostile'], { fighting: false })
      expect(when.shown()).toBe(DEFEATED)
      expect(when.stored()).toBe(undefined)
    })

    await it('shows a value of a newer version and does not write another one', async () => {
      const when = probe.openWhen('at-midnight', [])
      expect(when.shown()).toBe('From a newer version')
      expect(when.stored()).toBe(undefined)
    })

    await it('shows a value that arrives later and was not in the list', async () => {
      const when = probe.openWhen('auto', [])
      when.refill('defeated')
      expect(when.shown()).toBe(DEFEATED)
      expect(when.stored()).toBe(undefined)
    })
  })
}
