/** When the Game page is filled anew. The view and the store are stand-ins. GJS only: the node target stubs `gi`. */

import { describe, expect, it, on } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import type { GameView } from '../widgets/game-view.ts'
import { GameController, type GameHost } from './game-controller.ts'
import type { ProjectStore } from './project-store.ts'

/** A page, seen or not, and a store that says what it is told to. */
function newPage(isSeen = true) {
  const heard = new Map<string, (event: unknown) => void>()
  const store = { project: {} as object | null, on: (name: string, hear: () => void) => void heard.set(name, hear) }
  const page = { fills: 0, emptied: 0 }
  const view = {
    bindCallbacks: () => {},
    fillWith: () => page.fills++,
    setData: (data: unknown) => void (data === null && page.emptied++),
    get_mapped: () => isSeen,
  }
  new GameController(view as unknown as GameView, store as unknown as ProjectStore, {} as GameHost)
  return { page, store, events: [...heard.keys()], say: (name: string, event?: unknown) => heard.get(name)?.(event) }
}

const AT_ONCE = [
  'project-meta-changed',
  'game-systems-changed',
  'entity-library-changed',
  'maps-changed',
  'languages-changed',
  'tile-properties-changed',
  'credits-changed',
  'flags-changed',
  'routines-changed',
  'tasks-changed',
  'ui-changed',
  'sounds-changed',
  'items-changed',
]

export default async () => {
  await on('Gjs', async () => {
    await describe('when the Game page is filled anew', async () => {
      await it('is at once for whatever it shows, and for nothing without a game', async () => {
        const { page, store, events, say } = newPage()
        expect([...AT_ONCE, 'project-changed', 'things-changed'].sort()).toStrictEqual(events.sort())
        const filledBy = (name: string) => {
          const before = page.fills
          say(name)
          return page.fills - before
        }
        expect(AT_ONCE.map(filledBy)).toStrictEqual(AT_ONCE.map(() => 1))
        store.project = null
        expect(AT_ONCE.map(filledBy)).toStrictEqual(AT_ONCE.map(() => 0))
      })

      await it('is for another game, and the page is empty without one', async () => {
        const { page, say } = newPage()
        say('project-changed', {})
        expect(page).toStrictEqual({ fills: 1, emptied: 0 })
        say('project-changed', null)
        expect(page).toStrictEqual({ fills: 1, emptied: 1 })
      })

      await it('is once for many things that move, and not for a page nobody sees', async () => {
        const [seen, hidden] = [newPage(), newPage(false)]
        for (const { say } of [hidden, hidden, seen, seen, seen]) say('things-changed')
        expect(seen.page.fills).toBe(0)
        // The hidden one was told first, so its turn would have been before this one.
        await until(() => seen.page.fills > 0)
        expect([seen.page.fills, hidden.page.fills]).toStrictEqual([1, 0])
      })
    })
  })
}
