/** The widget half of `row-context-menu.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */
import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { CharacterDefinition, EntityDefinition } from '@pixelrpg/engine'
import { countAlive } from '@pixelrpg/gjs/live-count'

// The barrel: it registers every type the views' templates name.
import { CastView, ObjectsView } from './index.ts'

export { hasDisplay } from './display.probe.ts'

/** Rows of the Characters list that stayed after ten changes to the cast. */
export function characterRowsAlive(): Promise<number> {
  Adw.init()
  const view = new CastView()
  const { _rows: rows } = view as unknown as { _rows: Map<string, Gtk.Widget> }
  const cast = [{ id: 'ada', name: 'Ada', spriteSetId: 'none', animations: [] }] as unknown as CharacterDefinition[]
  return countAlive(10, () => {
    view.setCharacters(cast, new Map())
    const row = rows.get('ada') as Gtk.Widget
    view.setCharacters([], new Map())
    return row
  })
}

/** Rows of the Things list that stayed after ten changes to the things. */
export function thingRowsAlive(): Promise<number> {
  Adw.init()
  const view = new ObjectsView()
  const { _peerDots: dots } = view as unknown as { _peerDots: Map<string, Gtk.Widget> }
  const things: EntityDefinition[] = [{ id: 'chest', name: 'Chest', components: [] }]
  return countAlive(10, () => {
    view.setObjects(things)
    const row = dots.get('chest')?.get_ancestor(Adw.ActionRow.$gtype) as Gtk.Widget
    view.setObjects([])
    return row
  })
}
