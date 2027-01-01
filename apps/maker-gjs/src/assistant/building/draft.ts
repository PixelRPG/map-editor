import {
  type GameProjectData,
  isLocalizedText,
  listedLocales,
  type LocalizedText,
  type MapBounds,
  type MapData,
  newText,
  type TextLanguages,
  textLanguages,
  withNameText,
} from '@pixelrpg/engine'

import { mapReferenceFor, uniqueMapId } from '../../services/project-store-maps.ts'
import type { GameFacts } from '../game-facts.ts'
import type { Steps } from '../movement-words.ts'
import type { BridgeChange } from './bridges.ts'
import type { Built } from './buildings.ts'
import { refuse, shown } from './faults.ts'
import type { HouseMoved } from './move-house.ts'
import type { MoveChange } from './picture-moves.ts'
import { newPlacementId, placementIdsOn } from './placement-ids.ts'
import type { RoundAsked } from './rounds.ts'

/** A map that goes, or with `to` the part of it that lies outside of that. */
export interface GoingLast {
  readonly mapId: string
  readonly to?: MapBounds
  /** Whoever asked knows that what is on it goes along. */
  readonly withAll: boolean
  /** Where in the call it was asked for. */
  readonly at: string
}

/** A copy of the game that one call is worked out on. The game itself is not touched before all of it fits. */
export class Draft implements GameFacts {
  readonly data: GameProjectData
  readonly maps: MapData[]
  readonly languages: TextLanguages
  /** What whoever called should hear, though nothing is wrong. */
  readonly notes: string[] = []
  /** Who got what only a player can use, and where in the call: one may become a player further down in it. */
  readonly meantForPlayers: { readonly entityId: string; readonly at: string }[] = []
  /** Somebody was asked to help in fights. */
  hasNewHelper = false
  /** Who got a round to walk, laid once all else in the call is where it will be, see `rounds.ts`. */
  readonly rounds: RoundAsked[] = []
  /** The ids of the maps this call makes. */
  readonly newMaps = new Set<string>()
  /** What goes at the end of the call, once all else in it is done, see `maps-that-go.ts`. */
  readonly goingLast: GoingLast[] = []

  /** Grounds one walks on over water from now on, or no more. */
  readonly bridges: BridgeChange[] = []

  /** Pictures that move in another way from now on. */
  readonly moves: MoveChange[] = []

  /** The steps of each of them, for whoever asked. */
  readonly moving: Steps[] = []

  /** The houses this call built, told as what they are and not tile by tile. */
  readonly built: Built[] = []

  /** Those it moved. */
  readonly movedHouses: HouseMoved[] = []

  /** The ids of whoever stood where a house stands now, told with it. */
  readonly steppedAside: string[] = []

  /** The ids of what went with a house that is gone, told with it. */
  readonly wentAlong: string[] = []

  constructor(
    { data, maps }: GameFacts,
    /** What a new id gets behind its name in a shared game, see `newIdMark`. */
    readonly mark?: string,
    /** The ids no new map may get. */
    private readonly takenMapIds: ReadonlySet<string> = new Set(),
    /** Maps that are deleted and can come back, with whoever is on them. */
    private readonly deletedMaps: readonly MapData[] = [],
  ) {
    this.data = structuredClone(data)
    this.maps = [...structuredClone(maps)]
    this.languages = textLanguages(this.data)
  }

  /** Takes in a new map called `text`; `make` gets the id and the name for its data. */
  newMap(text: LocalizedText, make: (id: string, name: string) => MapData): MapData {
    const { name } = withNameText({ name: '' }, text, this.languages)
    const taken = new Set([...this.takenMapIds, ...this.data.maps.map(({ id }) => id)])
    const id = uniqueMapId(name, taken, this.mark)
    const map = make(id, name)
    const reference = mapReferenceFor(id, name, `./maps/${id}.json`)
    this.data.maps = [...this.data.maps, withNameText(reference, text, this.languages)]
    this.maps.push(map)
    this.newMaps.add(id)
    return map
  }

  /** The id for something new on a map that is `called` so. */
  newPlacementId(called: string): string {
    return newPlacementId(called, placementIdsOn([...this.maps, ...this.deletedMaps]), this.mark)
  }

  /** What somebody reads in the game: plain words are in its first language. */
  words(value: unknown, at: string): LocalizedText {
    if (typeof value === 'string' && value.trim() !== '') return newText(value, this.languages)
    if (typeof value !== 'object' || value === null || !isLocalizedText(value) || Object.keys(value).length === 0) {
      const boxes = boxesOf(value)
      return refuse(
        at,
        boxes
          ? `is a list for each language. Write one list, each box in all languages: ${boxes}`
          : `expected words, or {"${this.languages.default}": "…"}, not ${shown(value)}`,
      )
    }
    const known = listedLocales(this.languages)
    const other = Object.keys(value).find((code) => !known.includes(code))
    return other === undefined ? value : refuse(at, `the game is not in "${other}". Its languages: ${known.join(', ')}`)
  }
}

/** `{"en": ["A", "B"], "de": ["C", "D"]}` as it is to be written, to be copied; `null` for anything else. */
function boxesOf(value: unknown): string | null {
  const lists = Object.entries(typeof value === 'object' && value !== null ? value : {})
  const isEach = lists.length > 0 && lists.every(([, list]) => Array.isArray(list) && list.length > 0)
  if (!isEach || Array.isArray(value)) return null
  const longest = Math.max(...lists.map(([, list]) => list.length))
  const boxes = Array.from({ length: longest }, (_, i) =>
    Object.fromEntries(lists.flatMap(([code, list]) => (i < list.length ? [[code, list[i]]] : []))),
  )
  return JSON.stringify(boxes)
}
