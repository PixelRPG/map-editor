/** The widget half of `map-ground.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { fillOf } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { Engine } from '@pixelrpg/gjs'

import { openGame } from './every-page.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

const MAP = 'village'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _projectStore: {
    readonly resource: { readonly maps: ReadonlyMap<string, MapOnScreen> }
  }
}
interface MapOnScreen {
  syncShadowToMapData(): void
  readonly mapData: Parameters<typeof fillOf>[0]
}

function rowsIn(root: Gtk.Widget): Adw.ActionRow[] {
  if (root instanceof Adw.ActionRow) return [root]
  const rows: Adw.ActionRow[] = []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) rows.push(...rowsIn(child))
  return rows
}

export interface GroundReport {
  /** The titles of the list, over the map as it came. */
  readonly offered: readonly string[]
  /** The ground of the map: as it came, chosen, taken back, and chosen while one builds alone in a run that goes on. */
  readonly grounds: readonly string[]
  /** Whether a list opened while the game was played. */
  readonly opensInPlay: boolean
  readonly isRunAlive: boolean
}

/** Give the village another ground, take it back, and do it again in the middle of a run. */
export async function chooseGrounds(): Promise<GroundReport> {
  const { window, parts: all, act, close } = await openGame()
  const parts = all as unknown as Parts
  const engine = () => parts._engineCtl.engine
  const ground = () => {
    const map = parts._projectStore.resource.maps.get(MAP)
    map?.syncShadowToMapData()
    const sprite = map && fillOf(map.mapData)?.sprite
    return `${sprite?.spriteSetId}#${sprite?.spriteId}`
  }
  const list = async () => {
    act('map-ground')
    await until(() => window.get_visible_dialog() !== null)
    return rowsIn(window.get_visible_dialog() as Gtk.Widget)
  }
  const choose = async (title: string) => {
    const row = (await list()).find((one) => one.get_title() === title)
    if (!row) throw new Error(`no ground "${title}"`)
    const before = ground()
    row.emit('activated')
    await until(() => ground() !== before && window.get_visible_dialog() === null)
    return ground()
  }
  try {
    act('open-scene-by-id', MAP)
    await until(() => engine()?.currentMapId === MAP && engine()?.areToolsHere() === true)
    const grounds = [ground()]
    const offered = (await list()).map((row) => row.get_title())
    window.get_visible_dialog()?.force_close()
    grounds.push(await choose('Cobbles'))
    act('undo')
    grounds.push(ground())

    act('play')
    await until(() => engine()?.isPlayedHere() === true)
    act('map-ground')
    // It answers in the same moment while somebody plays, and a list would need its pictures first.
    await new Promise((resolve) => setTimeout(resolve, 500))
    const opensInPlay = window.get_visible_dialog() !== null
    act('play')
    await until(() => engine()?.areToolsHere() === true)
    grounds.push(await choose('Cobbles'))
    return { offered, grounds, opensInPlay, isRunAlive: engine()?.isWorldAlive() ?? false }
  } finally {
    close()
  }
}
