/** The widget half of `roster-tap.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { CharacterDefinition } from '@pixelrpg/engine'
import { SignalScope } from '@pixelrpg/gjs'
import { wireRosterSelection } from './cast-view.wiring.ts'
import { CastRosterRow } from './roster-row.ts'

export { hasDisplay } from '../display.probe.ts'

/** Tap the only figure of a list, which is chosen from the start: what the list reports. */
export function tapChosenFigure(): string[] {
  Adw.init()
  const list = new Gtk.ListBox()
  const hero = { id: 'hero', name: 'Hero', spriteSetId: '', animations: [] } as unknown as CharacterDefinition
  const row = new CastRosterRow(hero, null)
  list.append(row)
  list.select_row(row)
  const told: string[] = []
  const scope = new SignalScope()
  wireRosterSelection(
    scope,
    list,
    (id) => told.push(id),
    () => told.push('open'),
  )
  list.emit('row-activated', row)
  scope.disconnectAll()
  return told
}
