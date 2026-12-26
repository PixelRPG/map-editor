import { projectRoleSound, SOUND_ROLES, type SoundRole } from '../services/sound-roles.ts'
import { type ActionData, rawBlockBodies } from '../types/data/ActionData.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import type { SpriteSetData } from '../types/data/SpriteSetData.ts'
import { placementOwner, type UsageOwner } from './usage-owner.ts'

/** Which piece of data names the sound. */
export type SoundUsageVia = 'play-sfx' | 'change-music' | 'pickup' | 'swing' | 'music' | 'ground' | SoundRole

/** One place that names one sound. */
export interface SoundUsage {
  readonly soundId: string
  readonly via: SoundUsageVia
  /** The map holding the placement or the music; `null` for the library and the game. */
  readonly mapId: string | null
  /** The placement; `null` for everything else. */
  readonly placementId: string | null
  readonly owner: UsageOwner
}

type Where = Pick<SoundUsage, 'mapId' | 'placementId' | 'owner'>
type Found = (via: SoundUsageVia, soundId: unknown, where: Where) => void

type Project = Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'gameSystems'>
type MapLike = Pick<MapData, 'id' | 'objectPlacements' | 'music' | 'zones'>

function walkActions(actions: unknown, found: Found, where: Where): void {
  if (!Array.isArray(actions)) return
  for (const action of actions as (ActionData | null)[]) {
    if (action == null || typeof action !== 'object') continue
    if (action.type === 'play-sfx') found('play-sfx', action.sound, where)
    if (action.type === 'change-music' && action.to === 'sound') found('change-music', action.soundId, where)
    for (const body of rawBlockBodies(action)) walkActions(body, found, where)
  }
}

function walkComponents(components: readonly ComponentData[] | undefined, found: Found, where: Where): void {
  for (const component of components ?? []) {
    if (component == null || typeof component !== 'object') continue
    if (component.type === 'item') found('pickup', component.pickupSound, where)
    else if (component.type === 'weapon') found('swing', component.sound, where)
    else if (component.type === 'actions') walkActions(component.actions, found, where)
  }
}

function walkDefinition(def: EntityDefinition | undefined, found: Found, where: Where): void {
  walkComponents(def?.components, found, where)
  for (const state of def?.states ?? []) walkComponents(state.components, found, where)
}

/**
 * Every place in a game that names a sound, by the id of the sound: the library
 * first, then items and routines, the maps, the grounds and the game itself. The
 * one answer to "where is it used" and to "may it be deleted".
 */
export function findSoundUsages(
  project: Project,
  maps: readonly MapLike[],
  spriteSets: Iterable<Pick<SpriteSetData, 'id' | 'sprites'>> = [],
): Map<string, SoundUsage[]> {
  const usages = new Map<string, SoundUsage[]>()
  const found: Found = (via, soundId, where) => {
    if (typeof soundId !== 'string' || soundId === '') return
    const list = usages.get(soundId) ?? []
    list.push({ soundId, via, ...where })
    usages.set(soundId, list)
  }
  const inLibrary = (kind: UsageOwner['kind'], id: string): Where => ({
    mapId: null,
    placementId: null,
    owner: { kind, id },
  })
  for (const def of project.entityLibrary ?? []) walkDefinition(def, found, inLibrary('thing', def.id))
  for (const item of project.items ?? []) walkActions(item?.use?.actions, found, inLibrary('item', item.id))
  for (const routine of project.routines ?? []) walkActions(routine?.actions, found, inLibrary('routine', routine.id))
  for (const map of maps) walkMap(map, found)
  for (const { id, sprites } of spriteSets) {
    const steps = new Set((sprites ?? []).map((sprite) => sprite.tileProperties?.footstepSound))
    for (const step of steps) found('ground', step, inLibrary('game', id))
  }
  for (const role of SOUND_ROLES) found(role, projectRoleSound(project, role), inLibrary('game', ''))
  return usages
}

function walkMap(map: MapLike, found: Found): void {
  const onMap = (kind: UsageOwner['kind'], id: string): Where => ({
    mapId: map.id,
    placementId: null,
    owner: { kind, id },
  })
  found('music', map.music?.soundId, onMap('map', map.id))
  for (const zone of map.zones ?? []) found('music', zone.music?.soundId, onMap('area', zone.id))
  for (const placement of map.objectPlacements ?? []) {
    const where = { mapId: map.id, placementId: placement.id, owner: placementOwner(placement) }
    walkDefinition(placement.inline, found, where)
    walkComponents(placement.overrides?.components, found, where)
  }
}
