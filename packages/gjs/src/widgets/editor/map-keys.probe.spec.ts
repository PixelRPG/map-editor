/**
 * What the keys of the map ask of its cursor, and where Tab leads. Needs GTK
 * and a display, so it skips (counted as ignored) without them.
 */

import type { MapCursorAsk } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import type { RunFocusRig } from './run-focus.probe.ts'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the keyboard on the map', async () => {
    const display = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./run-focus.probe.ts') : null
    if (!display?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: only a window has a focus')
      return
    }
    const { openDialog, withRunFocusRig } = probe
    const Gdk = (await import('@girs/gdk-4.0')).default
    const {
      KEY_Escape,
      KEY_F10,
      KEY_Menu,
      KEY_ISO_Left_Tab,
      KEY_Return,
      KEY_Right,
      KEY_Shift_L,
      KEY_space,
      KEY_Tab,
      KEY_Up,
    } = Gdk
    const { CONTROL_MASK, SHIFT_MASK } = Gdk.ModifierType

    /** A cursor that remembers what it was asked, and is shown as the engine's is. */
    const withMap = (use: (rig: RunFocusRig, asked: () => string[]) => void) =>
      withRunFocusRig((rig) => {
        let asked: string[] = []
        let shown = false
        rig.editor.setMapCursor({
          mapCursor: (ask: MapCursorAsk) => {
            if (ask.kind === 'step') asked.push(`${ask.held ? 'held ' : ''}${ask.dx},${ask.dy}`)
            else if (ask.kind !== 'let-go' || shown) asked.push(ask.kind)
            if (ask.kind !== 'let-go') shown = ask.kind !== 'hide'
            return shown ? { x: 1, y: 2 } : null
          },
          words: () => 'Grass',
        })
        rig.click(rig.button)
        rig.settle()
        asked = []
        use(rig, () => asked.splice(0))
      })

    await it('goes from tile to tile and taps, once however long the key is held', async () => {
      withMap((rig, asked) => {
        rig.click(rig.canvas)
        expect(asked()).toStrictEqual([])
        for (const key of [KEY_Right, KEY_Up, KEY_Return, KEY_Return, KEY_space]) expect(rig.key(key)).toBe(true)
        rig.keyUp(KEY_Return)
        rig.key(KEY_space)
        expect(asked()).toStrictEqual(['1,0', '0,-1', 'press', 'press'])
      })
    })

    await it('holds the button with Shift until that is let go', async () => {
      withMap((rig, asked) => {
        rig.click(rig.canvas)
        rig.key(KEY_Right, SHIFT_MASK)
        rig.keyUp(KEY_Shift_L)
        expect(asked()).toStrictEqual(['held 1,0', 'let-go'])
      })
    })

    await it('opens the menu of a thing', async () => {
      withMap((rig, asked) => {
        rig.click(rig.canvas)
        expect(rig.key(KEY_Menu)).toBe(true)
        expect(rig.key(KEY_F10, SHIFT_MASK)).toBe(true)
        expect(rig.key(KEY_F10)).toBe(false)
        expect(asked()).toStrictEqual(['menu', 'menu'])
      })
    })

    await it('leaves the other keys alone, and all of them beside the map', async () => {
      withMap((rig, asked) => {
        expect(rig.key(KEY_Right)).toBe(false)
        rig.click(rig.canvas)
        expect(rig.key(KEY_Right, CONTROL_MASK)).toBe(false)
        expect(rig.key(KEY_Escape)).toBe(false)
        expect(asked()).toStrictEqual([])
      })
    })

    await it('leads into the map and out of it, both ways', async () => {
      withMap((rig, asked) => {
        rig.tabTo(rig.canvas)
        expect(asked()).toStrictEqual(['show'])
        expect(rig.key(KEY_Tab)).toBe(true)
        expect(rig.focus()).not.toBe('game')
        expect(rig.window.focus_visible).toBe(true)
        expect(asked()).toStrictEqual(['let-go', 'hide'])
        rig.tabTo(rig.canvas)
        expect(rig.key(KEY_ISO_Left_Tab, SHIFT_MASK)).toBe(true)
        expect(rig.focus()).not.toBe('game')
      })
    })

    await it('has its cursor again after a dialog, but not after a click', async () => {
      withMap((rig, asked) => {
        rig.click(rig.canvas)
        rig.key(KEY_Right)
        const dialog = openDialog(rig)
        expect(rig.focus()).toBe('dialog')
        asked()
        dialog.force_close()
        rig.settle()
        if (rig.focus() !== 'game') rig.canvas.grab_focus()
        expect(asked()).toStrictEqual(['show'])
        rig.click(rig.button)
        rig.click(rig.canvas)
        expect(asked()).toStrictEqual(['let-go', 'hide'])
      })
    })

    await it('belongs to the game in a run, and to the map again after it', async () => {
      withMap((rig, asked) => {
        rig.editor.setPlaying(true)
        expect(rig.focus()).toBe('game')
        asked()
        expect(rig.key(KEY_Right)).toBe(false)
        expect(asked()).toStrictEqual([])
        rig.editor.setPlaying(false)
        expect(rig.key(KEY_Right)).toBe(true)
        expect(asked()).toStrictEqual(['1,0'])
      })
    })
  })
}
