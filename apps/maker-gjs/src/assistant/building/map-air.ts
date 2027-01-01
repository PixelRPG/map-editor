import {
  applyMapMoodSet,
  applyMapMusicSet,
  MAP_MOODS,
  type MapData,
  type MapMood,
  type MapMusic,
  resolveText,
  sameJsonValue,
  textLanguages,
} from '@pixelrpg/engine'

import type { ProjectStore } from '../../services/project-store.ts'
import type { Asked } from '../asked.ts'
import type { GameFacts } from '../game-facts.ts'
import { Faults, isRecord, refuse, shown } from './faults.ts'
import type { Names } from './names.ts'

/** The word for the light of a map that has no mood of its own. */
const FULL_LIGHT: MapMood = 'clear'

/** What one hears on a map and how light it is there. */
export const AIR_FIELDS = {
  music: 'of a map: what one hears there, a sound by its name, or with how loud, {"Forest": 0.3}; false for nothing',
  mood: `of a map: its light, one of ${MAP_MOODS.join(', ')}; ${FULL_LIGHT} is full light`,
}

interface Air {
  readonly music: MapMusic | null
  readonly mood: MapMood | null
}

/** Another music or another light for a map; `null` for none. */
export type AirChange = {
  [K in keyof Air]: { readonly mapId: string; readonly part: K; readonly before: Air[K]; readonly after: Air[K] }
}[keyof Air]

/** Gives a map of the copy what was asked for of both. */
export function giveAir(map: MapData, asked: Asked, names: Names): void {
  const faults = new Faults()
  if (asked.has('music'))
    faults.try(() => putAir([map], { mapId: map.id, part: 'music', after: musicAsked(asked, names) }))
  if (asked.has('mood')) {
    faults.try(() => {
      const mood = asked.oneOf('mood', MAP_MOODS) ?? FULL_LIGHT
      putAir([map], { mapId: map.id, part: 'mood', after: mood === FULL_LIGHT ? null : mood })
    })
  }
  faults.end()
}

function musicAsked(asked: Asked, names: Names): MapMusic | null {
  const [value, at] = [asked.value('music'), asked.nameOf('music')]
  if (value === false) return null
  if (!isRecord(value)) return { soundId: names.get('music', value, at) }
  const [[name, volume] = [], ...more] = Object.entries(value)
  if (more.length > 0 || typeof volume !== 'number' || volume < 0 || volume > 1) {
    return refuse(at, `expected one sound with a number from 0 to 1, {"Forest": 0.3}, not ${shown(value)}`)
  }
  return { soundId: names.get('music', name, at), volume }
}

/** Puts `after` on the map of a copy. */
export function putAir(maps: readonly MapData[], change: Pick<AirChange, 'mapId' | 'part' | 'after'>): void {
  const { mapId } = change
  if (change.part === 'music') applyMapMusicSet(maps, { mapId, music: change.after as MapMusic | null })
  else applyMapMoodSet(maps, { mapId, mood: change.after as MapMood | null })
}

/** The same in the game, for friends as well. */
export function changeAir(store: ProjectStore, { mapId, ...change }: AirChange): void {
  if (change.part === 'music') store.maps.setMapMusic(mapId, change.after)
  else store.maps.setMapMood(mapId, change.after)
}

const airOf = ({ music = null, mood = null }: MapData): Air => ({ music, mood })

export function airBetween(before: MapData, after: MapData): AirChange[] {
  const [was, is] = [before, after].map(airOf)
  return (['music', 'mood'] as const).flatMap((part) =>
    sameJsonValue(was[part], is[part])
      ? []
      : [{ mapId: after.id, part, before: was[part], after: is[part] } as AirChange],
  )
}

/** Gives a map of the copy back what it had before `change`. `false`: it was changed again since. */
export function airTakenBack(maps: readonly MapData[], { mapId, part, before, after }: AirChange): boolean {
  const map = maps.find(({ id }) => id === mapId)
  const now = map && airOf(map)[part]
  if (now === undefined || sameJsonValue(now, before)) return true
  if (!sameJsonValue(now, after)) return false
  putAir(maps, { mapId, part, after: before })
  return true
}

/** What a map has of both: `music "Forest" at 0.3` and `mood cave`. */
export function airWords(map: MapData, facts: Pick<GameFacts, 'data'>): string[] {
  const { music, mood } = airOf(map)
  return [...(music ? [musicTold(music, facts)] : []), ...(mood ? [`mood ${mood}`] : [])]
}

/** One change of it, for the answer. */
export const airTold = ({ part, after }: AirChange, facts: Pick<GameFacts, 'data'>): string =>
  part === 'music' ? musicTold(after, facts) : `mood ${after ?? FULL_LIGHT}`

function musicTold(music: MapMusic | null, { data }: Pick<GameFacts, 'data'>): string {
  if (!music) return 'no music'
  const { default: first } = textLanguages(data)
  const name = data.sounds?.find(({ id }) => id === music.soundId)?.name
  const loud = music.volume === undefined ? '' : ` at ${music.volume}`
  return `music "${name ? resolveText(name, first, first) : music.soundId}"${loud}`
}
