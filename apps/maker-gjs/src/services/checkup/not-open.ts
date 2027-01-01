import type { MissingMap, UnreadBuilding, UnreadPiece } from '@pixelrpg/engine'

import type { UnreadOnMap } from '../unread-on-maps.ts'
import type { CheckupMap } from './maps.ts'
import type { CheckupRow } from './row.ts'
import type { MapNames } from './rows.ts'

/** The files and the parts of files that did not open. */
export interface NotOpenInput {
  readonly maps?: readonly CheckupMap[]
  /** The maps whose file could not be read (`GameProjectResource.missingMaps`). */
  readonly missingMaps?: readonly MissingMap[]
  /** What each part of a map that did not open is called (`unreadOnMaps`), `''` for one without a name. */
  readonly unreadOnMaps?: readonly UnreadOnMap[]
  /** The same for each entry of the project file. */
  readonly unreadEntries?: readonly string[]
  /** The sprite sets whose picture did not load (`GameProjectResource.missingPictures`). */
  readonly missingPictures?: Iterable<{ readonly spriteSetId: string; readonly name: string; readonly file: string }>
  /** The sheets that opened without some of their pictures or buildings (`GameProjectResource.unreadOnSheets`). */
  readonly unreadOnSheets?: Iterable<{
    readonly spriteSetId: string
    readonly name: string
    readonly pieces: readonly Pick<UnreadPiece, 'index' | 'at'>[]
    readonly buildings: readonly UnreadBuilding[]
  }>
}

export function notOpenRows(input: NotOpenInput, names: MapNames): CheckupRow[] {
  const rows: CheckupRow[] = []
  for (const { mapId, name, file } of input.missingMaps ?? []) {
    rows.push({
      id: `map-missing:${mapId}`,
      fact: { kind: 'map-missing', name, file },
      severity: 'problem',
      link: null,
    })
  }

  for (const { mapId, names: parts } of input.unreadOnMaps ?? []) {
    const named = [...new Set(parts.filter((name) => name !== ''))]
    rows.push({
      id: `map-parts-unread:${mapId}`,
      fact: { kind: 'map-parts-unread', mapName: names.of(mapId), names: named, count: parts.length },
      severity: 'problem',
      link: null,
    })
  }

  const unread = input.unreadEntries ?? []
  if (unread.length > 0) {
    const fact = { kind: 'entries-unread', names: unread.filter((name) => name !== ''), count: unread.length } as const
    rows.push({ id: 'entries-unread', fact, severity: 'problem', link: null })
  }

  for (const { spriteSetId, name, file } of input.missingPictures ?? []) {
    const mapNames = (input.maps ?? [])
      .filter((map) => map.spriteSetIds?.includes(spriteSetId))
      .map(({ id }) => names.of(id))
    rows.push({
      id: `picture-missing:${spriteSetId}`,
      fact: { kind: 'picture-missing', name, file, mapNames },
      severity: 'problem',
      link: null,
    })
  }

  for (const { spriteSetId, name, pieces, buildings } of input.unreadOnSheets ?? []) {
    const link = { action: 'win.open-tileset', target: spriteSetId }
    const places = pieces.map(({ index, at }) => (at ? { column: at.col + 1, row: at.row + 1 } : { number: index + 1 }))
    if (places.length > 0) {
      const fact = { kind: 'pieces-unread', name, places } as const
      rows.push({ id: `pieces-unread:${spriteSetId}`, fact, severity: 'problem', link })
    }
    if (buildings.length > 0) {
      const named = buildings.flatMap((building) => building.name || [])
      const fact = { kind: 'buildings-unread', name, names: named, count: buildings.length } as const
      // Nobody can mend one in the app, so it leads nowhere.
      rows.push({ id: `buildings-unread:${spriteSetId}`, fact, severity: 'problem', link: null })
    }
  }
  return rows
}
