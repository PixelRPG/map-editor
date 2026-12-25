/** The widget half of `discard.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import type { CharacterDefinition } from '@pixelrpg/engine'
import { SAMPLE_SCENES } from '../__demo__/world-sample.ts'
import { ActionDirectionMatrix } from '../widgets/cast/action-direction-matrix.ts'
import { CardGallery } from '../widgets/common/card-gallery.ts'
import type { GalleryCard } from '../widgets/common/gallery-card.ts'
import { entryRow, spinRow } from '../widgets/common/preference-rows.ts'
import { AtlasCanvas } from '../widgets/editor/atlas-canvas.ts'
import { BrushPage } from '../widgets/editor/brush-page.ts'
import type { LayerRow } from '../widgets/editor/layer-row.ts'
import { LayersPage } from '../widgets/editor/layers-page.ts'
import { discard } from './discard.ts'
import { countAlive } from './live-count.probe.ts'

export { hasDisplay } from '../widgets/editor/pixel-probe.ts'

const ROUNDS = 10

/** Cards of one gallery that stayed after the gallery was filled anew. */
export function cardsAlive(): Promise<number> {
  Adw.init()
  const gallery = new CardGallery()
  gallery.reorderable = true
  const { _cardsById: cards } = gallery as unknown as { _cardsById: Map<string, GalleryCard> }
  return countAlive(ROUNDS, () => {
    gallery.setItems([{ id: 'a', title: 'A', subtitle: '', renamable: true, deletable: true }])
    const card = cards.get('a') as GalleryCard
    gallery.setItems([])
    return card
  })
}

/** Pictures of ground brushes that stayed after the row of brushes was filled for another sheet. */
export function brushPicturesAlive(): Promise<number> {
  Adw.init()
  const page = new BrushPage()
  const { _terrain_chips: chips } = page as unknown as { _terrain_chips: Adw.ToggleGroup }
  return countAlive(ROUNDS, () => {
    page.setTerrains([{ id: 'water', name: 'Water', tiles: [], tilePx: 16 }], null)
    const picture = chips.get_toggle(0)?.get_child()?.get_first_child() as object
    page.setTerrains([], null)
    return picture
  })
}

/** Rows of the animation table that stayed after it was drawn anew. */
export function animationRowsAlive(): Promise<number> {
  Adw.init()
  const table = new ActionDirectionMatrix()
  const { _rowsById: rows } = table as unknown as { _rowsById: Map<string, Adw.ActionRow> }
  const animations = [{ id: 'idle-down', frames: [{ spriteId: 0, duration: 100 }] }]
  table.setCharacter({ id: 'hero', animations } as unknown as CharacterDefinition)
  return countAlive(ROUNDS, () => {
    const row = rows.get('idle-down') as Adw.ActionRow
    table.refresh()
    return row
  })
}

/** Rows of the layer list that stayed after another map was shown. */
export function layerRowsAlive(): Promise<number> {
  Adw.init()
  const page = new LayersPage()
  const { _layers: layers } = page as unknown as { _layers: Map<string, { widget: LayerRow }> }
  return countAlive(ROUNDS, () => {
    page.setLayers([{ id: 'floor', name: 'Floor', tileCount: 1 }])
    const row = (layers.get('floor') as { widget: LayerRow }).widget
    page.setLayers([])
    return row
  })
}

/** Cards of the world that stayed after the maps were set anew. */
export function mapCardsAlive(): Promise<number> {
  Adw.init()
  const canvas = new AtlasCanvas()
  const { _cards: cards } = canvas as unknown as { _cards: Map<string, object> }
  return countAlive(ROUNDS, () => {
    canvas.setWorld([SAMPLE_SCENES[0]], [])
    const card = cards.get(SAMPLE_SCENES[0].id) as object
    canvas.setWorld([], [])
    return card
  })
}

/** Text rows that stayed after their list let go of them. */
export function textRowsAlive(): Promise<number> {
  Adw.init()
  const group = new Adw.PreferencesGroup()
  return countAlive(ROUNDS, () => {
    const row = entryRow('Name', 'Ada', () => {})
    group.add(row)
    discard(group, row)
    return row
  })
}

/** Number rows that stayed after their list let go of them. */
export function numberRowsAlive(): Promise<number> {
  Adw.init()
  const group = new Adw.PreferencesGroup()
  return countAlive(ROUNDS, () => {
    const row = spinRow('Price', 5, { min: 0, max: 9, step: 1 }, () => {})
    group.add(row)
    discard(group, row)
    return row
  })
}

/** What a text row stored that was thrown away with words in it. */
export function wordsStoredOnDiscard(): string[] {
  Adw.init()
  const stored: string[] = []
  const group = new Adw.PreferencesGroup()
  const row = entryRow('Name', 'Ada', (words) => stored.push(words))
  group.add(row)
  const window = new Adw.Window({ content: group })
  window.present()
  row.set_text('Grace')
  discard(group, row)
  window.destroy()
  return stored
}
