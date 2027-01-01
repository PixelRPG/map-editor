/** The widget half of `earlier-pictures.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'
import { PicturePage } from '@pixelrpg/gjs'

import { drawLook } from '../services/draw-figure.ts'
import type { PicturePlace } from '../services/picture-edits.ts'
import { ownGames, settle } from './every-page.probe.ts'
import { openBoth, SIGN } from './proposal.probe.ts'

export { hasDisplay } from './display.probe.ts'

interface PageInternals {
  _earlier_button: Gtk.ToggleButton
  _earlier_row: Gtk.Widget & { _cards: Gtk.Box; _take_button: Gtk.Button }
}

const handsOn = (page: PicturePage) => {
  const { _earlier_button: clock, _earlier_row: row } = page as unknown as PageInternals
  const cards = () => {
    const all: Gtk.ToggleButton[] = []
    for (let one = row._cards.get_first_child(); one; one = one.get_next_sibling()) all.push(one as Gtk.ToggleButton)
    return all
  }
  return {
    hasClock: () => clock.get_visible(),
    open: () => clock.set_active(true),
    names: () => cards().map((card) => (card.get_child()?.get_last_child() as Gtk.Label).get_label()),
    choose: (at: number) => cards()[at].emit('clicked'),
    take: () => row._take_button.emit('clicked'),
    /** One pixel, as a hand does it. */
    stroke(row: number, column: number) {
      page.canvas.emit('stroke-began', column, row)
      page.canvas.emit('stroke-ended')
    },
  }
}

/** Somebody draws on a sign and a figure of our packs, and has both as they were. */
export async function takeBackTheBeginning() {
  const both = await openBoth(undefined, ownGames())
  const { store, window } = both
  const pixels = (place: PicturePlace) => store.pictures.read(place)?.data.join()
  const sign = await both.openPage(SIGN)
  const before = pixels(SIGN)
  const hands = handsOn(sign)
  const hadClock = hands.hasClock()
  hands.stroke(0, 0)
  const hasClock = hands.hasClock()
  hands.open()
  settle()
  const names = hands.names()
  hands.choose(0)
  const isOnlyShown = pixels(SIGN) !== before
  hands.take()
  const isBack = pixels(SIGN) === before
  const namesAfter = hands.names()
  await both.leave(sign)

  const figure = 'people-child'
  const all = Array.from({ length: 21 }, (_, spriteId) => ({ spriteSetId: figure, spriteId }))
  const now = () => all.map(pixels).join('|')
  const was = now()
  void drawLook(store, window, figure)
  await until(() => !!both.page())
  settle()
  const page = both.page() as PicturePage
  const figureHands = handsOn(page)
  figureHands.stroke(8, 8)
  const changed = all.filter((place, at) => pixels(place) !== was.split('|')[at]).length
  figureHands.open()
  settle()
  figureHands.choose(0)
  figureHands.take()
  const isFigureBack = now() === was
  page.activate_action('picture.undo', null)
  const isUndone = all.filter((place, at) => pixels(place) !== was.split('|')[at]).length === changed
  await both.leave(page)
  // Somebody comes again: the sheet of the day is still there.
  const again = await both.openPage(SIGN)
  const isThereAgain = handsOn(again).hasClock()
  await both.leave(again)
  both.close()
  return { hadClock, hasClock, names, isOnlyShown, isBack, namesAfter, changed, isFigureBack, isUndone, isThereAgain }
}
