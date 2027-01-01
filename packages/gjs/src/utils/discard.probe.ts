/** The widget half of `discard.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CharacterDefinition } from '@pixelrpg/engine'
import { SAMPLE_SCENES } from '../__demo__/world-sample.ts'
import { ActionDirectionMatrix } from '../widgets/cast/action-direction-matrix.ts'
import { SpriteSetImportDialog } from '../widgets/cast/sprite-set-import-dialog.ts'
import { CardGallery } from '../widgets/common/card-gallery.ts'
import type { GalleryCard } from '../widgets/common/gallery-card.ts'
import { enterPressesBlue } from '../widgets/common/enter-presses.ts'
import { entryRow, spinRow } from '../widgets/common/preference-rows.ts'
import { AtlasCanvas } from '../widgets/editor/atlas-canvas.ts'
import { BrushPage } from '../widgets/editor/brush-page.ts'
import type { MemoryPlayer } from '../widgets/editor/game-memory.model.ts'
import { GameMemoryPage } from '../widgets/editor/game-memory-page.ts'
import type { LayerRow } from '../widgets/editor/layer-row.ts'
import { LayersPage } from '../widgets/editor/layers-page.ts'
import { openPicker } from '../widgets/editor/picture-picker.probe.ts'
import { gameOf, lookAtSteps } from '../widgets/picture/own-steps.probe.ts'
import { presentPictureDialog } from '../widgets/picture/picture-dialog.ts'
import type { PicturePage } from '../widgets/picture/picture-page.ts'
import {
  earlierOf,
  layEarlier,
  lookAtMoves,
  movesOf,
  plain,
  proposalOf,
  RAMPS,
} from '../widgets/picture/picture-page.probe.ts'
import { discard } from './discard.ts'
import { countAlive, onScreen, turn } from './live-count.probe.ts'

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

/** Import dialogs that stayed after a picture was loaded in them and they were closed. */
export async function importDialogsAlive(): Promise<number> {
  const folder = GLib.Dir.make_tmp('sheet-XXXXXX')
  const path = `${folder}/figure.png`
  const pixels = new GLib.Bytes(new Uint8Array(64 * 64 * 4).fill(200))
  Gdk.MemoryTexture.new(64, 64, Gdk.MemoryFormat.R8G8B8A8, pixels, 64 * 4).save_to_png(path)
  try {
    return await inWindow((window) =>
      countAlive(ROUNDS, async () => {
        const dialog = new SpriteSetImportDialog()
        const { _loadImages: load } = dialog as unknown as { _loadImages(paths: readonly string[]): boolean }
        load.call(dialog, [path])
        await showAndClose(dialog, window)
        return dialog
      }),
    )
  } finally {
    GLib.unlink(path)
    GLib.rmdir(folder)
  }
}

/** Picture sheets that stayed after they were closed; `atOnce`: before the first frame. */
export function pictureSheetsAlive({ atOnce = false } = {}): Promise<number> {
  return countAlive(ROUNDS, async () => {
    const picker = await openPicker()
    const { sheet } = picker
    if (!atOnce) await onScreen(sheet)
    picker.leave()
    await turn(10)
    picker.close()
    return sheet
  })
}

/** Rows of what a player wears and carries that stayed after the run was over. */
export function memoryRowsAlive(): Promise<number> {
  const player: MemoryPlayer = {
    playerId: 'one',
    gold: 3,
    wearing: [{ slot: 'hand', itemId: null, name: '', options: [] }],
    bag: [],
    people: [],
    answers: [],
  }
  return inWindow((window) => {
    const page = new GameMemoryPage()
    window.set_content(page)
    const { _players: players } = page as unknown as { _players: Map<string, { bagRows: Adw.PreferencesRow[] }> }
    return countAlive(ROUNDS, () => {
      page.setPlayers([player])
      const [row] = players.get('one')?.bagRows ?? []
      page.clear()
      return row
    })
  })
}

/** What a text row stored whose dialog was closed with words in it. */
export function wordsStoredOnClose(): Promise<string[]> {
  return inWindow(async (window) => {
    const stored: string[] = []
    const row = entryRow('Name', 'Ada', (words) => stored.push(words))
    const dialog = enterPressesBlue(new Adw.Dialog({ child: row }))
    dialog.present(window)
    await onScreen(row)
    row.set_text('Grace')
    dialog.force_close()
    await turn(10)
    return stored
  })
}

/** What would reach a page from a friend. A page that does not take its own out again stays. */
const FRIENDS_LINES: Array<() => void> = []

/**
 * Drawing pages that stayed after they were closed, with a proposal and an earlier version beside a picture that moves.
 * A large window lays out its parts in another way. The parts themselves are not counted: GJS keeps them (TODO.md, "Upstream").
 * Three pages and a version laid again and again: the engine only remembers a getter that is read often, and
 * gives up on a place that has seen many of them.
 */
export function drawingPagesAlive(size?: [width: number, height: number]): Promise<number> {
  return inWindow(
    (window) =>
      countAlive(3, async () => {
        const { moves } = movesOf()
        moves.choose({ way: 'bobs', speed: 'usual' })
        const game = gameOf(plain(16, 90), 2)
        const dialog = presentPictureDialog(window, {
          size: { width: 16, height: 16 },
          papers: [{ start: plain(16, 90), moves, inGame: game.inGame, steps: game.steps }],
          ramps: RAMPS,
          around: { tile: { width: 16, height: 16 }, ground: null, hero: null },
          proposal: proposalOf({ cells: [[0, 0, '#d2504f']] }).source,
          earlier: earlierOf([40, 60].map((grey) => ({ id: `${grey}`, name: `${grey}`, pictures: [plain(16, grey)] })))
            .source,
          // A friend draws here, too, and is still there when the page is closed.
          friends: {
            come(changed) {
              changed([
                {
                  id: 'mia',
                  name: 'Mia',
                  colour: '#c061cb',
                  at: 0,
                  step: null,
                  place: { row: 2, column: 2 },
                  isResting: false,
                  drawing: null,
                },
              ])
              FRIENDS_LINES.push(() => changed([]))
              return () => void FRIENDS_LINES.pop()
            },
            tell() {},
            draw() {},
            lift() {},
          },
          onDone: async () => true,
        })
        await onScreen(dialog)
        const page = dialog.child as PicturePage
        layEarlier(page, 5)
        await lookAtMoves(page)
        await lookAtSteps(page)
        await turn(10)
        page.activate_action('picture.done', null)
        await turn(10)
        return page
      }),
    size,
  )
}

async function inWindow<T>(run: (window: Adw.Window) => Promise<T>, [width, height] = [360, 640]): Promise<T> {
  Adw.init()
  // A dialog that slides away is only gone when it has.
  const settings = Gtk.Settings.get_default() as Gtk.Settings
  const moves = settings.gtk_enable_animations
  settings.gtk_enable_animations = false
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: width, defaultHeight: height })
  window.present()
  try {
    return await run(window)
  } finally {
    window.destroy()
    settings.gtk_enable_animations = moves
  }
}

async function showAndClose(dialog: Adw.Dialog, window: Adw.Window): Promise<void> {
  dialog.present(window)
  await onScreen(dialog)
  dialog.force_close()
  await turn(10)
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
