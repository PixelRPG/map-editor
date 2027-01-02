/** The widget half of `own-ground.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { colourAt } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import { BrushPage, EdgeView, type Engine, PicturePage } from '@pixelrpg/gjs'

import type { ProjectStore } from '../services/project-store.ts'
import type { SceneEditorView } from './scene-editor-view.ts'
import { draw } from './draw-picture.probe.ts'
import { openGame, pause, settle } from './every-page.probe.ts'
import { groundsFor } from './world/ground-choice.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

const MAP = 'village'
const STONES_GREY = '#a9a7a0'

/** A map without the sheet of the grounds. */
const ELSEWHERE = 'forest'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _projectStore: ProjectStore
  readonly _scene_editor_view: SceneEditorView
}

function allIn<T extends Gtk.Widget>(root: Gtk.Widget, kind: new (...args: never[]) => T): T[] {
  const found = root instanceof kind ? [root] : []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) found.push(...allIn(child, kind))
  return found
}

const wordsOn = (widget: Gtk.Widget): string => allIn(widget, Gtk.Label)[0]?.get_label() ?? ''

/** The brushes of somebody's own grounds in the row of a page. */
function brushRow(page: BrushPage) {
  const { _own_ground_chips: chips, _terrain_row: row } = page
  const names = () => Array.from({ length: chips.get_n_toggles() }, (_, at) => chips.get_toggle(at)?.get_tooltip())
  const isInSight = (at: number) => {
    const [isKnown, bounds] = chips.get_toggle(at)?.get_child()?.compute_bounds(row) ?? [false]
    // A brush that is not laid out yet has no width, and would count as seen at the edge.
    if (!isKnown || !bounds || bounds.get_width() === 0) return false
    return bounds.get_x() >= 0 && bounds.get_x() + bounds.get_width() <= row.get_width()
  }
  return { names, isInSight }
}

const toolOf = (view: SceneEditorView) => (view as unknown as { _activeTool: string })._activeTool

/** Two grounds: one with a name and another edge, and one of somebody who only presses Enter. */
export async function drawGrounds() {
  const { window, parts: all, act, close } = await openGame()
  const { _engineCtl, _projectStore: store, _scene_editor_view: view } = all as unknown as Parts
  const engine = () => _engineCtl.engine
  const dialog = () => window.get_visible_dialog() as Adw.Dialog
  const grounds = () => store.resource?.spriteSets.get('own-grounds')?.data?.terrains ?? []
  const isQuestion = () => dialog() !== null && allIn(dialog(), EdgeView).length > 0
  const page = async () => {
    await until(() => dialog() !== null && allIn(dialog(), PicturePage).length > 0)
    settle()
    return allIn(dialog(), PicturePage)[0]
  }
  /** Draw a full tile, and come to the question. */
  const question = async () => {
    act('draw-ground')
    const drawing = await page()
    for (let y = 0; y < 16; y++) draw(drawing, [0, y], [15, y])
    return ask(drawing)
  }
  const ask = async (drawing: PicturePage) => {
    drawing.activate_action('picture.done', null)
    await until(() => isQuestion())
    settle()
    const asked = dialog()
    const edges = allIn(asked, Gtk.ToggleButton)
    return {
      name: allIn(asked, Adw.EntryRow)[0],
      edges,
      // The field for the name has a blue one of its own, which nobody sees.
      done: allIn(asked, Gtk.Button).find((one) => one.has_css_class('pill')),
      tick: (): [string, ...boolean[]] => {
        const on = edges.map((edge) => edge.get_active())
        return [wordsOn(edges[on.indexOf(true)]), ...on]
      },
    }
  }
  const armed = () => engine()?.excalibur?.getActiveTerrain() ?? null
  const nameInHand = () => {
    const hand = armed()
    const ground = grounds().find(({ id }) => id === hand?.terrainId)
    return `${hand?.spriteSetId} ${ground?.name}`
  }
  const inHand: string[] = []
  const kept = async (count: number) => {
    await until(() => dialog() === null && grounds().length === count && armed()?.terrainId === grounds()[count - 1].id)
    inHand.push(nameInHand())
  }
  try {
    act('open-scene-by-id', MAP)
    await until(() => engine()?.currentMapId === MAP && engine()?.areToolsHere() === true)

    // Where the button for a new one is.
    act('sheet-page', 'brush')
    act('set-tool', 'select')
    const first = await question()
    const proposed = first.name.get_text()
    const ticks = [first.tick()]
    dialog().close()
    // The drawing hears of it a moment later.
    await pause(50)
    const back = await page()
    const keptByClosing = grounds().length
    const second = await ask(back)
    second.name.set_text('Lava')
    second.edges[1].set_active(true)
    ticks.push(second.tick())
    second.done?.emit('clicked')
    await kept(1)
    const tool = toolOf(view)

    const third = await question()
    third.done?.emit('clicked')
    await kept(2)

    const hand = armed()
    const painted = engine()?.excalibur?.paintTerrainAt('layer_ground', 3, 20, 'own-grounds', hand?.terrainId ?? '')
    store.liveEngine()?.releaseMap(MAP)
    const laid = store.mapDatas().flatMap(({ layers }) => layers.flatMap(({ sprites = [] }) => sprites))
    const tile = laid.find((one) => one.x === 3 && one.y === 20 && one.spriteSetId === 'own-grounds')
    const edge = store.pictures.read({ spriteSetId: 'own-grounds', spriteId: 0 })
    const offer = await groundsFor(store, MAP)
    const row = brushRow(allIn(window, BrushPage)[0])
    await until(() => row.isInSight(0))
    const isInSight = row.isInSight(0)
    const tab = view.brushes.hand.sheetId
    const chips = row.names()

    act('select-tileset', 'own-grounds')
    await until(() => view.brushes.hand.sheetId === 'own-grounds')
    const fourth = await question()
    fourth.name.set_text('Moss')
    fourth.done?.emit('clicked')
    await kept(3)
    const onOwnTab = [view.brushes.hand.sheetId, [...view.brushes.hand.terrains.values()].map(({ name }) => name)]
    const isDrawn = view.brushes.hand.groundOf(armed())?.tiles.every(Boolean)

    act('open-scene-by-id', ELSEWHERE)
    await until(() => engine()?.currentMapId === ELSEWHERE && engine()?.areToolsHere() === true)
    await until(() => view.brushes.hand.terrains.size > 2 && row.names().length === 3)
    const before = store.mapSheets.has(ELSEWHERE, 'own-grounds')
    act('set-terrain-brush', `own-grounds/${grounds()[0].id}`)
    await until(() => nameInHand().endsWith('Lava'))
    const isLaid = engine()?.excalibur?.paintTerrainAt('layer_ground', 2, 2, 'own-grounds', grounds()[0].id)
    return {
      proposed,
      ticks,
      isBackAtDrawing: !back.picture.data.every((byte) => byte === 0),
      keptByClosing,
      inHand,
      chips,
      isInSight,
      tab,
      tool,
      onOwnTab,
      isDrawn,
      elsewhere: [before, store.mapSheets.has(ELSEWHERE, 'own-grounds'), isLaid],
      painted: painted ? tile?.spriteSetId : null,
      hasStones: !!edge && colourAt(edge, 2, 8) === STONES_GREY,
      offered: offer && 'grounds' in offer ? offer.grounds.map(({ label }) => label) : [],
    }
  } finally {
    close()
  }
}
