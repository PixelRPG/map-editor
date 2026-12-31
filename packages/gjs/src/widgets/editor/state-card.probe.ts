/** The widget half of `state-card.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import {
  BUILT_IN_COMPONENT_SPECS,
  type ComponentData,
  type EntityDefinition,
  type EntityState,
  type SpriteSetData,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { textureOf } from '../cast/drawing-picture.ts'
import { EntityComponentsEditor } from './entity-components-editor.ts'
import { StateCard } from './state-card.ts'
import { TileSheet } from './tile-sheet.ts'

export { hasDisplay } from './pixel-probe.ts'

const PICTURES = 4
const PX = 4

/** Four pictures side by side. */
function garden(): GdkSpriteSetResource {
  const [width, height] = [PICTURES * PX, PX]
  const sprites = Array.from({ length: PICTURES }, (_one, id) => ({ id, col: id, row: 0 }))
  const size = { spriteWidth: PX, spriteHeight: PX, columns: PICTURES, rows: 1 }
  const data = { id: 'garden', name: 'Garden', ...size, sprites } as unknown as SpriteSetData
  const pixels = new Uint8Array(width * height * 4).fill(200)
  return GdkSpriteSetResource.fromTexture(data, textureOf({ data: pixels, width, height }))
}

export const picture = (spriteId: number, more: object = {}): ComponentData => ({
  type: 'visual',
  spriteSetId: 'garden',
  spriteId,
  ...more,
})

function* below(widget: Gtk.Widget): Generator<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* below(child)
}

const isShown = (widget: Gtk.Widget | undefined) => widget?.get_visible() === true

/** The page of a thing with `states`, which looks like `usual` otherwise. */
export function openThing(usual: ComponentData[], states: EntityState[], isOnMap = false) {
  Adw.init()
  const editor = new EntityComponentsEditor()
  const window = new Adw.Window({ content: editor, defaultWidth: 360, defaultHeight: 640 })
  const sheet = garden()
  let thing: EntityDefinition = { id: 'chest', name: 'Chest', components: usual, states }
  let changes = 0
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setRefOptions({
    appearances: [{ value: 'garden', label: 'Garden' }],
    flags: [{ value: 'opened', label: 'Opened', kind: 'yes-no' }],
    pictureSheet: async (id) => (id === 'garden' ? sheet : null),
  })
  editor.setStatesFixed(isOnMap)
  editor.setEntity(thing)
  editor.connect('entity-changed', (_editor: EntityComponentsEditor, json: string) => {
    thing = JSON.parse(json) as EntityDefinition
    changes += 1
    // As the pages do: what was stored comes back.
    editor.setEntity(thing)
  })
  window.present()

  const card = (id: string) => {
    const cards = [...below(editor)].filter((widget) => widget instanceof StateCard)
    return cards[(thing.states ?? []).findIndex((state) => state.id === id)] as StateCard
  }
  const row = (id: string) =>
    [...below(card(id))].find((one) => one instanceof Adw.ActionRow && one.title === 'Picture') as Adw.ActionRow
  const asUsual = (id: string) =>
    [...below(row(id))].find((one) => one instanceof Gtk.Button && one.tooltipText === 'Look as usual') as Gtk.Button
  return {
    states: () => thing.states,
    changes: () => changes,
    /** What the row says, and whether one can go back to the usual look or choose another there. */
    row: (id: string) => ({
      says: row(id).subtitle,
      canGoBack: isShown(asUsual(id)),
      canChoose: row(id).activatable,
    }),
    saysNumber: (id: string) => until(() => /\d/.test(row(id).subtitle ?? '')),
    /** Whether the rest of the card can be changed. */
    canChangeWhen: (id: string) => card(id)['_row'].activatable,
    lookAsUsual(id: string) {
      asUsual(id).grab_focus()
      asUsual(id).emit('clicked')
      return window.get_focus() === row(id)
    },
    async choose(id: string, spriteId: number) {
      row(id).emit('activated')
      const tiles = () => {
        const dialog = window.get_visible_dialog()
        return dialog && ([...below(dialog)].find((one) => one instanceof TileSheet) as TileSheet | undefined)
      }
      await until(() => tiles()?.get_mapped() === true)
      tiles()?.emit('tile-selected', spriteId)
      await until(() => window.get_visible_dialog() === null)
    },
    /** What the page above the cards says of them. */
    words: () => [...below(editor)].flatMap((one) => (one instanceof Gtk.Label && one.get_mapped() ? one.label : [])),
    close: () => window.destroy(),
  }
}
