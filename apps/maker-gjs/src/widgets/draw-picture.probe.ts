/** The widget half of `draw-picture.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import { writeFileSync } from 'node:fs'
import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { CLEAR, changeBetween, colourAt, packedChange, pictureOf } from '@pixelrpg/drawing'
import {
  createSpriteSetPixelsOp,
  floorSpriteIdOf,
  type GameProjectData,
  type ItemDefinition,
  type SpriteSetData,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { PicturePage, pixelsOf } from '@pixelrpg/gjs'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import { drawOnGround } from '../services/draw-on-ground.ts'
import { canDrawOn, drawOn } from '../services/draw-on-picture.ts'
import { drawPicture } from '../services/draw-picture.ts'
import { drawToPaint } from '../services/draw-to-paint.ts'
import { drawingAround } from '../services/drawing-around.ts'
import { visualOf } from '../services/entity-visuals.ts'
import type { GroundCell } from '../services/ground-cell.ts'
import type { ItemDraft, ItemForm } from '../services/items-edit.ts'
import type { ObjectsController } from '../services/objects-controller.ts'
import type { PiecePlace } from '../services/picture-edits.ts'
import type { PictureRef } from '../services/sheet-users.ts'
import { openGame } from './every-page.probe.ts'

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

const isButtonFor =
  (tip: string) =>
  (widget: Gtk.Widget): widget is Gtk.Button =>
    widget instanceof Gtk.Button && widget.get_visible() && widget.tooltipText === tip

/** The words on the way there, for a run in another language. */
export interface WayWords {
  readonly picture: string
  readonly draw: string
}
const ENGLISH: WayWords = { picture: 'Picture', draw: 'Draw it yourself' }

/** The form of an item, a new one without `itemId`, once it is there. */
async function formOf({ window, parts, ask }: Awaited<ReturnType<typeof openGame>>, itemId?: string) {
  ask('mode', 'game')
  ask('game-section', 'items')
  if (itemId) parts._game_view.editItem(itemId)
  else parts._game_view._editItem(null)
  await until(() => window.get_visible_dialog() !== null)
  return window.get_visible_dialog() as Adw.Dialog
}

/** The game with the form of an item open, a new one without `itemId`, and the way from there to the drawing page. */
export async function openItemForm(size?: { width: number; height: number }, words = ENGLISH, itemId?: string) {
  const game = await openGame(size, undefined, false)
  const { window, parts } = game
  const form = await formOf(game, itemId)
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

const HERO = 'people-child'

/** The form of the apron, with the row of the first hero in it and the way from there to the drawing page and back. */
async function openApron() {
  const way = await openItemForm(undefined, ENGLISH, 'apron')
  const { store } = way
  const form = () => way.visible() as Adw.Dialog
  const row = () => {
    const group = find(form(), (w): w is Adw.PreferencesGroup => 'title' in w && w.title === 'Seen on the figures')
    return group && find(group, (w): w is Adw.ActionRow => 'subtitle' in w && 'activate' in w)
  }
  const button = (icon: string) => {
    const hero = row()
    return hero && find(hero, (w): w is Gtk.Button => w instanceof Gtk.Button && w.iconName === icon)
  }
  const openPage = async () => {
    row()?.activate()
    await until(() => !!find(form(), isPage))
    return find(form(), isPage) as PicturePage
  }
  const leave = async (page: PicturePage) => {
    press(page, 'done')
    await until(() => !find(form(), isPage))
  }
  const worn = () => way.draft().sheets.find(({ figure }) => figure === HERO)?.spriteSetId ?? null
  const drawLine = async (line: number) => {
    const page = await openPage()
    draw(page, [3, line], [12, line])
    await leave(page)
    return worn()
  }
  const sheets = () => [...(store.resource?.spriteSets.keys() ?? [])]
  return { ...way, row, button, openPage, leave, worn, drawLine, sheets }
}

/** The apron of the game, drawn anew for the first hero: from the front and from behind, then once more, then wiped. */
export async function drawApron() {
  const way = await openApron()
  const others = () => way.draft().sheets.filter(({ figure }) => figure !== HERO)
  const othersBefore = others()
  const sheets = way.store.resource?.spriteSets
  const setsBefore = way.sheets().length
  const rolesOf = (id: string | null) => (id ? sheets?.get(id)?.data.characterAnimations?.map((one) => one.id) : null)
  const wornBefore = way.worn()

  way.button('user-trash-symbolic')?.emit('clicked')
  const offer = way.row()?.subtitle
  const page = await way.openPage()
  const name = page.title
  draw(page, [3, 12], [12, 12])
  page.goTo(2)
  draw(page, [5, 14], [9, 14])
  await way.leave(page)
  const first = way.worn()
  const data = first ? sheets?.get(first)?.data : undefined

  // Going on: the front is there, and what is not touched stays.
  const again = await way.openPage()
  const rolesBefore = rolesOf(first)
  const isThere = !again.isClear
  again.goTo(1)
  const isSideEmpty = again.isClear
  draw(again, [2, 2], [4, 2])
  await way.leave(again)
  const second = way.worn()
  const rolesAfter = rolesOf(second)

  const last = await way.openPage()
  for (const at of [0, 1, 2]) {
    last.goTo(at)
    press(last, 'clear')
  }
  await way.leave(last)
  const afterWiping = way.worn()
  const result = {
    wornBefore,
    others: othersBefore.length,
    offer,
    name,
    sheet: { kind: data?.kind, name: data?.name, size: [data?.spriteWidth, data?.spriteHeight] },
    isThere,
    isSideEmpty,
    roles: [rolesBefore, rolesAfter],
    isSameSheet: first === second,
    newSheets: way.sheets().length - setsBefore,
    afterWiping,
    areOthersLeftAlone: JSON.stringify(others()) === JSON.stringify(othersBefore),
  }
  way.close()
  return result
}

/** Draw the apron twice in one form and close it: what of the two is in the game then, and what can come back. */
export async function closeAfterDrawing(how: 'cancel' | 'save' | 'map') {
  const way = await openApron()
  const before = way.sheets()
  const deleted = () => way.store.deletedSheets.toBringBack().map(({ sheet }) => sheet.id)
  // The game was opened here before, and what was deleted then is kept beside it.
  const deletedBefore = deleted()
  // Bare each time, or the line would go on the sheet that is there.
  const drawAnew = (line: number) => {
    way.button('user-trash-symbolic')?.emit('clicked')
    return way.drawLine(line)
  }
  const first = await drawAnew(12)
  const second = await drawAnew(13)
  const areBothThere = way.sheets().length === before.length + 2
  const nameOf = (id: string) => (id === first ? 'first' : id === second ? 'second' : id)
  const added = () =>
    way
      .sheets()
      .filter((id) => !before.includes(id))
      .map(nameOf)
  let whileOnTheMap: string[] | null = null
  if (how === 'map') {
    const view = way.parts._game_view as unknown as ItemFormHost
    view.askOnMap = (home, ask) => {
      const { form } = way
      let isLeft = false
      form.connect('closed', () => {
        isLeft = true
      })
      ask.leave()
      void until(() => isLeft).then(() => {
        whileOnTheMap = added()
        view._showItemForm(home)
      })
    }
    view._itemRefOptions('apron', way.draft()).askOnMap?.({ leave() {} } as never)
    await until(() => whileOnTheMap !== null && way.visible() !== null)
  }
  const form = way.visible() as Adw.Dialog
  let isClosed = false
  // After the handler of the app, which takes away what nobody wears.
  form.connect('closed', () => {
    isClosed = true
  })
  if (how === 'save') (form.get_default_widget() as Gtk.Button).emit('clicked')
  else form.close()
  await until(() => isClosed)
  const item = way.store.items().find(({ id }) => id === 'apron')
  const isWorn = item?.look?.sheets?.some(({ spriteSetId }) => spriteSetId === second) ?? false
  const canComeBack = deleted()
    .filter((id) => !deletedBefore.includes(id))
    .map(nameOf)
  const result = { areBothThere, whileOnTheMap, left: added(), isWorn, canComeBack }
  way.close()
  return result
}

/**
 * Clothes two figures wear, drawn on from the row of the first: everywhere, then only for them.
 * `isSlow`: what was drawn is in the file, and the pictures in memory have not followed yet.
 */
export async function drawSharedApron({ isSlow = false } = {}) {
  const way = await openApron()
  if (isSlow) way.store.sheets.rereadPicture = async () => {}
  const wears = (figure: string) => way.draft().sheets.find((sheet) => sheet.figure === figure)?.spriteSetId
  const shared = way.worn() ?? ''
  const friend = way.draft().sheets.find((one) => one.figure !== HERO && one.spriteSetId === shared)
  const setsBefore = way.sheets().length
  const answer = async (words: string) => {
    way.row()?.activate()
    await until(() => way.visible() instanceof Adw.AlertDialog)
    const asked = way.visible() as Adw.AlertDialog
    find(asked, isButtonWith(words))?.emit('clicked')
    await until(() => !!find(way.visible() as Adw.Dialog, isPage))
    return { body: asked.body, page: find(way.visible() as Adw.Dialog, isPage) as PicturePage }
  }
  const drawAt = async (page: PicturePage, column: number) => {
    page._near_colours.emit('colour-chosen', RED)
    draw(page, [column, 0])
    await way.leave(page)
  }
  const dots = (spriteSetId = '') => {
    const front = way.store.pictures.read({ spriteSetId, spriteId: 0 })
    return front && [1, 2].map((x) => colourAt(front, x, 0))
  }
  const rowBefore = way.row()
  const { body, page } = await answer('Everywhere')
  await drawAt(page, 1)
  const isSameSheet = way.worn() === shared
  const isShownAnew = rowBefore !== null && way.row() !== rowBefore
  await drawAt((await answer('Only here')).page, 2)
  const own = way.worn() ?? ''
  const result = {
    body,
    isSameSheet,
    isShownAnew,
    newSheets: way.sheets().length - setsBefore,
    friendWears: friend && wears(friend.figure) === shared,
    shared: dots(shared),
    own: dots(own),
  }
  way.close()
  return result
}

/** Colour the ground and wipe the chest: what the next drawing has around it, and what a new chest looks like, at once. */
export async function beginRightAfterAStroke(colour: string) {
  const { parts, close } = await openGame(undefined, undefined, false)
  const store = parts._projectStore
  store.sheets.rereadPicture = async () => {}
  const fill = (spriteSetId: string, spriteId: number, now: string | null) => {
    const place = { spriteSetId, spriteId }
    const { width = 0, height = 0 } = store.pictures.read(place) ?? {}
    const cells = Array.from({ length: width * height }, (_, i) => [i % width, Math.floor(i / width), now] as const)
    store.pictures.change(place, { cells })
  }
  const floor = [...(store.resource?.spriteSets ?? [])]
    .map(([id, { data }]) => ({ id, at: floorSpriteIdOf(data) }))
    .find(({ at }) => at !== undefined)
  fill(floor?.id ?? '', floor?.at ?? 0, colour)
  const { ramps, around } = await drawingAround(store)
  const { texture, area } = around.ground ?? {}
  const chest = { spriteSetId: 'garden', spriteId: 189 }
  fill(chest.spriteSetId, chest.spriteId, null)
  const things = () => store.data?.entityLibrary ?? []
  const before = things().map(({ id }) => id)
  const made = () => things().find(({ id }) => !before.includes(id))
  ;(parts as unknown as { _objectsCtl: ObjectsController })._objectsCtl.createFromTemplate('chest')
  await until(() => made() !== undefined)
  const look = visualOf(made())
  close()
  return {
    isColourOffered: ramps.some(({ colours }) => colours.includes(colour)),
    ground: texture && area && colourAt(pixelsOf(texture), area.x, area.y),
    isChestSeen: look !== undefined && !(look.spriteSetId === chest.spriteSetId && look.spriteId === chest.spriteId),
  }
}

interface ItemFormHost {
  askOnMap: (home: ItemForm, ask: { leave(): void }) => void
  _showItemForm(form: ItemForm): void
  _itemRefOptions(id: string, opened: ItemDraft): { askOnMap?(ask: never): void }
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

const RED = '#d2504f'
const BLUE = '#3a6fb0'

/** Draw on the picture an item of the game has, while a friend draws on it, too; then once more. */
export async function drawOnItem() {
  const game = await openGame(undefined, withCups(1), false)
  const { window, parts } = game
  const store = parts._projectStore
  const form = await formOf(game, 'cup-1')
  const place = CUP
  const colours = () => {
    const now = store.pictures.read(place)
    return now && [1, 2, 3].map((x) => colourAt(now, x, 0))
  }
  const creditsBefore = JSON.stringify(store.data?.credits)
  const pencil = () => find(form, isButtonFor('Draw on this picture'))
  const open = async () => {
    await until(() => pencil() !== null)
    pencil()?.emit('clicked')
    await until(() => !!find(window.get_visible_dialog() as Adw.Dialog, isPage))
    return find(window.get_visible_dialog() as Adw.Dialog, isPage) as PicturePage
  }
  const leave = async (page: PicturePage) => {
    press(page, 'done')
    await until(() => window.get_visible_dialog() === form)
  }
  const page = await open()
  const note = labelWith(page, 'For 1 item')
  page._near_colours.emit('colour-chosen', RED)
  page.canvas.emit('stroke-began', 1, 0)
  // While the hand is still down.
  store.applyRemoteProjectOp(
    createSpriteSetPixelsOp({
      peerId: 'friend',
      seq: 1,
      ...place,
      edit: 'friend-1',
      turn: 1,
      pixels: packedChange({ cells: [[3 - 8, 0, BLUE]] }),
    }),
  )
  await until(() => colourAt(page.picture, 3, 0) === BLUE)
  const during = [1, 2, 3].map((x) => colourAt(page.picture, x, 0))
  page.canvas.emit('stroke-moved', 2, 0)
  page.canvas.emit('stroke-ended')
  const drawn = colours()
  await leave(page)
  const again = await open()
  press(again, 'undo')
  const undone = colours()
  const isPageAsTheGame = changeBetween(again.picture, store.pictures.read(place) ?? again.picture).cells.length === 0
  await leave(again)
  find(form, isRowCalled('Picture'))?.activate()
  await until(() => window.get_visible_dialog() !== form)
  const isInChooser = find(window.get_visible_dialog() as Adw.Dialog, isButtonFor('Draw on this picture')) !== null
  const canDrawOnFigure = canDrawOn(store.resource?.spriteSets.get('people-child')?.data as SpriteSetData)
  const areCreditsSame = creditsBefore === JSON.stringify(store.data?.credits)
  game.close()
  return {
    isNoted: note !== null,
    during,
    drawn,
    undone,
    isPageAsTheGame,
    isInChooser,
    canDrawOnFigure,
    areCreditsSame,
  }
}

const labelWith = (root: Gtk.Widget, words: string) =>
  find(root, (one): one is Gtk.Label => one instanceof Gtk.Label && one.label.includes(words))

const CUP: PictureRef = { spriteSetId: 'cups', spriteId: 0 }

/** Puts items into the game that share a picture which nothing else shows, whatever comes into the harvest. */
const withCups = (count: number) => (project: GameProjectData, folder: string) => {
  const rows = Array.from({ length: 16 }, (_, y) => (y < 8 ? CLEAR.repeat(16) : 'o'.repeat(16)))
  const cup = pictureOf({ rows, colours: { o: '#2b2438' } })
  const sheet: SpriteSetData = {
    ...{ version: '1.0.0', id: CUP.spriteSetId, name: 'Cups', kind: 'tileset' },
    image: { id: 'main', path: 'cups.png', type: 'image' },
    ...{ spriteWidth: 16, spriteHeight: 16, columns: 1, rows: 1 },
    sprites: [{ id: CUP.spriteId, col: 0, row: 0, name: 'Cup' }],
  }
  writeFileSync(`${folder}/spritesets/cups.json`, JSON.stringify(sheet))
  writeFileSync(`${folder}/spritesets/cups.png`, pngOf(textureOf(cup)) ?? new Uint8Array())
  project.spriteSets.push({ id: CUP.spriteSetId, path: './spritesets/cups.json', type: 'spriteset', firstGid: 1 })
  const cups = Array.from({ length: count }, (_, i): ItemDefinition => {
    return { id: `cup-${i + 1}`, name: 'Cup', kind: 'thing', icon: CUP }
  })
  project.items = [...(project.items ?? []), ...cups]
}

/** Two items with the same picture. Draw on it from the form of one: nowhere after all, everywhere, and only there. */
export async function drawWhere() {
  const game = await openGame(undefined, withCups(2), false)
  const { window, parts } = game
  const store = parts._projectStore
  const form = await formOf(game, 'cup-1')
  const visible = () => window.get_visible_dialog() as Adw.Dialog
  const { _itemDialog } = parts._game_view as unknown as { _itemDialog: { draft(): ItemDraft } }
  const answer = async (words: string) => {
    await until(() => find(form, isButtonFor('Draw on this picture')) !== null)
    find(form, isButtonFor('Draw on this picture'))?.emit('clicked')
    await until(() => visible() instanceof Adw.AlertDialog)
    const asked = visible() as Adw.AlertDialog
    const { body } = asked
    if (words === 'Cancel') asked.close()
    else find(asked, isButtonWith(words))?.emit('clicked')
    if (words === 'Cancel') await until(() => visible() === form)
    else await until(() => !!find(visible(), isPage))
    return { body, page: find(visible(), isPage) as PicturePage }
  }
  const drawAt = async (page: PicturePage, column: number) => {
    page._near_colours.emit('colour-chosen', RED)
    draw(page, [column, 0])
    press(page, 'done')
    await until(() => visible() === form)
  }
  const { body } = await answer('Cancel')
  await drawAt((await answer('Everywhere')).page, 1)
  await drawAt((await answer('Only here')).page, 2)
  const { spriteSetId, spriteId } = _itemDialog.draft()
  const own = { spriteSetId, spriteId }
  const dots = (place: PictureRef) => {
    const picture = store.pictures.read(place)
    return picture && [1, 2].map((x) => colourAt(picture, x, 0))
  }
  const names = store.resource?.spriteSets.get(CUP.spriteSetId)?.data?.sprites.find(({ id }) => id === spriteId)?.name
  const report = { body, isCopy: spriteId !== CUP.spriteId, names, both: dots(CUP), own: dots(own) }
  game.close()
  return report
}

/** Somebody is asked "everywhere or only here", and the game goes on meanwhile: what of it is there after the answer. */
export async function drawWhileItGoesOn() {
  const game = await openGame(undefined, withCups(2), false)
  const { window, parts } = game
  const store = parts._projectStore
  const visible = () => window.get_visible_dialog()
  const log: string[] = []
  let isThere = true
  const ask = async (words: string, meanwhile: () => void, whileCopying = () => {}) => {
    isThere = true
    log.length = 0
    const place = {
      isThere: () => isThere,
      async copy() {
        log.push('copied')
        whileCopying()
        return { place: CUP, take: () => void log.push('taken') }
      },
    }
    let isDrawn: boolean | null = null
    const isDone = drawOn(store, window, CUP, place, (drawn) => {
      isDrawn = drawn !== null
    })
    await until(() => visible() instanceof Adw.AlertDialog)
    const asked = visible() as Adw.AlertDialog
    meanwhile()
    find(asked, isButtonWith(words))?.emit('clicked')
    await isDone
    const dialog = visible()
    const page = dialog && find(dialog, isPage)
    const dot = page && colourAt(page.picture, 1, 0)
    if (page) press(page, 'done')
    await until(() => !visible())
    return [...log, page ? `page ${dot}, drawn: ${isDrawn}` : 'no page']
  }
  const leave = () => {
    isThere = false
  }
  const report = {
    goneWhileAsked: [await ask('Only here', leave), await ask('Everywhere', leave)],
    goneWhileCopied: await ask('Only here', () => {}, leave),
    stays: await ask('Only here', () => {}),
    drawnWhileAsked: await ask('Everywhere', () => void store.pictures.change(CUP, { cells: [[1, 0, RED]] })),
  }
  game.close()
  return report
}

/** Draw on a tile of a map: from its menu, there alone. A meadow lies side by side with itself, one place among what is really around it. */
export async function drawOnTile() {
  const game = await openGame({ width: 360, height: 640 }, undefined, false)
  const { window, parts } = game
  game.ask('mode', 'map')
  const store = parts._projectStore
  const map = store.mapDatas().find(({ id }) => id === 'village')
  if (!map) throw new Error('the harvest has no village')
  const layerId = map.layers[0].id
  // The corner of a path: a hole in it, with grass below.
  const corner = { layerId, tileX: 5, tileY: 10 }
  const lies = () => picturesOn(map.layers[0].sprites ?? [], corner)
  const visible = () => window.get_visible_dialog() as Adw.Dialog
  const [below, picture] = lies()
  const view = parts._scene_editor_view as unknown as Gtk.Widget
  const pageAfter = async (cell: GroundCell, ref: PictureRef, words: string) => {
    void drawOnGround(store, view, { mapId: map.id, cell, picture: ref })
    await until(() => visible() instanceof Adw.AlertDialog)
    find(visible(), isButtonWith(words))?.emit('clicked')
    // The question is gone a moment before the page is there.
    await until(() => visible() !== null && find(visible(), isPage) !== null)
    const page = find(visible(), isPage) as PicturePage
    // It is there before it has been given its size.
    await until(() => page._in_game.get_width() > 0)
    return page
  }
  const sizeInGame = (page: PicturePage) => [page._in_game.get_width(), page._in_game.get_height()]
  const leave = async (page: PicturePage) => {
    press(page, 'done')
    await until(() => !visible())
  }

  const alone = await pageAfter(corner, picture, 'Only here')
  const there = sizeInGame(alone)
  draw(alone, [8, 8])
  await leave(alone)
  const now = lies()
  const isAlone = picturesOn(map.layers[0].sprites ?? [], { ...corner, tileX: 6 }).at(-1)?.spriteId !== now[1].spriteId

  const meadow = await pageAfter({ ...corner, tileX: 0, tileY: 0 }, below, 'Everywhere')
  const sideBySide = sizeInGame(meadow)
  await leave(meadow)

  // Something else lies there by now: nobody is asked, and no page opens.
  await drawOnGround(store, view, { mapId: map.id, cell: corner, picture })
  const isLeftAlone = !visible()
  game.close()
  return {
    there,
    sideBySide,
    isLeftAlone,
    isAlone,
    isGrassKept: JSON.stringify(now[0]) === JSON.stringify(below),
    isCopy: now[1].spriteSetId === picture.spriteSetId && now[1].spriteId !== picture.spriteId,
  }
}

/** A tree of the village, two tiles by three on two layers: there alone, whole, and one of which the map has only the lower part. */
export async function drawOnTree() {
  const game = await openGame({ width: 360, height: 640 }, undefined, false)
  const { window, parts } = game
  game.ask('mode', 'map')
  const store = parts._projectStore
  const map = store.mapDatas().find(({ id }) => id === 'village')
  if (!map) throw new Error('the harvest has no village')
  const view = parts._scene_editor_view as unknown as Gtk.Widget
  const visible = () => window.get_visible_dialog() as Adw.Dialog
  const labels = (root: Gtk.Widget): string[] => {
    const own = root instanceof Gtk.Label ? [root.label] : []
    for (let child = root.get_first_child(); child; child = child.get_next_sibling()) own.push(...labels(child))
    return own
  }
  const garden = () =>
    map.layers.flatMap(({ id, sprites = [] }) =>
      sprites.filter((one) => one.spriteSetId === 'garden').map(({ x, y, spriteId }) => `${id} ${x},${y} ${spriteId}`),
    )
  const own = () =>
    map.layers.flatMap(({ id, sprites = [] }) =>
      sprites
        .filter((one) => one.spriteSetId === 'own-pieces')
        .map(({ x, y, spriteId }) => `${id} ${x},${y} ${spriteId}`),
    )
  const drawAt = async (tileX: number, tileY: number, isAlone = false) => {
    const layer = map.layers.findLast(({ sprites = [] }) => sprites.some(({ x, y }) => x === tileX && y === tileY))
    const cell = { layerId: layer?.id ?? '', tileX, tileY }
    const picture = picturesOn(layer?.sprites ?? [], cell).at(-1) as PictureRef
    void drawOnGround(store, view, { mapId: map.id, cell, picture, isAlone })
    await until(() => visible() instanceof Adw.AlertDialog)
    const why = labels(visible()).find((words) => words.startsWith('This picture is')) ?? ''
    find(visible(), isButtonWith('Only here'))?.emit('clicked')
    await until(() => visible() !== null && find(visible(), isPage) !== null)
    const page = find(visible(), isPage) as PicturePage
    const { width, height } = page.picture
    page._near_colours.emit('colour-chosen', RED)
    draw(page, [width - 1, 0], [0, height - 1])
    const seen = { size: `${width}x${height}`, isPart: why.includes('only a part'), note: page._page_title.subtitle }
    press(page, 'done')
    await until(() => !visible())
    return seen
  }
  const before = garden().length
  const whole = await drawAt(14, 1)
  const laid = own()
  const part = await drawAt(12, 1)
  const isPartLaid = own().length - laid.length
  const pictures = store.pictures.read({ spriteSetId: 'own-pieces', spriteIds: [0, 1, 8, 9, 16, 17], columns: 2 })
  const stroke = pictures && [colourAt(pictures, 31, 0), colourAt(pictures, 0, 47)]
  const pieces = store.resource?.spriteSets.get('own-pieces')?.data?.pieces
  const alone = await drawAt(31, 3, true)
  const gone = before - garden().length
  game.close()
  return { whole, laid, part, isPartLaid, stroke, pieces, alone, gone }
}

/** Draw a new picture of one tile, and one of two by two, to paint with: what the page has, and what is in the hand then. */
export async function drawForMap() {
  const game = await openGame({ width: 360, height: 640 }, undefined, false)
  const { window, parts } = game
  game.ask('mode', 'map')
  const store = parts._projectStore
  const visible = () => window.get_visible_dialog() as Adw.Dialog
  const kept: PiecePlace[] = []
  const open = async () => {
    void drawToPaint(store, window, (place) => kept.push(place))
    await until(() => visible() !== null && find(visible(), isPage) !== null)
    return find(visible(), isPage) as PicturePage
  }
  const page = await open()
  const sizes: string[] = []
  for (const at of [0, 1, 2, 3]) {
    page.goTo(at)
    sizes.push(`${page.picture.width}x${page.picture.height}`)
  }
  draw(page, [8, 8], [24, 24])
  page.goTo(0)
  draw(page, [1, 1])
  press(page, 'done')
  await until(() => !visible())
  const sheet = (id: string) => store.resource?.spriteSets.get(id)?.data
  const large = sheet('own-pieces')
  const solid = large?.sprites.flatMap(({ id, solid }) => (solid ? [id] : []))
  // Nothing was drawn: nothing comes into the game.
  press(await open(), 'done')
  await until(() => !visible())
  const small = sheet('own-drawings')?.sprites.length
  game.close()
  return { sizes, kept, pieces: large?.pieces, solid, small }
}

const picturesOn = (sprites: readonly (PictureRef & { x: number; y: number })[], { tileX, tileY }: GroundCell) =>
  sprites
    .filter(({ x, y }) => x === tileX && y === tileY)
    .map(({ spriteSetId, spriteId }) => ({ spriteSetId, spriteId }))

const CHILD = 'people-child'
/** As on the sheet: from the front standing and in two steps, and from both sides standing. */
const [FRONT, FRONT_STEP, OTHER_STEP, LEFT, RIGHT] = [3, 4, 5, 6, 9]

/** From the page of a figure in the Library: a stroke on who stands, one in the uppermost row, and one on a step. */
export async function drawOnFigure() {
  const game = await openGame(undefined, (project) => {
    // Two that look alike.
    const curls = project.entityLibrary
      ?.flatMap(({ components }) => components)
      .find((one) => one.spriteSetId === 'people-child-curls')
    if (curls) curls.spriteSetId = CHILD
  })
  const { window, parts } = game
  const store = parts._projectStore
  const { castView, _cast_detail: detail } = parts._library_view as unknown as {
    castView: { focusCharacter(id: string): void; emit(name: string): void }
    _cast_detail: Gtk.Widget & { _draw_button: Gtk.Button }
  }
  game.ask('mode', 'library')
  game.ask('open-character', store.data?.playerActorId)
  await until(() => detail.get_mapped() && detail._draw_button.get_visible())
  const pencil = detail._draw_button
  pencil.emit('clicked')
  // Two look like that, so the page asks first.
  await until(() => window.get_visible_dialog() instanceof Adw.AlertDialog)
  find(window.get_visible_dialog() as Adw.Dialog, isButtonWith('Everywhere'))?.emit('clicked')
  await until(() => !!find(window.get_visible_dialog() ?? window, isPage))
  const page = find(window.get_visible_dialog() as Adw.Dialog, isPage) as PicturePage
  const colours = (...places: ReadonlyArray<readonly [id: number, x: number, y: number]>) =>
    places.map(([spriteId, x, y]) => {
      const now = store.pictures.read({ spriteSetId: CHILD, spriteId })
      return now && colourAt(now, x, y)
    })
  const hint = () => (page as unknown as { _hint: Gtk.Label })._hint
  const line = () => (hint().get_visible() ? hint().label : null)
  const inside = page as unknown as {
    _walk_button: Gtk.Button & { isPlaying: boolean }
    _in_game: { _moment: { part: { texture: Gdk.Texture } } | null }
  }
  if (!inside._walk_button.isPlaying) inside._walk_button.emit('clicked')
  /** Whether a step goes by with this colour at this place. */
  const goesBy = async (x: number, y: number, colour: string) => {
    const isThere = () => {
      const moment = inside._in_game._moment
      return moment !== null && colourAt(pixelsOf(moment.part.texture), x, y) === colour
    }
    await until(isThere)
    return isThere()
  }
  // It walks before the stroke, too.
  await until(() => inside._in_game._moment !== null)
  page._near_colours.emit('colour-chosen', RED)
  draw(page, [7, 5])
  const inSteps = colours([FRONT, 7, 5], [FRONT_STEP, 7, 4], [OTHER_STEP, 7, 4])
  const quiet = line()
  const isWalkingWithIt = [await goesBy(7, 4, RED), await goesBy(7, 5, RED)]
  draw(page, [7, 0])
  const [top, said] = [colours([FRONT, 7, 0]), line()]
  draw(page, [8, 0])
  const saidAgain = line()
  for (let i = 0; i < 3; i++) press(page, 'undo')
  const undone = colours([FRONT, 7, 5], [FRONT_STEP, 7, 4], [FRONT, 7, 0]).includes(RED)
  page.goTo(1)
  const before = colours([FRONT, 0, 15], [OTHER_STEP, 0, 15])
  draw(page, [0, 15])
  const isStepAlone =
    colours([FRONT_STEP, 0, 15])[0] === RED &&
    JSON.stringify(before) === JSON.stringify(colours([FRONT, 0, 15], [OTHER_STEP, 0, 15]))
  page.goTo(3)
  draw(page, [4, 6])
  const isMirrored = colours([LEFT, 4, 6], [RIGHT, 11, 6])
  const isNoted = labelWith(page, 'Seen on: Child, Child with curls') !== null
  press(page, 'done')
  await until(() => !window.get_visible_dialog())
  game.close()
  return { inSteps, isWalkingWithIt, quiet, top, said, saidAgain, undone, isStepAlone, isMirrored, isNoted }
}
