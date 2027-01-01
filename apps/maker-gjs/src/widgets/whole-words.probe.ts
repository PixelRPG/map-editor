/** The widget half of `whole-words.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'
import { BrushPage } from '@pixelrpg/gjs'
import { gettext } from 'gettext'

import { cutOff } from './cut-off.probe.ts'
import { mapIsOpen, openGame, settle, tourOfDrawing } from './every-page.probe.ts'
import { LARGE, onNextFrame, screenIn } from './large-text.probe.ts'
import { Walk } from './walk.test-data.ts'

export { hasDisplay } from './display.probe.ts'

const SCREENS = {
  'a phone with large letters': { width: 360, height: 640, letters: LARGE },
  'a desktop': { width: 1280, height: 720, letters: 1 },
} as const
export type Screen = keyof typeof SCREENS

function brushPageIn(widget: Gtk.Widget): BrushPage | null {
  if (widget instanceof BrushPage) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const page = brushPageIn(child)
    if (page) return page
  }
  return null
}

/** Every word that ends in "…", and what reaches over an edge, by its place: on the page to draw on and where one takes a brush or a ground; and how many places there were. */
export async function wordsCutShort(language: string, screen: Screen, limitMs: number) {
  const { letters, ...size } = SCREENS[screen]
  const { letters: setLetters, close } = screenIn(language)
  setLetters(letters)
  const cut: Record<string, readonly string[]> = {}
  let places = 0
  const look = async (place: string, root: Gtk.Widget | null): Promise<void> => {
    places++
    if (!root) {
      cut[place] = ['did not open']
      return
    }
    // What follows a frame later: a page with a breakpoint of its own.
    for (let i = 0; i < 2; i++) {
      settle()
      await onNextFrame(root)
    }
    settle()
    // No name is let through: the shipped ones and ours are as long as we make them.
    const { words, parts } = cutOff(root, () => false)
    if (words.length + parts.length > 0) cut[place] = [...words, ...parts]
  }
  const seeBrushes = async (walk: Walk) => {
    const {
      window,
      parts: game,
      act,
      close: closeGame,
    } = await openGame(size, undefined, false, undefined, 'blank-starter')
    act('open-scene-by-id', 'blank-scene')
    walk.does('waits for the map')
    await mapIsOpen(game, 'blank-scene')
    walk.does('waits for the grounds')
    act('map-ground')
    await until(() => window.get_visible_dialog() !== null)
    await look('the grounds of a map', window.get_visible_dialog())
    window.get_visible_dialog()?.force_close()
    act('sheet-page', 'brush')
    const page = brushPageIn(window)
    if (!page) throw new Error('no page with the brushes')
    for (const mode of ['things', 'zones', 'tiles'] as const) {
      page.mode = mode
      await look(`the brushes: ${mode}`, window)
    }
    const colours = ['Brown with grass', 'Grey with grass'].map((name) => ({ name, paintable: null }))
    const parts = ['Roof', 'Flags', 'Cloth'].map((id) => ({ id, name: gettext(id), colours, chosen: 0 }))
    page.setBuilding({ id: 'castle', parts })
    await look('the brushes: a building in the hand', window)
    closeGame()
  }
  const drawing = tourOfDrawing(look, size)
  try {
    const walk = new Walk()
    await walk.within(limitMs, async () => {
      await seeBrushes(walk)
      for (const { go } of drawing.stages) await go(walk)
    })
  } finally {
    drawing.close()
    close()
  }
  return { cut, places }
}
