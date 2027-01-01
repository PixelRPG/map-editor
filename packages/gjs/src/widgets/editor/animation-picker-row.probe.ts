/** The widget half of `animation-picker-row.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS, type ComponentData, type SpriteSetData } from '@pixelrpg/engine'
import { until, watched } from '@pixelrpg/engine/until'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { textureOf } from '../cast/drawing-picture.ts'
import { ComponentInspector } from './component-inspector.ts'

export { hasDisplay } from './pixel-probe.ts'

const frames = [1, 0].map((spriteId) => ({ spriteId, duration: 50 }))

/** Two pictures of 4 px; `moves` = with an animation of the set and one of a figure. */
function sheet(moves: boolean): GdkSpriteSetResource {
  const data = {
    id: 'bell',
    name: 'Bell',
    spriteWidth: 4,
    spriteHeight: 4,
    columns: 2,
    rows: 1,
    sprites: [0, 1].map((id) => ({ id, col: id, row: 0 })),
    ...(moves ? { animations: [{ id: 'ring', frames }], characterAnimations: [{ id: 'walk-down', frames }] } : {}),
  } as unknown as SpriteSetData
  return GdkSpriteSetResource.fromTexture(data, textureOf({ data: new Uint8Array(128).fill(90), width: 8, height: 4 }))
}

function rowsIn(root: Gtk.Widget): Adw.ActionRow[] {
  const found = root instanceof Adw.ActionRow ? [root] : []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) found.push(...rowsIn(child))
  return found
}

const imageIn = (root: Gtk.Widget): Gtk.Image | null => {
  if (root instanceof Gtk.Image && root.get_paintable()) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const image = imageIn(child)
    if (image) return image
  }
  return null
}

/** The page of a thing that looks like a bell, whose animation is `stored`. */
export async function openAnimatedThing(stored: string | undefined, moves = true) {
  Adw.init()
  const inspector = new ComponentInspector()
  const written: ComponentData[] = []
  // The row with the picture asks for it, and the row below for what it can do.
  const pictureSheet = watched(async () => sheet(moves))
  inspector.setRefOptions({
    appearances: [{ value: 'bell', label: 'Bell' }],
    pictureSheet,
  })
  inspector.connect('data-changed', (_i: ComponentInspector, json: string) => {
    written.push(JSON.parse(json))
  })
  inspector.setSpec(BUILT_IN_COMPONENT_SPECS.visual)
  inspector.setData({ type: 'visual', spriteSetId: 'bell', spriteId: 0, ...(stored ? { animationId: stored } : {}) })
  const window = new Adw.Window({ default_width: 400, default_height: 600, content: inspector })
  window.present()
  const row = () => rowsIn(inspector).find((r) => r.get_title() === 'Animation') ?? null
  await until(pictureSheet.isAnswered)
  return {
    written,
    /** Whether the pictures that were asked for are there, and the rows say so. */
    isRead: pictureSheet.isAnswered,
    /** What the row says; `null` while it does not ask. */
    says: () => (row()?.get_visible() ? row()?.get_subtitle() : null),
    /** What the row "Picture" above it says. */
    picture: () =>
      rowsIn(inspector)
        .find((r) => r.get_title() === 'Picture')
        ?.get_subtitle(),
    /** Open the list: its rows, and whether the picture of the second one moves. */
    async list() {
      row()?.activate()
      const dialog = () => window.get_visible_dialog()
      await until(() => dialog()?.get_mapped() === true)
      const rows = rowsIn(dialog() as Adw.Dialog)
      const image = imageIn(rows[1])
      const first = image?.get_paintable()
      const settings = Gtk.Settings.get_default()
      if (image && settings?.gtk_enable_animations) await until(() => image.get_paintable() !== first)
      return rows.map((r) => [r.get_title(), r.get_subtitle() ?? ''])
    },
    choose(title: string) {
      const dialog = window.get_visible_dialog()
      if (dialog)
        rowsIn(dialog)
          .find((r) => r.get_title() === title)
          ?.activate()
    },
    close: () => window.destroy(),
  }
}
