// What the Zones page lists. GTK-free and without gettext, so it can be
// unit-tested; the widget owns the words.

import { type ZoneData, zoneColour } from '@pixelrpg/engine'

/** One row of the Zones page. */
export interface ZoneRow {
  id: string
  name: string
  /** The colour the zone has on the map. */
  colour: string
  /** How many tiles of the map are in it. */
  tiles: number
  /** The tools paint this one. */
  armed: boolean
}

/** The zones of a map in the order of the file, which is what gives each its colour. */
export function zoneRows(zones: readonly ZoneData[], armedId: string | null): ZoneRow[] {
  return zones.map((zone, index) => ({
    id: zone.id,
    name: zone.name,
    colour: zoneColour(index),
    tiles: zone.cells.reduce((sum, [, first, last]) => sum + last - first + 1, 0),
    armed: zone.id === armedId,
  }))
}
