/** The widget half of `moving-pictures.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Gtk from '@girs/gtk-4.0'
import type { PictureMovement } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { type GdkSprite, GdkSpritePaintable, TileSheet } from '@pixelrpg/gjs'
import { pixelsOf, pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import { mapIsOpen, openGame } from './every-page.probe.ts'

export { hasDisplay } from '@pixelrpg/gjs'

export const RED = [255, 0, 0, 255]

interface BrushPage {
  mode: 'tiles' | 'things'
  selectTileset(id: string): void
}

function* allIn(root: Gtk.Widget): Generator<Gtk.Widget> {
  yield root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) yield* allIn(child)
}

interface MovingTile {
  readonly index: number
  readonly sprite: GdkSprite
}

/** The tiles that move on the one sheet that is seen below `root`. */
function movingOn(root: Gtk.Widget): readonly MovingTile[] {
  for (const one of allIn(root)) {
    if (!(one instanceof TileSheet) || !one.get_mapped()) continue
    const { _moving } = one as unknown as { _moving: { tiles: readonly MovingTile[] } | null }
    return _moving?.tiles ?? []
  }
  return []
}

/** How many single pictures that move are seen below `root`. */
function movingPictures(root: Gtk.Widget): number {
  return [...allIn(root)].filter((one) => {
    if (!one.get_mapped() || !(one instanceof Gtk.Picture || one instanceof Gtk.Image)) return false
    const { paintable } = one
    return paintable instanceof GdkSpritePaintable && !!paintable.sprite?.moves
  }).length
}

/** The example game, with what moves in its Library and its palette. */
export async function openMoving(map: string, sheet: string) {
  const { window, parts, act, close } = await openGame(undefined, undefined, false)
  const view = parts._scene_editor_view
  const brush = (view as unknown as { _pages: { brush: BrushPage } })._pages.brush
  return {
    close,
    async library(chip: 'graphics' | 'things') {
      parts._router.setView('library')
      act('library-chip', chip)
      if (chip === 'graphics') act('open-tileset', sheet)
      await until(() => (chip === 'graphics' ? movingOn(window).length : movingPictures(window)) > 0)
    },
    async palette(mode: 'tiles' | 'things') {
      act('open-scene-by-id', map)
      parts._router.setView('map')
      await mapIsOpen(parts, map)
      ;(view as unknown as { showSheetPage(name: string): void }).showSheetPage('brush')
      brush.mode = mode
      if (mode === 'tiles') brush.selectTileset(sheet)
      await until(() => (mode === 'tiles' ? movingOn(window).length : movingPictures(window)) > 0)
    },
    onSheet: () => movingOn(window).map(({ index }) => index),
    /** The first pixel of the tile as it moves now. */
    firstPixel(index: number) {
      const steps = movingOn(window)
        .find((tile) => tile.index === index)
        ?.sprite.moves?.()
      return steps ? [...pixelsOf(steps.at(0)).data.slice(0, 4)] : null
    },
    /** As if somebody had drawn all over the sheet. */
    async paintRed() {
      const { sheets } = parts._projectStore
      const grid = parts._projectStore.resource?.spriteSets.get(sheet)?.data
      const file = sheets.pictureFile(sheet)
      if (!grid || !file) throw new Error(`No sheet ${sheet}`)
      const [width, height] = [grid.columns * grid.spriteWidth, grid.rows * grid.spriteHeight]
      const data = new Uint8Array(width * height * 4)
      for (let at = 0; at < data.length; at += 4) data.set(RED, at)
      const png = pngOf(textureOf({ data, width, height }))
      if (png) file.write(png)
      await sheets.rereadPicture(sheet)
    },
    pictures: () => movingPictures(window),
    choose(spriteSetId: string, ids: readonly number[], movement: PictureMovement | undefined) {
      parts._projectStore.sheets.setMovement(spriteSetId, new Map(ids.map((id) => [id, movement])))
    },
  }
}
