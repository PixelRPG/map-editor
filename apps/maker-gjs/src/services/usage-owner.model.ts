import { effectiveLanguages, type GameProjectData, type MapData, resolveText, type UsageOwner } from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'

/** Who names a flag or an item, as its "Used in" row shows it. String-free; `widgets/game/usage-title.ts` owns the words. */
export interface UsageOwnerRow {
  readonly ownerKind: UsageOwner['kind']
  /** The owner's own name (a placement's name wins over its definition's). */
  readonly ownerName: string
  /** The map it is on, or `null` for a library thing, an item, a routine or a task. */
  readonly mapName: string | null
  /** Where a tap goes; `null` when no page shows the owner. */
  readonly link: CheckupLink | null
}

/** The part of a flag or item usage that says where it is. */
export interface UsagePlace {
  readonly mapId: string | null
  readonly placementId: string | null
  readonly owner: UsageOwner
}

export interface UsageOwnersInput {
  readonly project: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'tasks' | 'languages'> &
    Partial<Pick<GameProjectData, 'name'>>
  readonly maps: readonly MapData[]
  /** Ids of library entries that are characters: their tap opens the Cast. */
  readonly characterIds: readonly string[]
}

/** A lookup from a usage to its owner's name and link; build it once per list. */
export function usageOwnerLookup(input: UsageOwnersInput): (usage: UsagePlace) => UsageOwnerRow {
  const { project, maps, characterIds } = input
  const locale = effectiveLanguages(project.languages).default
  const defs = new Map((project.entityLibrary ?? []).map((d) => [d.id, d]))
  const items = new Map((project.items ?? []).map((i) => [i.id, i]))
  const routines = new Map((project.routines ?? []).map((r) => [r.id, r]))
  const tasks = new Map((project.tasks ?? []).map((t) => [t.id, t]))
  const mapById = new Map(maps.map((m) => [m.id, m]))
  const characters = new Set(characterIds)

  return ({ mapId, placementId, owner }) => {
    const { kind, id } = owner
    if (kind === 'item') {
      const item = items.get(id)
      return {
        ownerKind: kind,
        ownerName: item ? resolveText(item.name, locale, locale) : id,
        mapName: null,
        link: items.has(id) ? { action: 'win.edit-item', target: id } : { action: 'win.game-section', target: 'items' },
      }
    }
    if (kind === 'routine') {
      const link: CheckupLink = { action: 'win.edit-routine', target: id }
      return { ownerKind: kind, ownerName: routines.get(id)?.name ?? id, mapName: null, link }
    }
    if (kind === 'task') {
      const title = tasks.get(id)?.title
      const link: CheckupLink = { action: 'win.edit-task', target: id }
      return { ownerKind: kind, ownerName: title ? resolveText(title, locale, locale) : id, mapName: null, link }
    }
    if (kind === 'game') {
      const link: CheckupLink = { action: 'win.game-section', target: 'start' }
      return { ownerKind: kind, ownerName: project.name ?? id, mapName: null, link }
    }
    const map = mapId ? mapById.get(mapId) : undefined
    const mapName = map ? map.name?.trim() || map.id : null
    if (kind === 'map' || kind === 'area') {
      const area = kind === 'area' ? map?.zones?.find((zone) => zone.id === id) : undefined
      return {
        ownerKind: kind,
        ownerName: area?.name ?? mapName ?? id,
        mapName,
        link: map ? { action: 'win.open-scene-by-id', target: map.id } : null,
      }
    }
    const placement = map?.objectPlacements?.find((p) => p.id === placementId)
    const link: CheckupLink | null =
      mapId && placementId
        ? { action: 'win.focus-placement', target: [mapId, placementId] }
        : defs.has(id)
          ? { action: characters.has(id) ? 'win.open-character' : 'win.open-object', target: id }
          : null
    return {
      ownerKind: kind,
      ownerName: placement?.overrides?.name?.trim() || placement?.inline?.name || defs.get(id)?.name || id,
      mapName,
      link,
    }
  }
}
