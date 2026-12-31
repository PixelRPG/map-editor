import { describe, expect, it } from '@gjsify/unit'

import { RunEnding } from './run-ending.ts'
import type { ViewName } from './view-mode-map.ts'

/** A window that plays from `hall`, with a sign chosen there. */
function run() {
  const calls: string[] = []
  const state = {
    view: 'map' as ViewName,
    playing: true,
    shown: 'hall' as string | null,
    chosen: ['sign'] as readonly string[],
    /** What the person does while the pages fill. */
    meanwhile: () => {},
  }
  const ending = new RunEnding({
    view: () => state.view,
    playing: () => state.playing,
    shownMapId: () => state.shown,
    selection: () => state.chosen,
    select: (ids) => void calls.push(`select ${ids.join()}`),
    keepView: (id) => void calls.push(`view of ${id}`),
    takeUp: async (id) => {
      calls.push(`take up ${id}`)
      state.meanwhile()
    },
  })
  ending.begins()
  return {
    ending,
    state,
    calls,
    /** The hero goes through doors to `mapId`, whose map is a new one each time. */
    goes(mapId: string) {
      Object.assign(state, { shown: mapId, chosen: [] })
      ending.opened()
    },
    async stop() {
      state.playing = false
      ending.ended()
      for (let i = 0; i < 5; i++) await Promise.resolve()
    },
  }
}

export default async () => {
  await describe('the end of a test run', async () => {
    await it('leaves map and choice alone where no door was taken', async () => {
      const r = run()
      await r.stop()
      expect(r.calls).toStrictEqual(['view of hall'])
    })

    await it('gives the person the map behind the last door, with nothing chosen on it', async () => {
      const r = run()
      r.goes('cave')
      r.goes('cellar')
      await r.stop()
      expect(r.calls).toStrictEqual(['view of cellar', 'take up cellar'])
    })

    await it('chooses the same thing again after a door and back', async () => {
      const r = run()
      r.goes('cave')
      r.goes('hall')
      await r.stop()
      expect(r.calls).toStrictEqual(['view of hall', 'take up hall', 'select sign'])
    })

    await it('remembers the choice from before the first run after a restart', async () => {
      const r = run()
      r.goes('cave')
      r.ending.begins()
      r.goes('hall')
      await r.stop()
      expect(r.calls.at(-1)).toBe('select sign')
    })

    await it('keeps what the person chose in the meantime', async () => {
      const r = run()
      r.goes('hall')
      r.state.meanwhile = () => Object.assign(r.state, { chosen: ['door'] })
      await r.stop()
      expect(r.calls).toStrictEqual(['view of hall', 'take up hall'])
    })

    await it('waits for the end of a run that is started again at once', async () => {
      const r = run()
      r.goes('cave')
      r.ending.ended()
      await Promise.resolve()
      expect(r.calls).toStrictEqual([])
      await r.stop()
      expect(r.calls).toStrictEqual(['view of cave', 'take up cave'])
    })

    await it('has nothing to do on another page, and forgets that run', async () => {
      const r = run()
      r.goes('cave')
      Object.assign(r.state, { view: 'library', shown: null })
      await r.stop()
      Object.assign(r.state, { view: 'map', shown: 'hall', playing: true })
      r.ending.begins()
      await r.stop()
      expect(r.calls).toStrictEqual(['view of hall'])
    })
  })
}
