import { type GameProjectData, type MapData, unreadEntriesOf, unreadMapEntriesOf } from '@pixelrpg/engine'

/** What one map opened without. */
export interface UnreadOnMap {
  readonly mapId: string
  /** What each part is called, `''` for one without a name. */
  readonly names: readonly string[]
}

/** The maps this build could not read whole, because a newer app wrote them. */
export function unreadOnMaps(project: GameProjectData, maps: readonly MapData[]): UnreadOnMap[] {
  const unread = unreadEntriesOf(project).flatMap(({ list, entry }) => (list === 'entityLibrary' ? [entry] : []))
  const library = new Map([...(project.entityLibrary ?? []), ...unread].map((entry) => [textOf(entry, 'id'), entry]))
  return maps.flatMap((map) => {
    const names = unreadMapEntriesOf(map).map(({ entry }) => nameOf(entry, library))
    return names.length > 0 ? [{ mapId: map.id, names }] : []
  })
}

/** A thing on a map is often called what its entry in the library is. An id is no name: it says nothing to anybody. */
function nameOf(entry: unknown, library: ReadonlyMap<string, unknown>): string {
  const { overrides, inline } = (entry ?? {}) as { overrides?: unknown; inline?: unknown }
  const candidates = [entry, overrides, inline, library.get(textOf(entry, 'defId'))]
  return candidates.map((one) => textOf(one, 'name')).find((name) => name !== '') ?? ''
}

function textOf(value: unknown, key: 'id' | 'defId' | 'name'): string {
  const text = (value as Record<string, unknown> | null | undefined)?.[key]
  return typeof text === 'string' ? text.trim() : ''
}
