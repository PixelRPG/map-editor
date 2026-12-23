/**
 * Where the keys go while a run is on. Needs GTK and a display, so it skips
 * (counted as ignored) without them.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the keyboard during a run', async () => {
    const display = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./run-focus.probe.ts') : null
    if (!display?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: only a window has a focus')
      return
    }
    const { openDialog, withRunFocusRig } = probe
    const { KEY_Left, KEY_Right, KEY_Tab } = (await import('@girs/gdk-4.0')).default

    await it('goes to the game as a run begins, also out of a text field', async () => {
      withRunFocusRig((rig) => {
        rig.click(rig.entry)
        rig.editor.setPlaying(true)
        expect(rig.focus()).toBe('game')
      })
    })

    await it('goes back to the game after a click on any button, the ones of the pill too', async () => {
      withRunFocusRig((rig) => {
        rig.editor.setPlaying(true)
        rig.click(rig.editor._restart_button)
        rig.editor.setPlaying(true)
        expect(rig.focus()).toBe('game')
        for (const button of [rig.editor._memory_button, rig.button]) {
          rig.click(button)
          expect(rig.focus()).toBe('game')
        }
      })
    })

    await it('stays in a text field that is being edited, and leaves it when its panel closes', async () => {
      withRunFocusRig((rig) => {
        rig.editor.setPlaying(true)
        rig.click(rig.entry)
        expect(rig.focus()).toBe('entry')
        rig.panel.set_visible(false)
        expect(rig.focus()).toBe('game')
      })
    })

    await it('stays in an open menu, and comes back when that closes', async () => {
      withRunFocusRig((rig) => {
        rig.editor.setPlaying(true)
        rig.click(rig.menu)
        rig.menu.popup()
        expect(rig.focus()).toBe('popover')
        rig.menu.popdown()
        expect(rig.focus()).toBe('game')
      })
    })

    await it('stays in a dialog, and comes back when that closes', async () => {
      withRunFocusRig((rig) => {
        rig.editor.setPlaying(true)
        const dialog = openDialog(rig)
        // Not `dialog`: a display that draws no frames never builds its content up.
        expect(rig.focus() === 'game').toBe(false)
        dialog.force_close()
        expect(rig.focus()).toBe('game')
      })
    })

    await it('stays where Tab went, so that Enter and Space press that button', async () => {
      withRunFocusRig((rig) => {
        rig.editor.setPlaying(true)
        rig.focus()
        rig.tabTo(rig.button)
        expect(rig.focus()).toBe('button')
        rig.tabTo(rig.menu)
        rig.menu.popup()
        // On such a display GTK takes the focus out of the menu again.
        expect(['popover', 'menu']).toContain(rig.focus())
        rig.menu.popdown()
        expect(rig.focus()).toBe('menu')
      })
    })

    await it('leads out of the game with Tab, and leaves the game its arrows', async () => {
      withRunFocusRig((rig) => {
        rig.editor.setPlaying(true)
        expect(rig.focus()).toBe('game')
        expect(rig.key(KEY_Left)).toBe(false)
        rig.button.grab_focus()
        expect(rig.focus()).toBe('game')
        expect(rig.key(KEY_Tab)).toBe(true)
        expect(rig.focus() === 'game').toBe(false)
        expect(rig.window.get_focus_visible()).toBe(true)
        expect(rig.key(KEY_Right)).toBe(false)
      })
    })

    await it('goes to the game when the editor is shown again, and nowhere after Stop', async () => {
      withRunFocusRig((rig) => {
        rig.editor.setPlaying(true)
        rig.showOther(true)
        rig.click(rig.button)
        expect(rig.focus()).toBe('button')
        rig.showOther(false)
        expect(rig.focus()).toBe('game')
        rig.editor.setPlaying(false)
        rig.click(rig.button)
        expect(rig.focus()).toBe('button')
        expect(rig.key(KEY_Tab)).toBe(false)
      })
    })
  })
}
