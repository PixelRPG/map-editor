import { describe, expect, it } from '@gjsify/unit'

import { PlayFromStart } from './play-from-start.ts'
import type { ViewName } from './view-mode-map.ts'

/** A window on `view`, whose map takes until `arrive` to open. */
function window(view: ViewName, project: { startMapId: string | null; hasHero: boolean } | null = ready) {
  const said: string[] = []
  let arrive = () => {}
  const state = { view, playing: false, mapIsUp: true, mapId: 'cave' }
  const trip = new PlayFromStart({
    view: () => state.view,
    playing: () => state.playing,
    mapIsUp: () => state.mapIsUp,
    currentMapId: () => state.mapId,
    setView: (next) => {
      state.view = next
    },
    project: () => project,
    openMap: (mapId, onReady) => {
      state.mapId = mapId
      state.view = 'map'
      arrive = onReady
    },
    hasMap: (mapId) => mapId === 'room',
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

const ready = { startMapId: 'room', hasHero: true }

/** Past the trip back, which waits for its turn. */
const settled = () => Promise.resolve()

export default async () => {
  await describe('play from the start, from a page without a map', async () => {
    await it('opens the start map, and a stop leads back to the page', async () => {
      for (const from of ['world', 'library', 'game'] as const) {
        const w = window(from)
        expect(await w.reach()).toBe(true)
        expect(w.state.view).toBe('map')
        w.trip.runEnded()
        await settled()
        expect(w.state.view).toBe(from)
      }
    })

    await it('knows which map was worked on before', async () => {
      const w = window('game')
      await w.reach()
      expect(w.state.mapId).toBe('room')
      expect(w.trip.mapLeftBehind()).toBe('cave')
      w.trip.runEnded()
      expect(w.trip.mapLeftBehind()).toBe('room')
    })

    await it('stays on the map when the game is started there', async () => {
      const w = window('map')
      expect(await w.trip.reachMap()).toBe(true)
      w.trip.runEnded()
      await settled()
      expect(w.state.view).toBe('map')
    })

    await it('goes where the person goes, not back', async () => {
      const w = window('game')
      await w.reach()
      w.trip.leftMap()
      w.state.view = 'world'
      w.trip.runEnded()
      await settled()
      expect(w.state.view).toBe('world')
    })

    await it('begins nothing for somebody who left while the map was opening', async () => {
      const w = window('game')
      const there = w.trip.reachMap()
      w.trip.leftMap()
      w.state.view = 'world'
      w.arrive()
      expect(await there).toBe(false)
    })

    await it('waits for a map that is just opening, and stays there after the run', async () => {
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
      w.trip.runEnded()
      await settled()
      expect(w.state.view).toBe('map')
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

    await it('does nothing without a project', async () => {
      const w = window('welcome', null)
      expect(await w.reach()).toBe(false)
      expect(w.said).toStrictEqual([])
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
