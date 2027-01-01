/**
 * Every way out of the open game, with something that could not be saved and
 * without. On real files in a new directory per case. GJS only: the node
 * target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { type BusNames, GameHolds } from './game-holds.ts'
import { makeOwnCopy } from './own-copy.ts'
import { ProjectLifecycle, type ProjectLifecycleContext } from './project-lifecycle.ts'
import { TEMPLATES_ROOT } from './templates.ts'

const EXAMPLE = 'blank-starter'
const GAME = `${TEMPLATES_ROOT}/${EXAMPLE}/game-project.json`

/** Notes which games are held, and lets go of them. */
function nobodyWrites() {
  const held: string[] = []
  return {
    held,
    open: async (path: string): Promise<(() => void) | null> => {
      held.push(path)
      return () => void held.splice(held.indexOf(path), 1)
    },
  }
}

const otherGame = () =>
  `${makeOwnCopy(`${TEMPLATES_ROOT}/${EXAMPLE}`, GLib.dir_make_tmp('pixelrpg-held-XXXXXX'), 'Game')}/game-project.json`

/** An open game that lost `losses` in turn, one per save; the last one stays. */
function openGame(
  losses: (string | null)[],
  answer: boolean,
  hasDays = false,
  holds: Pick<GameHolds, 'open'> = nobodyWrites(),
  friends = { areIn: false, mayEnd: false },
) {
  const documents = GLib.dir_make_tmp('pixelrpg-leave-XXXXXX')
  const asked: string[] = []
  const done: string[] = []
  const notices: string[] = []
  const offers: string[] = []
  const toasts = new Set<string>()
  let saves = 0
  const noted = (name: string) => () => void done.push(name)
  const ctx: ProjectLifecycleContext = {
    saveOrTell: () => losses[Math.min(saves++, losses.length - 1)],
    askToLeave: async (lost, way) => {
      asked.push(`${way}: ${lost}`)
      return answer
    },
    getWindow: () => {
      throw new Error('no window here')
    },
    showToast: (message) => {
      toasts.add(message)
      return () => void toasts.delete(message)
    },
    showNotice: (message) => void notices.push(message),
    offerStartFresh: () => () => {},
    offerEarlier: (message, path) => {
      if (!hasDays) return false
      offers.push(`${message} ${path}`)
      return true
    },
    setProject: noted('setProject'),
    adoptProject: noted('adoptProject'),
    resetViews: noted('resetViews'),
    setShareEnabled: noted('setShareEnabled'),
    showAtlas: noted('showAtlas'),
    openMap: noted('openMap'),
    openFirstSteps: () => false,
    showWelcome: noted('showWelcome'),
    endRun: () => {
      done.push('endRun')
      friends.areIn = false
    },
    areFriendsIn: () => friends.areIn,
    askForFriends: async (way) => {
      asked.push(`${way}: friends`)
      return friends.mayEnd
    },
    leaveSession: async () => void done.push('leaveSession'),
    detachCollab: noted('detachCollab'),
  }
  const lifecycle = new ProjectLifecycle(
    ctx,
    () => documents,
    () => 'en',
    () => {},
    holds,
  )
  const written = () => GLib.file_test(`${documents}/PixelRPG`, GLib.FileTest.EXISTS)
  return { lifecycle, asked, done, written, notices, offers, toasts }
}

const WAYS: Record<string, (lifecycle: ProjectLifecycle) => Promise<unknown>> = {
  'a file or a recent game': (lifecycle) => lifecycle.load(GAME),
  'a template': (lifecycle) => lifecycle.openTemplate(EXAMPLE),
  'a new game': (lifecycle) => lifecycle.create(),
  'the copy of a shared game': (lifecycle) => lifecycle.loadSandbox(GAME),
  'closing the project': (lifecycle) => lifecycle.close(),
}

export default async () => {
  await on('Gjs', async () => {
    await describe('leaving the open game', async () => {
      for (const [name, go] of Object.entries(WAYS)) {
        await it(`touches nothing when the person stays: ${name}`, async () => {
          const { lifecycle, asked, done, written } = openGame(['Shop'], false)
          await go(lifecycle)
          expect(asked).toStrictEqual([name === 'closing the project' ? 'close: Shop' : 'other-game: Shop'])
          expect(done).toStrictEqual([])
          expect(written()).toBe(false)
        })

        await it(`asks once and goes on: ${name}`, async () => {
          const { lifecycle, asked, done } = openGame(['Shop'], true)
          await go(lifecycle)
          expect(asked).toHaveLength(1)
          expect(done).toContain('setProject')
        })

        await it(`does not ask when all is saved: ${name}`, async () => {
          const { lifecycle, asked, done } = openGame([null], false)
          await go(lifecycle)
          expect(asked).toStrictEqual([])
          expect(done).toContain('setProject')
        })
      }

      for (const [name, go] of Object.entries(WAYS)) {
        await it(`ends the game of friends only after a question, and before the other one is there: ${name}`, async () => {
          const way = name === 'closing the project' ? 'close' : 'other-game'
          for (const mayEnd of [false, true]) {
            const friends = { areIn: true, mayEnd }
            const { lifecycle, asked, done, written } = openGame([null], false, false, nobodyWrites(), friends)
            await go(lifecycle)
            expect([asked, friends.areIn]).toStrictEqual([[`${way}: friends`], !mayEnd])
            if (!mayEnd) expect([done, written()]).toStrictEqual([[], false])
            else
              expect(done.filter((step) => step === 'endRun' || step === 'setProject')).toStrictEqual([
                'endRun',
                'setProject',
              ])
          }
        })
      }

      await it('asks for what is not saved, and then for the friends', async () => {
        const { lifecycle, asked } = openGame(['Shop'], true, false, nobodyWrites(), { areIn: true, mayEnd: true })
        await lifecycle.load(GAME)
        expect(asked).toStrictEqual(['other-game: Shop', 'other-game: friends'])
      })

      await it('names the file of a game that does not read', async () => {
        const dir = GLib.dir_make_tmp('pixelrpg-broken-XXXXXX')
        GLib.file_set_contents(`${dir}/game-project.json`, '{ "version": ')
        const { lifecycle, notices } = openGame([null], false)
        expect(await lifecycle.load(`${dir}/game-project.json`)).toBe('failed')
        expect(notices).toStrictEqual(['The game did not open: “game-project.json” is broken or missing'])
      })

      await it('leads from a game that does not read to how it used to be, instead of only saying so', async () => {
        const dir = GLib.dir_make_tmp('pixelrpg-broken-XXXXXX')
        const path = `${dir}/game-project.json`
        GLib.file_set_contents(path, '{ "version": ')
        const { lifecycle, notices, offers } = openGame([null], false, true)
        expect(await lifecycle.load(path)).toBe('failed')
        expect(offers).toStrictEqual([`The game did not open: “game-project.json” is broken or missing ${path}`])
        expect(notices).toStrictEqual([])
      })

      await it('asks for what could not be saved while the new game loaded', async () => {
        const { lifecycle, asked, done } = openGame([null, 'Shop'], false)
        expect(await lifecycle.load(GAME)).toBe('stayed')
        expect(asked).toStrictEqual(['other-game: Shop'])
        expect(done).toStrictEqual([])
      })

      await it('asks again the next time when the way out led nowhere', async () => {
        const { lifecycle, asked } = openGame(['Shop'], true)
        expect(await lifecycle.load('/nowhere/game-project.json')).toBe('failed')
        await lifecycle.load('/nowhere/game-project.json')
        expect(asked).toHaveLength(2)
      })

      await it('takes one answer for joining and opening the copy', async () => {
        const { lifecycle, asked } = openGame(['Shop'], true)
        expect(await lifecycle.leave('other-game', () => lifecycle.loadSandbox(GAME))).toBe(true)
        expect(asked).toHaveLength(1)
      })
    })

    await describe('a game other programs may write to', async () => {
      await it('is held while it is open, and only then', async () => {
        const holds = nobodyWrites()
        const { lifecycle } = openGame([null], true, false, holds)
        const other = otherGame()
        await lifecycle.load(GAME)
        expect(holds.held).toStrictEqual([GAME])
        expect(await lifecycle.load('/nowhere/game-project.json')).toBe('failed')
        expect(holds.held).toStrictEqual([GAME])
        await lifecycle.load(other)
        expect(holds.held).toStrictEqual([other])
        await lifecycle.close()
        expect(holds.held).toStrictEqual([])
      })

      await it('is held once when it is opened twice at the same time', async () => {
        const holds = nobodyWrites()
        const { lifecycle, done, toasts } = openGame([null], true, false, holds)
        expect(await Promise.all([lifecycle.load(GAME), lifecycle.load(GAME)])).toStrictEqual(['stayed', 'opened'])
        expect(done.filter((step) => step === 'setProject')).toHaveLength(1)
        expect(holds.held).toStrictEqual([GAME])
        expect([...toasts]).toStrictEqual([])
        await lifecycle.close()
        expect(holds.held).toStrictEqual([])
      })

      await it('gives way to a game somebody chose while it waited', async () => {
        const holds = nobodyWrites()
        const written = Promise.withResolvers<void>()
        const { lifecycle, done } = openGame([null], true, false, {
          open: async (path) => {
            if (path === GAME) await written.promise
            return holds.open(path)
          },
        })
        const other = otherGame()
        const waiting = lifecycle.load(GAME)
        expect(await lifecycle.load(other)).toBe('opened')
        written.resolve()
        expect(await waiting).toBe('stayed')
        expect(done.filter((step) => step === 'setProject')).toHaveLength(1)
        expect(holds.held).toStrictEqual([other])
      })

      await it('opens, is replaced and closes on a bus that fails', async () => {
        const fails = () => {
          throw new Error('Timeout was reached')
        }
        const names: BusNames = { own: fails, release: fails, isTakenByOther: fails }
        const { lifecycle, done, toasts } = openGame([null], true, false, new GameHolds(() => names))
        expect(await lifecycle.load(GAME)).toBe('opened')
        expect(await lifecycle.load(otherGame())).toBe('opened')
        expect(await lifecycle.load('/nowhere/game-project.json')).toBe('failed')
        await lifecycle.close()
        expect(done.at(-1)).toBe('showWelcome')
        expect([...toasts].filter((message) => message.startsWith('Loading'))).toStrictEqual([])
      })

      await it('does not open while one of them writes, and says so', async () => {
        const { lifecycle, done, notices, toasts } = openGame([null], true, false, {
          ...nobodyWrites(),
          open: async () => null,
        })
        expect(await lifecycle.load(GAME)).toBe('stayed')
        expect(done).toStrictEqual([])
        expect(notices).toHaveLength(1)
        expect([...toasts]).toStrictEqual([])
      })
    })

    await describe('a file the game no longer uses', async () => {
      const goesWith = async (open: (lifecycle: ProjectLifecycle, game: string) => Promise<unknown>) => {
        const dir = makeOwnCopy(`${TEMPLATES_ROOT}/${EXAMPLE}`, GLib.dir_make_tmp('pixelrpg-unused-XXXXXX'), 'Game')
        const file = `${dir}/ui/skin-0123456789abcdef.png`
        GLib.mkdir_with_parents(`${dir}/ui`, 0o700)
        GLib.file_set_contents(file, 'x')
        const now = Date.now
        // Two days later: what is new stays in any case.
        Date.now = () => now() + 2 * 24 * 60 * 60 * 1000
        try {
          await open(openGame([null], true).lifecycle, `${dir}/game-project.json`)
        } finally {
          Date.now = now
        }
        return !GLib.file_test(file, GLib.FileTest.EXISTS)
      }

      await it('goes when the game is opened alone', async () => {
        expect(await goesWith((lifecycle, game) => lifecycle.load(game))).toBe(true)
      })

      await it('stays in a session', async () => {
        expect(await goesWith((lifecycle, game) => lifecycle.loadSandbox(game))).toBe(false)
      })
    })
  })
}
