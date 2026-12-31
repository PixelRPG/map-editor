import {
  applyMapRename,
  type GameProjectData,
  gameNamed,
  type LocalizedText,
  type Named,
  nameText,
  sameJsonValue,
  type TextLanguages,
  textLanguages,
  withGameNames,
  withNameText,
} from '@pixelrpg/engine'

import type { ProjectStore } from '../../services/project-store.ts'
import type { GameFacts } from '../game-facts.ts'
import type { Draft } from './draft.ts'

/** Another name for a map, or for the game where `mapId` is `null`. In all its languages. */
export interface NameChange {
  readonly mapId: string | null
  readonly before: LocalizedText
  readonly after: LocalizedText
}

/** What a map, or the game, is called; `null` for a map there is not. */
export function calledNow(data: GameProjectData, mapId: string | null, languages: TextLanguages): LocalizedText | null {
  const named = mapId === null ? gameNamed(data) : data.maps.find(({ id }) => id === mapId)
  return named ? nameText(named, languages) : null
}

export function namesBetween(before: GameFacts, after: GameFacts): NameChange[] {
  const languages = textLanguages(after.data)
  return [null, ...after.data.maps.map(({ id }) => id)].flatMap((mapId): NameChange[] => {
    const [was, is] = [before, after].map(({ data }) => calledNow(data, mapId, languages))
    return was === null || is === null || sameJsonValue(was, is) ? [] : [{ mapId, before: was, after: is }]
  })
}

export function rename(store: ProjectStore, { mapId, after }: NameChange): void {
  if (mapId === null) store.setGameName(after)
  else store.setMapName(mapId, after)
}

/** The same on the copy of the game. */
export function renameIn({ data, maps, languages }: Draft, mapId: string | null, text: LocalizedText): void {
  if (mapId !== null) {
    const old: Named = data.maps.find(({ id }) => id === mapId) ?? {}
    const { name = '', names } = withNameText(old, text, languages)
    applyMapRename(data, maps, { mapId, name, names })
    return
  }
  const named = withNameText(gameNamed(data), text, languages)
  data.name = named.name ?? data.name
  data.properties = withGameNames(data.properties ?? {}, named)
}
