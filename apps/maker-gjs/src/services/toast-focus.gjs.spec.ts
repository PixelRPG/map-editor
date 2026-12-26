import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'
import { SignalScope } from '@pixelrpg/gjs'

import { hasDisplay } from '../widgets/display.probe.ts'

export default async () => {
  await describe('the keyboard and a message', async () => {
    if (!hasDisplay()) {
      await it.skip('needs a display: where the keyboard goes')
      return
    }
    const { keepFocusOutOfToasts } = await import('./toast-focus.ts')

    const setUp = async (inDialog = false) => {
      const page = new Gtk.Box()
      const [stays, goes] = [new Gtk.Button({ label: 'stays' }), new Gtk.Button({ label: 'goes' })]
      page.append(stays)
      page.append(goes)
      const overlay = new Adw.ToastOverlay({ child: page })
      const size = { defaultWidth: 400, defaultHeight: 300 }
      const window = inDialog ? new Adw.ApplicationWindow(size) : new Gtk.Window({ child: overlay, ...size })
      const behind = new Gtk.Button({ label: 'behind' })
      if (window instanceof Adw.ApplicationWindow) window.set_content(behind)
      const dialog = inDialog ? new Adw.Dialog({ child: overlay }) : null
      const signals = new SignalScope()
      keepFocusOutOfToasts(window, () => (inDialog ? behind : page), signals)
      window.present()
      dialog?.present(window)
      overlay.add_toast(new Adw.Toast({ title: 'Undid it', buttonLabel: 'Undo', timeout: 0 }))
      const buttonOfToast = () => {
        const toast = page.get_next_sibling()
        const find = (at: Gtk.Widget | null | undefined): Gtk.Widget | null => {
          if (!at || at instanceof Gtk.Button) return at ?? null
          for (let child = at.get_first_child(); child; child = child.get_next_sibling()) {
            const found = find(child)
            if (found) return found
          }
          return null
        }
        return find(toast)
      }
      await until(() => buttonOfToast()?.get_mapped() === true)
      const press = (key: number) => {
        const controllers = (dialog ?? window).observe_controllers()
        for (let i = 0; i < controllers.get_n_items(); i++) {
          const one = controllers.get_item(i)
          if (one instanceof Gtk.EventControllerKey && one.get_propagation_phase() === Gtk.PropagationPhase.CAPTURE)
            one.emit('key-pressed', key, 0, 0 as Gdk.ModifierType)
        }
      }
      const close = () => {
        signals.disconnectAll()
        window.destroy()
      }
      return { window, stays, goes, buttonOfToast, press, close }
    }

    for (const inDialog of [false, true]) {
      await it(`gives it back to the ${inDialog ? 'dialog' : 'page'} when nobody walked there`, async () => {
        const { window, stays, goes, buttonOfToast, close } = await setUp(inDialog)
        goes.grab_focus()
        buttonOfToast()?.grab_focus()
        await until(() => window.get_focus() === stays)
        close()
      })
    }

    for (const inDialog of [false, true]) {
      await it(`leaves it to somebody who walked there with a key${inDialog ? ' in a dialog' : ''}`, async () => {
        const { window, buttonOfToast, press, close } = await setUp(inDialog)
        press(Gdk.KEY_Tab)
        buttonOfToast()?.grab_focus()
        // Longer than the idle that would send it back.
        await new Promise<void>((resolve) => setTimeout(resolve, 100))
        expect(window.get_focus()).toBe(buttonOfToast())
        close()
      })
    }
  })
}
