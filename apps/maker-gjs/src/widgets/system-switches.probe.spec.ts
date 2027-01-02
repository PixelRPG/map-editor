/** What the window switches on in a game, and what it says of water, paths and bridges. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the parts of a game that the window switches', async () => {
    const display = isGjs ? await import('./display.probe.ts') : null
    const probe = display?.hasDisplay() ? await import('./system-switches.probe.ts') : null
    if (!probe) {
      await it.skip('needs GJS + a display: the parts of a game that the window switches')
      return
    }
    const { openPainted, LAKE, PATH } = probe

    await it('switches one on once, says so, and takes it back', async () => {
      const at = await openPainted()
      expect(at.use('swimming')).toStrictEqual(['New in your game: Swimming'])
      expect(at.isOn('swimming')).toBe(true)
      expect(at.use('swimming')).toStrictEqual([])
      expect(at.use('made-up')).toStrictEqual([])
      expect(at.isOn('made-up')).toBe(undefined)
      at.press()
      expect(at.isOn('swimming')).toBe(false)
      at.close()
    })

    await it('lets one that came with an action go again with it, but not from another game', async () => {
      const at = await openPainted()
      const jug = { id: 'jug', name: 'Jug', components: [{ type: 'carriable' }] }
      const put = () => at.store.upsertEntity(jug, 'game')
      at.bringCarrying()
      put()
      expect(at.isOn('carrying')).toBe(true)
      at.store.removeEntity('jug')
      expect(at.isOn('carrying')).toBe(false)
      put()
      expect(at.isOn('carrying')).toBe(true)
      at.openAgain()
      at.store.removeEntity('jug')
      expect(at.isOn('carrying')).toBe(true)
      // Also one that somebody asked for by name.
      at.store.setGameSystemEnabled('carrying', false)
      at.use('carrying')
      put()
      at.store.removeEntity('jug')
      expect(at.isOn('carrying')).toBe(false)
      at.close()
    })

    await it('says at the first water what it does to the hero, and changes that with one tap', async () => {
      const at = await openPainted()
      expect(at.paint([LAKE], 'a friend')).toStrictEqual([])
      expect(at.paint([LAKE])).toStrictEqual(['Water stops your hero.'])
      expect(at.press()).toStrictEqual(['New in your game: Swimming'])
      expect(at.isOn('swimming')).toBe(true)
      expect(at.paint([LAKE])).toStrictEqual(['Your hero can swim in water.'])
      expect(at.press()).toStrictEqual(['Water stops your hero now.'])
      expect(at.isOn('swimming')).toBe(false)
      expect(at.paint([LAKE])).toStrictEqual([])
      at.close()
    })

    await it('asks about a path over water, and makes it a bridge', async () => {
      const at = await openPainted()
      at.paint([LAKE])
      expect(at.paint([LAKE, PATH], 'a friend')).toStrictEqual([])
      expect(at.paint([LAKE, PATH])).toStrictEqual(['Water under it stops your hero. Should it be a bridge?'])
      expect(at.isPathBridge()).toBe(false)
      expect(at.press()).toStrictEqual(['Now your hero can walk over it.'])
      expect(at.isPathBridge()).toBe(true)
      at.press()
      expect(at.isPathBridge()).toBe(false)
      at.close()
    })

    await it('does not ask where the hero swims', async () => {
      const at = await openPainted()
      at.use('swimming')
      expect(at.paint([LAKE, PATH])).toStrictEqual([])
      at.close()
    })

    await it('tells in a run of a bridge that is still a wall, and opens all of them', async () => {
      const at = await openPainted()
      const piers = at.makeOld()
      const [pier] = piers
      expect(at.blockedBy(PATH)).toStrictEqual([])
      expect(at.blockedBy(pier)).toStrictEqual(['This bridge is still a wall.'])
      expect(at.press()).toStrictEqual(['Now your hero can walk over them.'])
      expect(piers.every(at.isCarrier)).toBe(true)
      at.press()
      expect(at.isCarrier(pier)).toBe(false)
      at.close()
    })
  })
}
