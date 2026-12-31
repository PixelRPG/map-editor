import GObject from '@girs/gobject-2.0'
import { describe, expect, it } from '@gjsify/unit'
import { RETURN_MS } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { SignalScope } from '@pixelrpg/gjs/signal-scope'

import { PlayingAlong, type PlayingAlongHost } from './playing-along.ts'
import type { GuestStage, KeptPlace, PlaceNow, RunTarget } from './run-guest.ts'

/** A page with the signals of the real ones. Made on GJS only: Node has no GObject. */
const definePage = () =>
  GObject.registerClass(
    { GTypeName: 'PlayingAlongSpecPage', Signals: { left: {}, again: {}, 'run-selected': {} } },
    class extends GObject.Object {},
  )
let Page: ReturnType<typeof definePage>

const placeOf = (heardAt: number): KeptPlace => ({ code: 'k7m2p9qr', who: 'Mia', ticket: 't', heardAt })
const targetOf = (code: string): RunTarget => ({
  code,
  who: 'Mia',
  door: () => new Promise(() => {}),
  search: () => ({ door: () => null, stop: () => {} }),
})

/** Somebody at the page `view`. Every door they knock at stays closed. */
function setUp({ view = 'welcome', isGameOpen = false, place = null as KeptPlace | null } = {}) {
  const log: string[] = []
  /** What closing the open game does; it may be kept open, or take a while. */
  const state = {
    place,
    isGameOpen,
    close: async () => {
      state.isGameOpen = false
    },
  }
  const router = {
    currentView: view,
    setView: (next: string) => {
      router.currentView = next
      log.push(`page ${next}`)
    },
  }
  const keptRuns: Array<PlaceNow | null> = []
  const guestView = Object.assign(new Page(), {
    openGame: () => Promise.reject(new Error('nobody gets that far')),
    showStage: (stage: GuestStage) => void log.push(stage.at),
  })
  const welcomeView = Object.assign(new Page(), { setKeptRun: (run: PlaceNow | null) => void keptRuns.push(run) })
  const knocks: Array<{ code: string; signal?: AbortSignal }> = []
  const host = {
    router,
    projects: {
      close: () => {
        log.push('close the game')
        return state.close()
      },
    },
    awake: { set: () => {} },
    session: { runOf: ({ code }: KeptPlace) => targetOf(code) },
    displayName: () => 'Ben',
    guestView: () => guestView,
    welcomeView: () => welcomeView,
    isGameOpen: () => state.isGameOpen,
    newEngine: () => null,
    showGames: () => void log.push('list of games'),
  } as unknown as PlayingAlongHost
  const signals = new SignalScope()
  const playing = new PlayingAlong(
    host,
    { find: () => null, place: async () => '', missing: () => [], add: () => true, tidy: () => {} },
    {
      get: () => state.place,
      keep: (now) => {
        state.place = now
      },
      forget: () => {
        state.place = null
      },
    },
    ((code: string, { signal }: { signal?: AbortSignal }) => {
      knocks.push({ code, signal })
      return new Promise(() => {})
    }) as never,
  )
  playing.start(signals)
  /** What somebody presses on one of the two pages. */
  const press = (what: 'run-selected' | 'left' | 'again') =>
    GObject.signal_emit_by_name(what === 'run-selected' ? welcomeView : guestView, what)
  return { playing, log, state, router, keptRuns, knocks, signals, press }
}

export default async () => {
  await describe('PlayingAlong', async () => {
    if (typeof (globalThis as { imports?: unknown }).imports === 'undefined') {
      await it.skip('needs GJS: the signals of the two pages')
      return
    }
    Page = definePage()

    await it('closes the open game before anybody knocks', async () => {
      const { playing, log, knocks } = setUp({ view: 'world', isGameOpen: true })
      expect(await playing.go(targetOf('a'))).toBe(true)
      expect(log).toStrictEqual(['close the game', 'page guest', 'knocking'])
      expect(knocks.map(({ code }) => code)).toStrictEqual(['a'])
    })

    await it('asks nobody when the open game stays open', async () => {
      const { playing, log, state, knocks, press } = setUp({
        view: 'world',
        isGameOpen: true,
        place: placeOf(Date.now()),
      })
      state.close = async () => {}
      expect(await playing.go(targetOf('a'))).toBe(false)
      press('run-selected')
      // Everything after the closing is done in this turn.
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(log).toStrictEqual(['close the game', 'close the game'])
      expect(knocks).toStrictEqual([])
    })

    await it('leads back to the place somebody had', async () => {
      const { log, knocks, press } = setUp({ place: placeOf(Date.now()) })
      press('run-selected')
      await until(() => knocks.length > 0)
      expect([log, knocks[0]?.code]).toStrictEqual([['page guest', 'searching'], 'k7m2p9qr'])
    })

    await it('stays on the first page when the others do not wait any more', async () => {
      const { log, keptRuns, press } = setUp({ place: placeOf(Date.now() - RETURN_MS - 1) })
      press('run-selected')
      await until(() => keptRuns.length > 0)
      expect([keptRuns, log]).toStrictEqual([[{ who: 'Mia', isOver: true }], []])
    })

    await it('offers the way back on the first page alone, and says when it is over', async () => {
      const { playing, keptRuns, router } = setUp({ view: 'world', place: placeOf(Date.now() - RETURN_MS + 200) })
      playing.offerWayBack()
      expect(keptRuns).toStrictEqual([])
      router.currentView = 'welcome'
      playing.offerWayBack()
      expect(keptRuns).toStrictEqual([{ who: 'Mia', isOver: false }])
      await until(() => keptRuns.length > 1)
      expect(keptRuns[1]).toStrictEqual({ who: 'Mia', isOver: true })
    })

    await it('looks for the place no more once the window is away', async () => {
      const { playing, keptRuns, signals } = setUp({ place: placeOf(Date.now() - RETURN_MS + 50) })
      playing.offerWayBack()
      signals.disconnectAll()
      // The timer was set for 50 ms, and nothing else could make it later.
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(keptRuns.length).toBe(1)
    })

    await it('knocks once more, and goes to the first page with a fresh list of games', async () => {
      const { playing, log, knocks, press } = setUp()
      await playing.go(targetOf('a'))
      press('again')
      expect(knocks.map(({ signal }) => signal?.aborted)).toStrictEqual([true, false])
      log.length = 0
      press('left')
      expect([log, knocks[1]?.signal?.aborted]).toStrictEqual([['list of games', 'page welcome'], true])
    })

    await it('ends when another page is on the screen, and not before', async () => {
      const { playing, router, knocks } = setUp()
      await playing.go(targetOf('a'))
      playing.pageChanged()
      expect(knocks[0]?.signal?.aborted).toBe(false)
      router.currentView = 'world'
      playing.pageChanged()
      expect(knocks[0]?.signal?.aborted).toBe(true)
    })
  })
}
