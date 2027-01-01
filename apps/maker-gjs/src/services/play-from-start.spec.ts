import { describe, expect, it } from '@gjsify/unit'

import { PlayFromStart } from './play-from-start.ts'
import type { ViewName } from './view-mode-map.ts'

/** A window on `view`, whose map takes until `arrive` to open. */
function window(view: ViewName, project: { startMapId: string | null; hasHero: boolean } | null = ready, run = NO_RUN) {
  const said: string[] = []
  let arrive = () => {}
  const state = { view, mapIsUp: true, mapId: 'cave', runOn: run.mapId }
  const trip = new PlayFromStart({
    view: () => state.view,
    mapIsUp: () => state.mapIsUp,
    currentMapId: () => state.mapId,
    project: () => project,
    openMap: (mapId, onReady) => {
      state.mapId = mapId
      state.view = 'map'
      arrive = onReady
    },
    hasMap: (mapId) => mapId === 'room',
    mapOfRun: () => (state.view === 'map' ? null : state.runOn),
    endRun: async () => {
      said.push('the run may end?')
      if (run.mayEnd) state.runOn = null
      return run.mayEnd
    },
    reportNoStartMap: () => void said.push('map'),
    reportNoHero: () => void said.push('hero'),
  })
  /** Ask for the game, and let the map open. */
  const reach = () => {
    const there = trip.reachMap()
    arrive()
    return there
  }
  return { trip, state, said, reach, arrive: () => arrive() }
}

const NO_RUN = { mapId: null as string | null, mayEnd: true }

const ready = { startMapId: 'room', hasHero: true }

/** Past everything that waits for its turn. */
const settled = () => Promise.resolve()

export default async () => {
  await describe('play from the start, from a page without a map', async () => {
    await it('opens the start map', async () => {
      for (const from of ['world', 'library', 'game'] as const) {
        const w = window(from)
        expect(await w.reach()).toBe(true)
        expect([w.state.view, w.state.mapId]).toStrictEqual(['map', 'room'])
      }
    })

    await it('stays on the map when the game is started there', async () => {
      const w = window('map')
      expect(await w.trip.reachMap()).toBe(true)
      expect([w.state.view, w.state.mapId]).toStrictEqual(['map', 'cave'])
    })

    await it('begins nothing for somebody who left while the map was opening', async () => {
      const w = window('game')
      const there = w.trip.reachMap()
      w.state.view = 'world'
      w.arrive()
      expect(await there).toBe(false)
    })

    await it('waits for a map that is just opening', async () => {
      const w = window('map')
      w.state.mapIsUp = false
      let isThere: boolean | null = null
      const there = w.trip.reachMap().then((answer) => {
        isThere = answer
      })
      await settled()
      expect([isThere, w.state.mapId]).toStrictEqual([null, 'cave'])
      w.arrive()
      await there
      expect(isThere).toBe(true)
    })

    await it('takes one trip for two presses', async () => {
      const w = window('game')
      const first = w.trip.reachMap()
      expect(await w.trip.reachMap()).toBe(false)
      w.arrive()
      expect(await first).toBe(true)
    })

    await it('says why no game can start, and stays', async () => {
      for (const [project, why] of [
        [{ startMapId: null, hasHero: true }, 'map'],
        [{ startMapId: 'gone', hasHero: true }, 'map'],
        [{ startMapId: 'room', hasHero: false }, 'hero'],
      ] as const) {
        const w = window('game', project)
        expect(await w.reach()).toBe(false)
        expect(w.said).toStrictEqual([why])
        expect(w.state.view).toBe('game')
      }
    })

    await it('ends the run below the page first, unless the person keeps it for their friends', async () => {
      for (const mayEnd of [true, false]) {
        const w = window('world', ready, { mapId: 'room', mayEnd })
        const there = w.trip.reachMap()
        // A second press while that is asked.
        expect(await w.trip.reachMap()).toBe(false)
        for (let i = 0; i < 5; i++) await settled()
        w.arrive()
        expect([await there, w.said, w.state.view]).toStrictEqual([
          mayEnd,
          ['the run may end?'],
          mayEnd ? 'map' : 'world',
        ])
        expect(w.trip.isOnTheWay).toBe(false)
      }
    })

    await it('does nothing without a project', async () => {
      const w = window('welcome', null)
      expect(await w.reach()).toBe(false)
      expect(w.said).toStrictEqual([])
    })
  })

  await describe('back to the run that lies below another page', async () => {
    await it('opens its map, and nothing when it is in front or gone', async () => {
      const w = window('library', ready, { mapId: 'room', mayEnd: false })
      const there = w.trip.backToRun()
      w.arrive()
      expect([await there, w.state.view, w.state.mapId, w.said]).toStrictEqual([true, 'map', 'room', []])
      expect(w.trip.backToRun()).toBe(null)
      expect(await window('game', ready, { mapId: 'gone', mayEnd: false }).trip.backToRun()).toBe(false)
    })
  })

  await describe('where "Play" begins', async () => {
    await it('is the open map, once it is up', async () => {
      const w = window('map')
      expect(w.trip.place()).toBe('here')
      w.state.mapIsUp = false
      expect(w.trip.place()).toBe(null)
    })

    await it('is the start on the World and the Game page, and nowhere on a page without that button', async () => {
      for (const view of ['world', 'game'] as const) expect(window(view).trip.place()).toBe('from-start')
      for (const view of ['welcome', 'library'] as const) expect(window(view).trip.place()).toBe(null)
    })
  })
}
