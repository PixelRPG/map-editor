import type { AwarenessPlace } from '@pixelrpg/engine'
import type { CollaboratorEntry, FollowedAway } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { CollabSession } from './collab-session.ts'
import { buildPlaceMarkers, describePlace, markersAt, type PlaceMarkers } from './peer-places.ts'

/** What this window shows. */
export interface Here {
  /** The router's destination; `null` before the first one. */
  readonly view: string | null
  readonly mapId: string | null
  readonly isPlaying: boolean
  /** What is open in the Library. */
  readonly itemId: string | null
}

export interface PlacesOfPeopleHost {
  here(): Here
  participants(): readonly CollaboratorEntry[]
  collab(): Pick<CollabSession, 'awareness'> | null
  selfId(): string
  mapName(mapId: string): string | null
  /** The pages that put a dot on the things somebody is at. */
  views(): readonly { setPeerMarkers(markers: PlaceMarkers): void }[]
}

/** Where everybody in a shared game is: told to the others, and shown here. */
export class PlacesOfPeople {
  constructor(private readonly _host: PlacesOfPeopleHost) {}

  /** Where we are. The World and the Game are a place without an id: “Mia is in Game” is all there is to say. */
  own(): AwarenessPlace | null {
    const { view, mapId, isPlaying, itemId } = this._host.here()
    if (!view) return null
    const id = view === 'map' ? mapId : view === 'library' ? itemId : null
    return { view, ...(id ? { id } : {}), ...(view === 'map' && isPlaying ? { playing: true as const } : {}) }
  }

  /** Tell the others where we are, and show where they are. */
  announce(): void {
    this._host.collab()?.awareness.setLocalPlace(this.own())
    this.showMarkers()
  }

  /**
   * Only the others get a dot: one on the card you are looking at tells you
   * nothing, and the assistant has no place of its own, it works on the map
   * that is open.
   */
  showMarkers(): void {
    const markers = this._markers()
    for (const view of this._host.views()) view.setPeerMarkers(markers)
  }

  /** The names of who has this map open. */
  namesOnMap(mapId: string): string[] {
    return markersAt(this._markers(), 'map', mapId).map(({ name }) => name)
  }

  /** Where the followed friend is when the camera cannot go along, for the banner on the map. */
  followedAway(peerId: string | null): FollowedAway | null {
    const place = peerId === null ? undefined : this._ofOthers().get(peerId)
    if (!place) return null
    if (place.view === 'map') return place.playing ? 'playing' : null
    const page = placeLabels()[place.view]
    return page ? { page } : null
  }

  /**
   * Where everybody is, in words. Who has not said it is left out rather than
   * guessed at. We are in it too, though nobody sends us our own place.
   */
  inWords(): ReadonlyMap<string, string> {
    const labels = placeLabels()
    const words = new Map<string, string>()
    const places = this._ofOthers()
    const own = this.own()
    if (own) places.set(this._host.selfId(), own)
    for (const [peerId, place] of places) {
      const sentence = describePlace(place, (mapId) => this._host.mapName(mapId), labels)
      if (sentence) words.set(peerId, sentence)
    }
    return words
  }

  private _markers(): PlaceMarkers {
    return buildPlaceMarkers(this._host.participants(), this._ofOthers())
  }

  private _ofOthers(): Map<string, AwarenessPlace> {
    const places = new Map<string, AwarenessPlace>()
    for (const { peerId, info } of this._host.collab()?.awareness.getPeers() ?? []) {
      if (info.place) places.set(peerId, info.place)
    }
    return places
  }
}

function placeLabels(): Record<string, string> {
  return {
    welcome: _('Projects'),
    world: _('World'),
    library: _('Library'),
    game: _('Game'),
    playing: _('%s · playing'),
    map: _('A map'),
  }
}
