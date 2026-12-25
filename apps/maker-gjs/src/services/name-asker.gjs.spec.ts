/** What others in the network read about a person who never typed a name. GJS only: it builds the dialog. */

import Gdk from '@girs/gdk-4.0'
import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { CollabIdentityService } from './collab-identity.service.ts'
import { NameAsker } from './name-asker.ts'

function newcomer(): CollabIdentityService {
  const identity = new CollabIdentityService()
  identity.init(null)
  identity.setPeerId('peer-abc')
  return identity
}

export default async () => {
  await on('Gjs', async () => {
    await describe('the name of somebody who has not chosen one', async () => {
      await it('is not the name of the computer’s account', async () => {
        const { displayName, suggestedName, hasChosenName } = newcomer()
        expect(hasChosenName).toBe(false)
        expect(displayName).toBe(suggestedName)
        expect([GLib.get_real_name(), GLib.get_user_name(), ''].includes(displayName)).toBe(false)
      })
    })

    Gtk.init_check()
    if (!Gdk.Display.get_default()) {
      await it.skip('needs a display: asking for a name')
      return
    }
    Adw.init()

    await describe('asking for a name', async () => {
      await it('asks once, and the suggestion counts as an answer', async () => {
        const identity = newcomer()
        const asker = new NameAsker()
        const window = new Adw.Window()
        const answer = async (response: string) => {
          const asked = asker.ask(window, identity)
          const dialog = window.get_visible_dialog() as Adw.AlertDialog | null
          dialog?.emit('response', response)
          dialog?.force_close()
          return [dialog !== null, await asked]
        }
        expect(await answer('cancel')).toStrictEqual([true, false])
        expect(identity.hasChosenName).toBe(false)
        expect(await answer('ok')).toStrictEqual([true, true])
        expect(identity.displayName).toBe(identity.suggestedName)
        expect(identity.hasChosenName).toBe(true)
        expect(await answer('ok')).toStrictEqual([false, true])
        window.destroy()
      })
    })
  })
}
