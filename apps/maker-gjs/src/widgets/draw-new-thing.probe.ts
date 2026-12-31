/** The widget half of `draw-new-thing.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import { colourAt } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import type { PicturePage } from '@pixelrpg/gjs'

import { drawNewFigure, drawNewThing } from '../services/draw-new-look.ts'
import { offeredTemplates } from '../services/entity-templates.ts'
import { bringOwnLook, type OwnLook } from '../services/own-look.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { find, isLabel, wayToDraw } from './draw-new-figure.probe.ts'
import { draw } from './draw-picture.probe.ts'
import { openGame, settle } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

const RED = '#c03a40'
const templateOf = (id: string) => offeredTemplates().filter((template) => template.id === id)[0]

/** The window for a new thing of `template`, and the way from there to the drawing page. */
export async function openNewThing(
  template: string,
  size?: { width: number; height: number },
  drawIt = 'Draw it yourself',
) {
  const game = await openGame(size, undefined, false)
  const { window, parts } = game
  game.act('mode', 'library')
  const open = () => {
    parts._library_view.objectsView.presentNewThing(templateOf(template))
    settle()
    return wayToDraw(window, window.get_visible_dialog() as Adw.Dialog, drawIt)
  }
  return { ...game, store: parts._projectStore, open }
}

/** Draw a new `template`, look once more, and make it: what the page and the game show. */
export async function drawThing(template: string) {
  const { store, open, close } = await openNewThing(template)
  const before = new Set(store.entities().map(({ id }) => id))
  const way = open()
  const look = way.group.getFigure()
  const page = await way.openPage()
  const [paper] = way.inside(page)._papers
  const isGuided = paper.guide !== null && paper.below === null
  way.inside(page)._near_colours.emit('colour-chosen', RED)
  draw(page, [6, 3], [9, 3])
  await way.leave(page)
  const isPicked = way.group.getOwnLook()?.drawing !== undefined && way.group.getFigure() === undefined
  const isCalled = find(way.group, isLabel('Own drawing')) !== null
  // Nothing is in the game before "Create".
  const isHeld = !store.data?.spriteSets.some(({ id }) => id.startsWith('own-'))
  const again = await way.openPage()
  const last = way.line(again)
  await way.leave(again)
  way.press('Create')
  await until(() => store.entities().some(({ id }) => !before.has(id)))
  settle()
  const made = store.entities().find(({ id }) => !before.has(id))
  const visual = made?.components.find(({ type }) => type === 'visual')
  const place = { spriteSetId: String(visual?.spriteSetId), spriteId: Number(visual?.spriteId) }
  const data = store.resource?.spriteSets.get(place.spriteSetId)?.data
  const picture = store.pictures.read(place)
  const sprite = data?.sprites.find(({ id }) => id === place.spriteId)
  const next = open()
  const isForgotten = (await next.openPage()).isClear
  close()
  return {
    hasLook: look !== undefined,
    isGuided,
    isPicked,
    isCalled,
    isHeld,
    last,
    sheet: { id: place.spriteSetId, kind: data?.kind, sprites: data?.sprites.length },
    isNamed: made !== undefined && [data?.name, sprite?.name].includes(made.name),
    pixel: picture && colourAt(picture, 6, 3),
    isForgotten,
  }
}

type Way = Awaited<ReturnType<typeof openNewThing>>

/** Draw straight for the store, with `strokes` on the page, and hand over what comes out. */
async function drawn(
  { window }: Way,
  form: ReturnType<typeof wayToDraw>,
  begin: (onDrawn: (look: OwnLook | null) => void) => Promise<void>,
  strokes: (page: PicturePage) => void,
) {
  let look: OwnLook | null | undefined
  await begin((one) => {
    look = one
  })
  const page = await form.openedPage()
  strokes(page)
  const { width, height } = page.picture
  await form.leave(page)
  await until(() => look !== undefined && window.get_visible_dialog() !== null)
  return { look: look as OwnLook, size: [width, height] }
}

const sheetsOf = (store: ProjectStore) => store.data?.spriteSets.filter(({ id }) => id.startsWith('own-')).length

/** Two drawn doors, taken back one after the other, and one that something else shows by now. */
export async function takeBack() {
  const way = await openNewThing('door')
  const { store, close } = way
  const form = way.open()
  const drawDoor = async (y?: number) => {
    const strokes = (page: PicturePage) => y !== undefined && draw(page, [2, y], [8, y])
    const begin = (onDrawn: (look: OwnLook | null) => void) =>
      drawNewThing(store, templateOf('door'), form.group, undefined, onDrawn)
    return (await drawn(way, form, begin, strokes)).look
  }
  const first = await bringOwnLook(store, await drawDoor(2), 'One')
  const second = await bringOwnLook(store, await drawDoor(5), 'Two')
  if (!first || !second) throw new Error('nothing was stored')
  const { spriteSetId, ids } = second.picture
  const count = () => store.resource?.spriteSets.get(spriteSetId)?.data?.sprites.length
  const answers = [first.picture.spriteSetId === spriteSetId, count(), second.undo(), count()]
  // The page begins with it again.
  const again = await drawDoor()
  const isBack = !!again?.drawing?.picture && colourAt(again.drawing.picture, 2, 5) !== null
  const [door] = store.entities()
  const wear = (spriteId: number) =>
    store.upsertEntity({ ...door, id: 'wears-it', components: [{ type: 'visual', spriteSetId, spriteId }] }, 'game')
  wear(first.picture.ids[0])
  const whileUsed = first.undo()
  store.removeEntity('wears-it', 'game')
  const last = [first.undo(), sheetsOf(store)]
  close()
  return { answers, isBack, whileUsed, last, isOne: ids.length === 1 }
}

/** Make a drawn `template`, begin the next one, and only then take the first back: which rows are on the page. */
export async function beginAnother(template: string) {
  const way = await openNewThing(template)
  const { store, close } = way
  const form = way.open()
  const rows: number[] = []
  const onPage = (strokes: (page: PicturePage) => void) =>
    drawn(way, form, (on) => drawNewThing(store, templateOf(template), form.group, undefined, on), strokes)
  const first = await onPage((page) => draw(page, [2, 5], [8, 5]))
  const made = await bringOwnLook(store, first.look, 'One')
  await onPage((page) => draw(page, [2, 9], [8, 9]))
  const isOut = made?.undo()
  const { look } = await onPage(({ picture }) => {
    for (const y of [5, 9]) if (colourAt(picture, 2, y) !== null) rows.push(y)
  })
  look.drawing?.finished()
  close()
  return { isOut, rows }
}

/** Begin over the look `first`, go on over `second`: how large the page is and how tall the sheet says it is, both times. */
export async function goOnOver(heights: { readonly first?: number; readonly second?: number }) {
  const way = await openNewThing('npc')
  const { store, close } = way
  const form = way.open()
  const [first, second] = [...(store.resource?.spriteSets.values() ?? [])]
    .flatMap(({ data }) => (data?.kind === 'character' && data.spriteHeight === 16 ? data : []))
    .slice(0, 2)
  if (!first || !second) throw new Error('the game has no two figures')
  if (heights.first) store.sheets.setWorldHeight(first.id, heights.first)
  if (heights.second) store.sheets.setWorldHeight(second.id, heights.second)
  const over = async (sheet: string, strokes: (page: PicturePage) => void) => {
    const { look } = await drawn(way, form, (on) => drawNewFigure(store, form.group, sheet, on), strokes)
    return look
  }
  const begun = await over(first.id, (page) => draw(page, [6, 3], [9, 3]))
  const later = await over(second.id, () => {})
  // Or it would be on the page of the next game with this id.
  later.drawing?.finished()
  close()
  return [begun, later].map(({ sheet }) => sheet.data.worldHeight ?? null)
}
