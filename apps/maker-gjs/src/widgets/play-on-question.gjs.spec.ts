import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'
import { RETURN_MS } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { hasDisplay } from './display.probe.ts'
import { askToPlayOn, buildPlayOnDialog, type RunToGoOnWith } from './play-on-question.ts'

const names = (...friends: Array<string | null>) => friends.map((name) => ({ name }))
const run = (agoMs: number, friends = names('Ben'), isBuilding = false): RunToGoOnWith => {
  const aliveAt = Date.now() - agoMs
  const save = { savedAt: new Date(aliveAt).toISOString() }
  return { gameName: '$& Garden', friends, aliveAt, isBuilding, save }
}
const said = (one: RunToGoOnWith) => buildPlayOnDialog(one).get_body().split('\n\n')

/** By their words: whoever presses one closes the dialog, too. */
function buttonsIn(widget: Gtk.Widget, found = new Map<string, Gtk.Button>()): Map<string, Gtk.Button> {
  if (widget instanceof Gtk.Button) found.set(widget.get_label() ?? '', widget)
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) buttonsIn(child, found)
  return found
}

export default async () => {
  await describe('the question whether to keep playing', async () => {
    if (!hasDisplay()) {
      await it.skip('needs a display')
      return
    }
    await it('says which game, and that a No closes it', async () => {
      const dialog = buildPlayOnDialog(run(1000))
      expect(dialog.get_body().startsWith('“$& Garden” closed in the middle of playing.')).toBe(true)
      expect([dialog.get_close_response(), dialog.get_default_response()]).toStrictEqual(['no', 'yes'])
      dialog.force_close()
    })

    await it('says that what was built is there when it happened while they built', async () => {
      const [what, who] = said(run(1000, names('Ben'), true))
      expect(what?.startsWith('“$& Garden” closed while you were building. What you built is still there.')).toBe(true)
      expect(what?.includes('%')).toBe(false)
      expect(who).toBe('Ben is looking for you and comes back without knocking.')
    })

    await it('says how whoever was in comes back', async () => {
      const [soon, late] = [1000, RETURN_MS + 1000]
      expect(said(run(soon))[1]).toBe('Ben is looking for you and comes back without knocking.')
      expect(said(run(late))[1]).toBe('Ben can knock again then.')
      expect(said(run(soon, names('Ben', 'Lea')))[1]).toBe(
        'Your friends are looking for you and come back by themselves.',
      )
      expect(said(run(late, names('Ben', 'Lea')))[1]).toBe('Your friends can knock again then.')
      expect(said(run(late, names(null)))[1]).toBe('Somebody can knock again then.')
      expect(said(run(soon, names())).length).toBe(1)
    })

    await it('is still right when it stands there until they do not look any more', async () => {
      const dialog = buildPlayOnDialog(run(RETURN_MS - 100))
      expect(dialog.get_body().endsWith('comes back without knocking.')).toBe(true)
      await until(() => dialog.get_body().endsWith('can knock again then.'))
      dialog.force_close()
    })

    await it('is a No when it is closed in any other way, and a Yes only when that is pressed', async () => {
      const window = new Adw.ApplicationWindow({ default_width: 360, default_height: 640 })
      window.present()
      const answers: boolean[] = []
      for (const press of ['Keep playing', 'Not now', null]) {
        const answer = askToPlayOn(window, run(1000))
        const dialog = window.get_visible_dialog() as Adw.AlertDialog
        await until(() => dialog.get_mapped())
        if (press) buttonsIn(dialog).get(press)?.emit('clicked')
        else dialog.force_close()
        answers.push(await answer)
      }
      expect(answers).toStrictEqual([true, false, false])
      window.destroy()
    })

    await it('gives Enter to "Keep playing", however wide the window is', async () => {
      for (const width of [360, 1280]) {
        const window = new Adw.ApplicationWindow({ default_width: width, default_height: 680 })
        window.present()
        await until(() => window.get_width() === width)
        const answer = askToPlayOn(window, run(1000))
        await until(() => window.get_focus() instanceof Gtk.Button)
        window.get_focus()?.activate()
        expect(await answer).toBe(true)
        window.destroy()
      }
    })

    await it('still does when the window gets another size meanwhile, and no button has the focus any more', async () => {
      const window = new Adw.ApplicationWindow({ default_width: 1280, default_height: 680 })
      window.present()
      await until(() => window.get_width() === 1280)
      const answer = askToPlayOn(window, run(1000))
      await until(() => window.get_focus() instanceof Gtk.Button)
      window.set_default_size(360, 680)
      await until(() => !(window.get_focus() instanceof Gtk.Button))
      const dialog = window.get_visible_dialog() as Adw.AlertDialog
      const controllers = dialog.observe_controllers()
      for (let at = 0; at < controllers.get_n_items(); at++) {
        const keys = controllers.get_item(at)
        if (keys instanceof Gtk.EventControllerKey) keys.emit('key-pressed', Gdk.KEY_Return, 0, 0)
      }
      expect(await answer).toBe(true)
      window.destroy()
    })
  })
}
