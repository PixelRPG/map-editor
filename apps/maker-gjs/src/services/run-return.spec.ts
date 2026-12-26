import { describe, expect, it } from '@gjsify/unit'

import { RunReturn } from './run-return.ts'
import type { ViewName } from './view-mode-map.ts'

/** A window in the test run of `hall`, with a sign chosen there. */
function run(maps = ['hall', 'cave']) {
  const calls: string[] = []
  const state = { view: 'map' as ViewName, playing: true, shown: 'hall' as string | null }
  const way = new RunReturn({
    view: () => state.view,
    playing: () => state.playing,
    shownMapId: () => state.shown,
    hasMap: (id) => maps.includes(id),
    setCurrentMap: (id) => void calls.push(`current ${id}`),
    openMap: (id, ready) => {
      calls.push(`open ${id}`)
      state.shown = id
      ready()
    },
    selection: () => (state.shown === 'hall' ? ['sign'] : []),
    select: (ids) => void calls.push(`select ${ids.join()}`),
    stay: (id) => void calls.push(`stay ${id}`),
  })
  way.began('hall')
  const stop = async () => {
    state.playing = false
    way.ended()
    await Promise.resolve()
  }
  return { way, state, calls, stop }
}

export default async () => {
  await describe('the way back from a test run', async () => {
    await it('leads through a door back to the map from before, with the same thing chosen', async () => {
      const r = run()
      r.state.shown = 'cave'
      await r.stop()
      expect(r.calls).toStrictEqual(['open hall', 'select sign'])
    })

    await it('leaves the map alone when the run ended where it began', async () => {
      const r = run()
      await r.stop()
      expect(r.calls).toStrictEqual([])
    })

    await it('knows the first map after a restart too', async () => {
      const r = run()
      r.state.shown = 'cave'
      r.way.began('cave')
      await r.stop()
      expect(r.calls).toStrictEqual(['open hall', 'select sign'])
    })

    await it('goes nowhere when the game was started again at once', async () => {
      const r = run()
      r.state.shown = 'cave'
      r.state.playing = false
      r.way.ended()
      r.state.playing = true
      await Promise.resolve()
      expect(r.calls).toStrictEqual([])
    })

    await it('counts for "the map worked on last" when the person went to another page', async () => {
      const r = run()
      r.state.shown = null
      r.state.view = 'library'
      await r.stop()
      expect(r.calls).toStrictEqual(['current hall'])
    })

    await it('stays when the map from before is gone', async () => {
      const r = run(['cave'])
      r.state.shown = 'cave'
      await r.stop()
      expect(r.calls).toStrictEqual(['stay cave'])
    })
  })
}
