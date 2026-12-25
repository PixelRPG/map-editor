/** Asking for another size of a map. GJS only: it builds the dialog. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { MapPreview } from '@pixelrpg/gjs'

import type { CutBlock } from '../../services/map-size.ts'
import { type MapSizeAnswer, presentMapSizeDialog } from './map-size-dialog.ts'

const NOTHING = { things: 0, tiles: 0, zones: 0 }

function* widgetsIn(root: Gtk.Widget): Generator<Gtk.Widget> {
  yield root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) yield* widgetsIn(child)
}

/** A map of 20 x 14 where everything left of column 2 cannot go, and all else holds a thing per column. */
function ask(change?: { top: number; bottom: number; left: number; right: number }) {
  const window = new Adw.Window()
  const answers: MapSizeAnswer[] = []
  const block: CutBlock = { kind: 'arrival', from: 'Cave' }
  presentMapSizeDialog(
    window,
    {
      name: 'Village',
      map: { columns: 20, rows: 14 },
      preview: new MapPreview(),
      change,
      check: ({ columns, origin }) => ({
        loss: { ...NOTHING, things: Math.max(0, 20 - columns) },
        block: (origin?.x ?? 0) > 1 ? block : null,
      }),
    },
    (answer) => answers.push(answer),
  )
  const dialog = window.get_visible_dialog() as Adw.AlertDialog
  const widgets = [...widgetsIn(dialog)]
  const rows = widgets.filter((widget) => widget instanceof Adw.SpinRow)
  return {
    answers,
    rows,
    says: () => widgets.flatMap((widget) => (widget instanceof Gtk.Label ? [widget.get_label()] : [])),
    canChange: () => dialog.get_response_enabled('change'),
    answer: (response: string) => dialog.emit('response', response),
    close: () => {
      dialog.force_close()
      window.destroy()
    },
  }
}

export default async () => {
  await on('Gjs', async () => {
    Gtk.init_check()
    if (!Gdk.Display.get_default()) {
      await it.skip('needs a display: asking for another size of a map')
      return
    }
    Adw.init()

    await describe('asking for another size of a map', async () => {
      await it('says what goes and gives back the four numbers', async () => {
        const dialog = ask()
        const [top, , left, right] = dialog.rows
        expect(dialog.canChange()).toBe(false)
        top.set_value(3)
        expect(dialog.says()).toContain('20 × 14 → 20 × 17')
        right.set_value(-2)
        expect(dialog.says()).toContain('2 things go')
        expect(dialog.canChange()).toBe(true)
        left.set_value(-1)
        dialog.answer('change')
        expect(dialog.answers).toStrictEqual([
          { change: { top: 3, bottom: 0, left: -1, right: -2 }, loss: { ...NOTHING, things: 3 } },
        ])
        dialog.close()
      })

      await it('cannot be agreed to while somebody would arrive outside', async () => {
        const dialog = ask({ top: 0, bottom: 0, left: -2, right: 0 })
        expect(dialog.says()).toContain('A door on “Cave” leads there. Let it lead somewhere else first.')
        expect(dialog.canChange()).toBe(false)
        dialog.rows[2].set_value(-1)
        expect(dialog.canChange()).toBe(true)
        dialog.close()
      })

      await it('says what a number takes away while it is typed', async () => {
        const dialog = ask()
        dialog.rows[3].set_text('-4')
        expect(dialog.rows[3].get_value()).toBe(0)
        expect(dialog.says()).toContain('4 things go')
        dialog.answer('change')
        expect(dialog.answers[0].change.right).toBe(-4)
        dialog.close()
      })

      await it('leaves one tile, whatever the other side takes', async () => {
        const dialog = ask()
        const [, , left, right] = dialog.rows
        right.set_value(-12)
        left.set_value(-500)
        expect(left.get_value()).toBe(-7)
        right.set_value(500)
        expect(right.get_value()).toBe(499)
        dialog.close()
      })
    })
  })
}
