/** The widget half of `two-panes.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import type Adw from '@girs/adw-1'
import type { FloatingFab, RightInspector, SceneEditor, TileSheet } from '@pixelrpg/gjs'

import applicationStyle from '../application.css'
import { onOneAnother } from './cut-off.probe.ts'
import { threeWindowButtons } from './desktop.probe.ts'
import { MAP, mapIsOpen, openGame, settle } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

/** The window's private parts that are measured. */
interface Parts {
  _scene_editor_view: { _editor: SceneEditor; _inspector: RightInspector; _pages: { brush: { _sheet: TileSheet } } }
  _atlas_view: Gtk.Widget & {
    _split: Adw.OverlaySplitView
    _preview_zoom: Gtk.Widget
    _selection_bar: Gtk.Widget
    _page_actions: Gtk.Box
    _play_fab: FloatingFab
    focusScene(id: string): void
  }
}

/** `[left, top, right, bottom]` of `widget` in the window. */
function placeIn(window: Gtk.Widget, widget: Gtk.Widget): [number, number, number, number] {
  const [, rect] = widget.compute_bounds(window)
  const { x, y } = rect.origin
  return [x, y, x + rect.size.width, y + rect.size.height]
}

/** What a phone on its side, or a bigger screen, has in sight on the page of a map and in World. */
export async function seenAt(width: number, height: number) {
  const settings = Gtk.Settings.get_default()
  const display = Gdk.Display.get_default()
  if (!settings || !display) throw new Error('No screen')
  const ownButtons = threeWindowButtons(settings)
  const style = new Gtk.CssProvider()
  style.load_from_string(applicationStyle)
  Gtk.StyleContext.add_provider_for_display(display, style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
  const moves = settings.gtk_enable_animations
  settings.gtk_enable_animations = false
  const game = await openGame({ width, height }, undefined, false)
  try {
    const { window, act } = game
    const { _scene_editor_view: map, _atlas_view: world } = window as unknown as Parts
    act('mode', 'world')
    settle()
    const isListOpen = world._split.get_show_sidebar()
    world.focusScene(MAP)
    settle()
    const onWorld = onOneAnother(world)
    // As wide as it gets: the German word, and the arrow of a game for several.
    world._play_fab.label = 'Spielen'
    world._play_fab.showMenu = true
    settle()
    const [zoomStart, , zoomEnd] = placeIn(window, world._preview_zoom)
    const [mapBarStart] = placeIn(window, world._selection_bar)
    const [newMapStart, , newMapEnd] = placeIn(window, world._page_actions.get_first_child() as Gtk.Widget)
    const [playStart] = placeIn(window, world._play_fab)

    act('open-scene-by-id', MAP)
    await mapIsOpen(game.parts)
    settle()
    const { toolGroup: tools } = map._editor
    const isShutWithTools = tools.get_mapped()
    act('sheet-page', 'brush')
    settle()
    const onMap = onOneAnother(map._editor)
    const { _sheet: sheet } = map._pages.brush
    const tilePx = (sheet.grid?.tileHeight ?? 0) * sheet.scale
    const [, top] = placeIn(window, sheet)
    const [left, , right] = placeIn(window, tools)
    return {
      isListOpen,
      onWorld,
      besideNewMap: [newMapStart - zoomEnd, playStart - newMapEnd],
      zoomStart,
      mapBarStart,
      isShutWithTools,
      onMap,
      mapPx: map._editor.get_width(),
      areToolsInPanel: tools.is_ancestor(map._inspector),
      areToolsInSight: tools.get_mapped() && left >= 0 && right <= width,
      rowsOfTiles: tilePx > 0 ? (height - top) / tilePx : 0,
    }
  } finally {
    game.close()
    settings.gtk_enable_animations = moves
    ownButtons()
    Gtk.StyleContext.remove_provider_for_display(display, style)
  }
}
