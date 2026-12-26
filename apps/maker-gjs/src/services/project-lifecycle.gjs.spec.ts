/**
 * Every way out of the open game, with something that could not be saved and
 * without. On real files in a new directory per case. GJS only: the node
 * target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { makeOwnCopy } from './own-copy.ts'
import { ProjectLifecycle, type ProjectLifecycleContext } from './project-lifecycle.ts'
import { TEMPLATES_ROOT } from './templates.ts'

const EXAMPLE = 'blank-starter'
const GAME = `${TEMPLATES_ROOT}/${EXAMPLE}/game-project.json`

/** An open game that lost `losses` in turn, one per save; the last one stays. */
function openGame(losses: (string | null)[], answer: boolean, hasDays = false) {
  const documents = GLib.dir_make_tmp('pixelrpg-leave-XXXXXX')
  const asked: string[] = []
  const done: string[] = []
  const notices: string[] = []
  const offers: string[] = []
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
    showToast: () => () => {},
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
    invalidateEngine: noted('invalidateEngine'),
    disposeEngine: noted('disposeEngine'),
    leaveSession: async () => void done.push('leaveSession'),
    detachCollab: noted('detachCollab'),
  }
  const lifecycle = new ProjectLifecycle(
    ctx,
    () => documents,
    () => 'en',
    () => {},
  )
  const written = () => GLib.file_test(`${documents}/PixelRPG`, GLib.FileTest.EXISTS)
  return { lifecycle, asked, done, written, notices, offers }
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
