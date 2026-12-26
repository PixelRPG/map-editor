/** "Join a game": what a person sees while a code is tried. GJS only: it builds the dialog. */

import Gdk from '@girs/gdk-4.0'
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it, on } from '@gjsify/unit'

import type { JoinDialog } from '../widgets/join-dialog.ts'
import { JoinController, type JoinSurface } from './join-controller.ts'

const GAME = { name: 'Demo', host: '', address: '10.0.0.7', port: 9999, txt: { project: 'Demo' } }

function* within(widget: Gtk.Widget): Generator<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

/** The dialog over an empty window; a join waits until `answer` is called. */
function rig() {
  const log: string[] = []
  let answer: (surface: (on: JoinSurface) => void) => void = () => {}
  const wait = async (what: string, surface: JoinSurface) => {
    log.push(what)
    const down = surface.progress('')
    answer = (then) => {
      down()
      then(surface)
    }
  }
  const window = new Adw.Window()
  const controller = new JoinController({
    getParentWindow: () => window,
    hasOpenGame: () => true,
    getNearby: () => [GAME],
    setLooking: (looking) => void log.push(looking ? 'look' : 'look away'),
    joinCode: (code, surface) => wait(code, surface),
    joinGame: (service, surface) => wait(service.name, surface),
    callOff: () => void log.push('call off'),
  })
  return { log, window, controller, answer: (then: (surface: JoinSurface) => void) => answer(then) }
}

const enter = (dialog: JoinDialog, code: string) => {
  dialog.code = code
  dialog.emit('code-entered', code)
}

export default async () => {
  await on('Gjs', async () => {
    Gtk.init_check()
    if (!Gdk.Display.get_default()) {
      await it.skip('needs a display: joining a game')
      return
    }
    Adw.init()

    await describe('Join a game', async () => {
      await it('keeps a code that was not found, says so and lets it be mended', async () => {
        const { controller, window, answer } = rig()
        const dialog = controller.present()
        enter(dialog, 'ukiu8fi3')
        expect(dialog.busy).toBe(true)
        answer((surface) => surface.problem('No game found.'))
        expect(dialog.busy).toBe(false)
        expect(dialog.code).toBe('ukiu8fi3')
        expect(dialog.problem).toBe('No game found.')
        enter(dialog, 'ukiu8fi4')
        expect(dialog.problem).toBe(null)
        window.destroy()
      })

      await it('starts at once with the code of a link', async () => {
        const { controller, window, log } = rig()
        expect(controller.present('ukiu8fi3').code).toBe('ukiu8fi3')
        expect(log).toStrictEqual(['look', 'ukiu8fi3'])
        window.destroy()
      })

      await it('moves nothing when a game nearby comes or goes', async () => {
        const { controller, window } = rig()
        const dialog = controller.present()
        const rows = () => [...within(dialog)].filter((row) => row instanceof Adw.ActionRow && row.get_visible())
        const height = () => dialog.get_child()?.measure(Gtk.Orientation.VERTICAL, 400)[1]
        const [demo] = rows() as Adw.ActionRow[]
        controller.added({ ...GAME, name: 'Second', txt: { project: 'Second' } })
        const before = [rows(), height()]
        controller.removed('Demo')
        expect([rows(), height()]).toStrictEqual(before)
        expect(demo.get_sensitive()).toBe(false)
        controller.added({ ...GAME, txt: { project: 'Demo 2' } })
        expect(rows()).toStrictEqual(before[0])
        expect([demo.get_title(), demo.get_sensitive()]).toStrictEqual(['Demo 2', true])
        window.destroy()
      })

      await it('has the games below the code, so that a found one pushes nothing away', async () => {
        const { controller, window } = rig()
        const dialog = controller.present()
        const [first] = [...within(dialog)].filter((row) => row instanceof Adw.PreferencesRow)
        expect(first instanceof Adw.EntryRow).toBe(true)
        expect(dialog.get_follows_content_size()).toBe(false)
        window.destroy()
      })

      await it('stops the join when the dialog is closed on the way, and not after it worked', async () => {
        const { controller, window, log, answer } = rig()
        controller.present('ukiu8fi3').emit('closed')
        expect(log).toStrictEqual(['look', 'ukiu8fi3', 'look away', 'call off'])
        log.length = 0
        const dialog = controller.present('ukiu8fi3')
        answer(() => dialog.emit('closed'))
        expect(log).toStrictEqual(['look', 'ukiu8fi3', 'look away'])
        window.destroy()
      })
    })
  })
}
