import { findFlagUsages, taskFlagId } from '@pixelrpg/engine'

import type { Asked } from '../asked.ts'
import { noteLeftBehind } from './doors.ts'
import type { Draft } from './draft.ts'
import { refuse } from './faults.ts'
import { leaveRoundBehind } from './rounds.ts'
import { isHouseMeant, moveHouse } from './move-house.ts'
import { layerFor, placeAsked, putThere, roomFor } from './places.ts'
import { kindMeant, type Meanable } from './which.ts'
import { type Meant, placeToSend, standingOf, whoIsMeant } from './whom.ts'
import type { ChangeKind, Work } from './work.ts'

/** Somebody or something there is, on another tile or another map. */
export const move: ChangeKind = {
  itself:
    'a name, or the place of a house or a tree, ["map", column, row]: any tile of it, and that tile comes to "to"',
  fields: {
    to: 'where it stands from now on, ["map", column, row]',
    at: 'which one, by where it stands now; needed when it stands in several places',
  },
  about: [
    'What is in a house or on it goes along: its door, signs, furniture, people. The ways into it lead to where it stands then. Houses are moved in turn with what is painted.',
  ],
  example: { move: 'Baker', to: ['village', 14, 17] },
  begin(asked, work) {
    if (isHouseMeant(asked.value('move'))) return moveHouse(asked, work)
    const { names } = work
    const name = asked.neededText('move')
    if (!asked.has('to')) asked.refuse('to', 'is missing')
    return () => {
      const to = placeAsked(asked.value('to'), asked.nameOf('to'), names)
      const meant = meantBy(asked, 'move', work)
      const [from, ...others] = meant.there ? [meant.there] : standingOf(meant.entity.id, names.draft.maps)
      if (!from) return putThere(meant.entity.id, to, asked.nameOf('to'), work)
      if (others.length > 0) {
        const places = [from, ...others].map(placeToSend).join(' · ')
        return refuse(asked.nameOf('move'), `"${name}" is in several places. Say which with "at": ${places}`)
      }
      // What it says is known by its id, so the id goes along.
      take(from)
      const isOtherMap = from.map !== to.map
      roomFor(meant.entity, to, asked.nameOf('to'), work)
      const layerId = isOtherMap ? layerFor(to.map) : from.placement.layerId
      const moved = { ...from.placement, layerId, tileX: to.x, tileY: to.y }
      to.map.objectPlacements = [...(to.map.objectPlacements ?? []), moved]
      if (isOtherMap) leaveRoundBehind({ map: to.map, placement: moved }, from.map.id, work)
      noteLeftBehind({ mapId: from.map.id, placement: from.placement }, names.draft)
    }
  },
}

const REMOVABLE: readonly Meanable[] = ['somebody', 'item', 'task', 'memory', 'scene', 'map']
const LISTS = { item: 'items', task: 'tasks', memory: 'flags', scene: 'routines' } as const

/** Somebody or something there is, gone. What still needs it is told, and then nothing goes. */
export const remove: ChangeKind = {
  fields: {
    at: 'only the one that stands there, ["map", column, row]; without it everywhere, and from the library',
    with_all: 'of a map: true where all that is on it, and the doors to it, may go along',
    kind: 'person, thing, item, task, memory, scene or map, where two share the name',
  },
  about: ['Without "with_all" you hear what is on a map and how one gets there, and nothing goes.'],
  example: { remove: 'Boy with a flute', at: ['village', 14, 12] },
  begin(asked, work) {
    const { names } = work
    const { draft } = names
    const name = asked.neededText('remove')
    return () => {
      const kind = kindMeant(asked, 'remove', names, { kinds: REMOVABLE })
      if (asked.has('with_all') && kind !== 'map') asked.refuse('with_all', 'is for a map')
      if (kind === 'map') {
        const mapId = names.get('map', name, asked.nameOf('remove'))
        draft.goingLast.push({ mapId, withAll: asked.flag('with_all'), at: asked.nameOf('remove') })
        return
      }
      if (kind !== 'somebody' && kind in LISTS) {
        return removeEntry(kind as keyof typeof LISTS, names.get(kind, name, asked.nameOf('remove')), draft)
      }
      const { entity, there } = meantBy(asked, 'remove', work)
      if (!there) {
        for (const one of standingOf(entity.id, draft.maps)) take(one)
        draft.data.entityLibrary = draft.data.entityLibrary?.filter(({ id }) => id !== entity.id)
        return
      }
      take(there)
      noteLeftBehind({ mapId: there.map.id, placement: there.placement }, draft)
      if (there.placement.defId && standingOf(entity.id, draft.maps).length === 0) {
        draft.notes.push(`${name} is on no map now, and still in the library.`)
      }
    }
  },
}

function meantBy(asked: Asked, key: string, { names }: Work): Meant {
  const place = asked.has('at') ? placeAsked(asked.value('at'), asked.nameOf('at'), names) : null
  return whoIsMeant(asked.neededText(key), place, asked.nameOf(place ? 'at' : key), names)
}

function take({ map, placement }: Required<Meant>['there']): void {
  map.objectPlacements = map.objectPlacements?.filter(({ id }) => id !== placement.id)
}

function removeEntry(kind: keyof typeof LISTS, id: string, { data, maps }: Draft): void {
  const without = <T extends { id: string }>(list?: T[]) => list?.filter((one) => one.id !== id)
  Object.assign(data, { [LISTS[kind]]: without(data[LISTS[kind]] as { id: string }[] | undefined) })
  // A task made on the page of the maker has a memory of its own, which is of no use to anybody else.
  const own = taskFlagId(id)
  if (kind === 'task' && !findFlagUsages(data, maps).get(own)?.length) {
    data.flags = data.flags?.filter((flag) => flag.id !== own)
  }
}
