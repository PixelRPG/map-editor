/** The widget half of `draw-new-figure.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { colourAt } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import { PicturePage } from '@pixelrpg/gjs'

import { draw } from './draw-picture.probe.ts'
import { openGame, settle } from './every-page.probe.ts'
import { FigureChoiceGroup } from './objects/figure-choice.ts'

export { hasDisplay } from './display.probe.ts'

const RED = '#c03a40'

export function find<T extends Gtk.Widget>(
  root: Gtk.Widget | null,
  isMeant: (widget: Gtk.Widget) => widget is T,
): T | null {
  if (!root || isMeant(root)) return root as T | null
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = find(child, isMeant)
    if (found) return found
  }
  return null
}
export const isLabel =
  (words: string) =>
  (widget: Gtk.Widget): widget is Gtk.Label =>
    widget instanceof Gtk.Label && widget.label === words
export const isButton =
  (words: string) =>
  (widget: Gtk.Widget): widget is Gtk.Button =>
    widget instanceof Gtk.Button && find(widget, isLabel(words)) !== null
export const isPage = (widget: Gtk.Widget): widget is PicturePage => widget instanceof PicturePage
const isGroup = (widget: Gtk.Widget): widget is FigureChoiceGroup => widget instanceof FigureChoiceGroup

interface Inside {
  _hint: Gtk.Label
  _papers: ReadonlyArray<{ readonly guide: unknown; readonly below: unknown }>
  _picture_row: Record<'_sides' | '_steps', { _small: ReadonlyArray<{ _guide: unknown }> }>
  _near_colours: { emit(name: string, colour: string): void }
}

/** "New character" of `kind` in a game with a hero, and the way from there to the drawing page. */
export async function openNewFigure(
  kind = 'Person',
  size?: { width: number; height: number },
  drawIt = 'Draw it yourself',
) {
  const game = await openGame(size, undefined, false)
  const { window, parts } = game
  const store = parts._projectStore
  game.act('mode', 'library')
  game.act('new-character')
  settle()
  const form = window.get_visible_dialog() as Adw.Dialog
  find(form, isButton(kind))?.emit('clicked')
  settle()
  return { ...game, store, ...wayToDraw(window, form, drawIt) }
}

/** From a window that asks for a look to the drawing page and back. */
export function wayToDraw(window: Adw.ApplicationWindow, form: Adw.Dialog, drawIt = 'Draw it yourself') {
  const group = find(form, isGroup) as FigureChoiceGroup
  const inside = (page: PicturePage) => page as unknown as Inside
  const openedPage = async (): Promise<PicturePage> => {
    await until(() => find(window.get_visible_dialog(), isPage) !== null)
    settle()
    return find(window.get_visible_dialog(), isPage) as PicturePage
  }
  return {
    form,
    group,
    openPage(): Promise<PicturePage> {
      find(form, isButton(drawIt))?.emit('clicked')
      return openedPage()
    },
    openedPage,
    async leave(page: PicturePage) {
      page.activate_action('picture.done', null)
      await until(() => window.get_visible_dialog() === form)
    },
    press: (words: string) => find(form, isButton(words))?.emit('clicked'),
    inside,
    line: (page: PicturePage) => (inside(page)._hint.get_visible() ? inside(page)._hint.label : null),
  }
}

/** Draw a person from the front, look once more, and make them. */
export async function drawPerson() {
  const way = await openNewFigure()
  const { store, group } = way
  const before = new Set(store.entities().map(({ id }) => id))
  const page = await way.openPage()
  const { _papers: papers, _near_colours: colours } = way.inside(page)
  /** Which small pictures show the pale figure, the sides and then the steps. */
  const pale = () => {
    const { _sides: sides, _steps: steps } = way.inside(page)._picture_row
    return [sides, steps].map(({ _small: all }) => all.map(({ _guide: guide }) => guide !== null))
  }
  // The look that is picked is no part of the drawing.
  const isGuided = papers.every(({ guide, below }) => guide !== null && below === null)
  const empty = way.line(page)
  const paleBefore = pale()
  colours.emit('colour-chosen', RED)
  for (const y of [1, 2, 3]) draw(page, [6, y], [9, y])
  draw(page, [6, 0])
  const cut = way.line(page)
  const paleAfter = pale()
  page.goTo(1)
  const onStep = [colourAt(page.picture, 6, 0), way.line(page)]
  draw(page, [0, 5])
  await way.leave(page)
  const isPicked = group.getOwnLook()?.drawing !== undefined && group.getFigure() === undefined
  const isCalled = find(group, isLabel('Own drawing')) !== null

  const again = await way.openPage()
  const [last, ownStep] = [way.line(again), (again.goTo(1), colourAt(again.picture, 0, 5))]
  await way.leave(again)
  way.press('Create')
  await until(() => store.entities().some(({ id }) => !before.has(id)))
  const made = store.entities().find(({ id }) => !before.has(id))
  const visual = made?.components.find(({ type }) => type === 'visual')
  const spriteSetId = String(visual?.spriteSetId)
  const data = store.resource?.spriteSets.get(spriteSetId)?.data
  const at = (spriteId: number, x: number, y: number) => {
    const picture = store.pictures.read({ spriteSetId, spriteId })
    return picture && colourAt(picture, x, y)
  }
  const sheet = { name: data?.name === made?.name, kind: data?.kind, sprites: data?.sprites.length }
  // Standing from the front, the step with the hand's own pixel, and from behind the same face.
  const pixels = [at(3, 6, 1), at(4, 0, 5), at(0, 6, 1)]
  settle()

  way.act('new-character')
  settle()
  const next = way.window.get_visible_dialog() as Adw.Dialog
  find(next, isButton('Person'))?.emit('clicked')
  settle()
  find(next, isButton('Draw it yourself'))?.emit('clicked')
  await until(() => find(way.window.get_visible_dialog(), isPage) !== null)
  const isForgotten = (find(way.window.get_visible_dialog(), isPage) as PicturePage).isClear
  way.close()
  return {
    isGuided,
    empty,
    paleBefore,
    paleAfter,
    cut,
    onStep,
    isPicked,
    isCalled,
    last,
    ownStep,
    sheet,
    pixels,
    isForgotten,
  }
}

/** Draw, and wipe it all again: the figure that was picked before is the look. */
export async function wipeIt() {
  const way = await openNewFigure('Pet')
  const { group } = way
  const look = group.getFigure()
  const first = await way.openPage()
  await way.leave(first)
  const afterNothing = group.getFigure() === look && group.getOwnLook() === undefined
  const page = await way.openPage()
  draw(page, [6, 3], [9, 9])
  await way.leave(page)
  const isPicked = group.getOwnLook() !== undefined
  const again = await way.openPage()
  again.activate_action('picture.clear', null)
  await way.leave(again)
  const afterWiping = group.getFigure() === look && group.getOwnLook() === undefined
  way.close()
  return { hasLook: look !== undefined, afterNothing, isPicked, afterWiping }
}
