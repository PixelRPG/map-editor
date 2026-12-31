/** The widget half of `draw-picture.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { changeBetween } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import { PicturePage } from '@pixelrpg/gjs'

import { drawPicture } from '../services/draw-picture.ts'
import type { ItemDraft } from '../services/items-edit.ts'
import { openGame, settle } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

function find<T extends Gtk.Widget>(root: Gtk.Widget, isMeant: (widget: Gtk.Widget) => widget is T): T | null {
  if (isMeant(root)) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = find(child, isMeant)
    if (found) return found
  }
  return null
}

const isPage = (widget: Gtk.Widget): widget is PicturePage => widget instanceof PicturePage
const isRowCalled =
  (title: string) =>
  (widget: Gtk.Widget): widget is Adw.ActionRow =>
    'title' in widget && widget.title === title && 'activate' in widget
/** The button a person sees with these words on it. */
const isButtonWith =
  (words: string) =>
  (widget: Gtk.Widget): widget is Gtk.Button =>
    widget instanceof Gtk.Button &&
    find(widget, (inner): inner is Gtk.Label => inner instanceof Gtk.Label && inner.label === words) !== null

/** The words on the way there, for a run in another language. */
export interface WayWords {
  readonly picture: string
  readonly draw: string
}
const ENGLISH: WayWords = { picture: 'Picture', draw: 'Draw it yourself' }

/** The game with the form of a new item open, and the way from there to the drawing page. */
export async function openItemForm(size?: { width: number; height: number }, words = ENGLISH) {
  const game = await openGame(size, undefined, false)
  const { window, parts } = game
  game.act('mode', 'game')
  game.act('game-section', 'items')
  parts._game_view._editItem(null)
  settle()
  const form = window.get_visible_dialog() as Adw.Dialog
  const store = parts._projectStore
  const visible = () => window.get_visible_dialog()
  return {
    ...game,
    form,
    store,
    visible,
    draft: (): ItemDraft =>
      (parts._game_view as unknown as { _itemDialog: { draft(): ItemDraft } })._itemDialog.draft(),
    async openPicker(): Promise<Adw.Dialog> {
      find(form, isRowCalled(words.picture))?.activate()
      await until(() => visible() !== form)
      return visible() as Adw.Dialog
    },
    async openPage(): Promise<PicturePage> {
      find(visible() as Adw.Dialog, isButtonWith(words.draw))?.emit('clicked')
      await until(() => !!find(visible() as Adw.Dialog, isPage))
      settle()
      return find(visible() as Adw.Dialog, isPage) as PicturePage
    },
  }
}

/** One stroke by hand over these places, each a column and a row. */
export function draw({ canvas }: PicturePage, ...places: ReadonlyArray<readonly [number, number]>): void {
  const [first, ...rest] = places
  canvas.emit('stroke-began', ...first)
  for (const place of rest) canvas.emit('stroke-moved', ...place)
  canvas.emit('stroke-ended')
  settle()
}

const press = (page: PicturePage, action: string) => page.activate_action(`picture.${action}`, null)

/** Draw two pictures for an item, one after the other: what the item looks like, and what is on the sheet. */
export async function drawTwice() {
  const way = await openItemForm()
  const looks: Array<{ set: string; sprite: number }> = []
  for (const row of [2, 9]) {
    await way.openPicker()
    const page = await way.openPage()
    draw(page, [3, row], [12, row])
    press(page, 'done')
    await until(() => way.visible() === way.form)
    const { spriteSetId, spriteId } = way.draft()
    looks.push({ set: spriteSetId, sprite: spriteId })
  }
  const sheet = way.store.resource?.spriteSets.get(looks[0].set)?.data
  way.close()
  return { looks, sheet: { name: sheet?.name, sprites: sheet?.sprites.length, size: sheet?.spriteWidth } }
}

/** Asked for by another page: a size and a name of its own, and another place for the picture. */
export async function drawFor(name: string) {
  const way = await openItemForm()
  const kept: string[] = []
  let place: unknown = null
  const size = { width: 16, height: 32 }
  const setsBefore = way.store.resource?.spriteSets.size
  const target = { spriteSetId: [...(way.store.resource?.spriteSets.keys() ?? [])][0], spriteId: 3 }
  await drawPicture(way.store, way.form, (pick) => (place = pick), {
    size,
    name,
    async keep(pictures) {
      kept.push(...pictures.map((picture) => (picture ? `${picture.width}x${picture.height}` : 'as it was')))
      return target
    },
  })
  settle()
  const page = find(way.visible() as Adw.Dialog, isPage) as PicturePage
  const isNamed = find(page, (one): one is Gtk.Label => one instanceof Gtk.Label && one.label === name) !== null
  draw(page, [3, 20], [12, 20])
  press(page, 'done')
  await until(() => way.visible() === way.form)
  const setsAfter = way.store.resource?.spriteSets.size
  way.close()
  return { isNamed, kept, isThere: place === target, isNothingElseNew: setsBefore === setsAfter }
}

/** A hat for a child, seen from three sides: draw one of them, go away in the middle, come back, and say "done". */
export async function dress() {
  const way = await openItemForm()
  const kept: string[][] = []
  const size = { width: 16, height: 16 }
  const place = { spriteSetId: [...(way.store.resource?.spriteSets.keys() ?? [])][0], spriteId: 0 }
  const drawHat = async (id = 'hat') => {
    await drawPicture(way.store, way.form, () => {}, {
      id,
      size,
      name: 'Child',
      pictures: ['Front', 'Side', 'Back'].map((name) => ({ name })),
      async keep(pictures) {
        kept.push(pictures.map((picture) => (picture ? 'drawn' : 'as it was')))
        return place
      },
    })
    settle()
    return find(way.visible() as Adw.Dialog, isPage) as PicturePage
  }
  const leave = async (page: PicturePage) => {
    press(page, 'done')
    await until(() => way.visible() === way.form)
  }
  await leave(await drawHat())
  const isAsked = kept.length > 0
  const page = await drawHat()
  page.goTo(1)
  draw(page, [1, 1], [5, 1])
  ;(way.visible() as Adw.Dialog).force_close()
  await until(() => way.visible() === way.form)
  const boots = await drawHat('boots')
  const areBootsEmpty = boots.changedPictures.every((picture) => !picture)
  await leave(boots)
  await leave(await drawHat())
  const again = await drawHat()
  const isGone = again.changedPictures.every((picture) => !picture)
  way.close()
  return { isAsked, areBootsEmpty, kept, isGone }
}

/** Leave with nothing drawn, then go away in the middle of drawing, and come back twice. */
export async function comeBack() {
  const way = await openItemForm()
  const setsBefore = way.store.resource?.spriteSets.size
  await way.openPicker()
  const picker = way.visible()
  const empty = await way.openPage()
  press(empty, 'done')
  await until(() => way.visible() === picker)
  const setsAfter = way.store.resource?.spriteSets.size

  const page = await way.openPage()
  draw(page, [1, 1], [5, 1])
  const drawn = page.picture
  // As when the app dies: nobody says "done".
  ;(way.visible() as Adw.Dialog).force_close()
  await until(() => way.visible() === picker)
  const again = await way.openPage()
  const isBack = changeBetween(drawn, again.picture).cells.length === 0
  press(again, 'undo')
  const isEmptyBelow = again.isClear
  press(again, 'done')
  await until(() => way.visible() === picker)
  const last = await way.openPage()
  const isGone = last.isClear
  way.close()
  return { leftNothing: setsBefore === setsAfter, isBack, isEmptyBelow, isGone }
}
