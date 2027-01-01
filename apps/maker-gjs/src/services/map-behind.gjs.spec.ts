/** What goes and what stays when another page comes over the map. */

import { describe, expect, it } from '@gjsify/unit'

import { MapBehind, type MapBehindHost } from './map-behind.ts'

function setUp({ hasEngine = true, isOn = false, staysAlive = false } = {}) {
  const log: string[] = []
  const hears = (...words: string[]) => Object.fromEntries(words.map((word) => [word, () => void log.push(word)]))
  const engines = {
    engine: hasEngine ? {} : null,
    dispose: () => {
      log.push('engine gone')
      engines.engine = null
    },
  }
  const behind = new MapBehind({
    window: null,
    engines,
    places: hears('reset'),
    lists: hears('catchUp'),
    toasts: hears('settle'),
    doors: () => ({ arrivals: hears('abandon'), newDoor: hears('drop') }),
    run: () => ({ isOn, goBehind: () => staysAlive, stop: () => void log.push(`stop with ${!!engines.engine}`) }),
    areFriendsIn: () => false,
    ...hears('saveEdits', 'somethingChanged'),
  } as unknown as MapBehindHost)
  return { behind, log, engines }
}

const LEFT = ['abandon', 'settle', 'drop']

export default async () => {
  await describe('MapBehind', async () => {
    await it('puts the engine away with the map where no run is on', () => {
      const { behind, log } = setUp()
      behind.leave()
      const gone = ['saveEdits', 'stop with true', 'reset', 'engine gone', 'catchUp', 'somethingChanged']
      expect(log).toStrictEqual([...LEFT, ...gone])
    })

    await it('leaves the engine of a run where it is, and saves what was built', () => {
      const { behind, log, engines } = setUp({ isOn: true, staysAlive: true })
      behind.leave()
      expect([log, engines.engine !== null]).toStrictEqual([[...LEFT, 'saveEdits', 'reset', 'catchUp'], true])
    })

    await it('ends a run while its engine is there, which knows the friends in it', async () => {
      const { behind, log } = setUp({ isOn: true })
      expect(await behind.endForStart()).toBe(true)
      expect(log.slice(0, 2)).toStrictEqual(['saveEdits', 'stop with true'])
    })

    await it('ends nothing where nothing is', () => {
      const { behind, log } = setUp({ hasEngine: false })
      behind.end()
      expect(log).toStrictEqual(['somethingChanged'])
    })
  })
}
