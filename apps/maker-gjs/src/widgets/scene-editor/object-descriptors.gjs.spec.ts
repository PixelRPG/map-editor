import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { buildBrushOptions } from './object-descriptors.ts'

export default async () => {
  await on('Gjs', async () => {
    Gtk.init_check()
    if (!Gdk.Display.get_default()) {
      await it.skip('needs a display: the things to choose from')
      return
    }

    await describe('the things to choose from', async () => {
      await it('show the sign of the map for a thing without a picture, and no plain box', async () => {
        const defs = ['spawn-point', 'teleport'].map((type) => ({ id: type, name: type, components: [{ type }] }))
        const sizes = buildBrushOptions(defs, new Map()).map(({ paintable }) => [
          paintable?.get_intrinsic_width(),
          paintable?.get_intrinsic_height(),
        ])
        expect(sizes).toStrictEqual([
          [64, 64],
          [64, 64],
        ])
      })

      await it('stand in the order of the Library, people first', async () => {
        const def = (id: string, category?: string) => ({
          id,
          name: id,
          components: [],
          ...(category && { editorData: { category } }),
        })
        const defs = [def('chest'), def('aunt', 'npc'), def('sign'), def('uncle', 'npc')]
        expect(buildBrushOptions(defs, new Map()).map(({ id }) => id)).toStrictEqual(['aunt', 'uncle', 'chest', 'sign'])
      })
    })
  })
}
