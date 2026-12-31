import { describe, expect, it } from '@gjsify/unit'
import type { AwarenessPlace } from '@pixelrpg/engine'

import { markersAt, type PlaceMarkers } from './peer-places.ts'
import { type Here, PlacesOfPeople, type PlacesOfPeopleHost } from './places-of-people.ts'

const NOWHERE: Here = { view: null, mapId: null, isPlaying: false, itemId: null }

function setUp(others: Record<string, AwarenessPlace | undefined> = {}) {
  const state = { here: NOWHERE, told: [] as (AwarenessPlace | null)[], shown: [] as PlaceMarkers[] }
  const awareness = {
    getPeers: () => Object.entries(others).map(([peerId, place]) => ({ peerId, info: { place } })),
    setLocalPlace: (place: AwarenessPlace | null) => void state.told.push(place),
  }
  const names = ['me', ...Object.keys(others)]
  const places = new PlacesOfPeople({
    here: () => state.here,
    participants: () => names.map((peerId) => ({ peerId, name: `${peerId}!`, color: '#1c71d8', isAI: false })),
    collab: () => ({ awareness }) as unknown as ReturnType<PlacesOfPeopleHost['collab']>,
    selfId: () => 'me',
    mapName: (mapId) => (mapId === 'forest' ? 'Forest' : null),
    views: () => [{ setPeerMarkers: (markers) => void state.shown.push(markers) }],
  })
  return { state, places }
}

export default async () => {
  await describe('PlacesOfPeople', async () => {
    await it('tells the thing that is open only where it belongs to the page', async () => {
      const { state, places } = setUp()
      expect(places.own()).toBe(null)
      const open = { mapId: 'forest', itemId: 'hero', isPlaying: true }
      const at = (view: string) => {
        state.here = { ...open, view }
        return places.own()
      }
      expect(at('map')).toStrictEqual({ view: 'map', id: 'forest', playing: true })
      expect(at('library')).toStrictEqual({ view: 'library', id: 'hero' })
      expect(at('game')).toStrictEqual({ view: 'game' })
    })

    await it('announces our place and gives a dot to the others alone', async () => {
      const { state, places } = setUp({ mia: { view: 'map', id: 'forest' } })
      state.here = { ...NOWHERE, view: 'map', mapId: 'forest' }
      places.announce()
      expect(state.told).toStrictEqual([{ view: 'map', id: 'forest' }])
      expect(markersAt(state.shown[0], 'map', 'forest').map(({ peerId }) => peerId)).toStrictEqual(['mia'])
      expect(places.namesOnMap('forest')).toStrictEqual(['mia!'])
    })

    await it('says where everybody is, us too, and nothing of who has not told', async () => {
      const { state, places } = setUp({ mia: { view: 'map', id: 'forest', playing: true }, ben: undefined })
      state.here = { ...NOWHERE, view: 'library' }
      expect([...places.inWords()]).toStrictEqual([
        ['mia', 'Forest · playing'],
        ['me', 'Library'],
      ])
    })

    await it('knows when the camera cannot follow a friend', async () => {
      const { places } = setUp({
        mia: { view: 'map', id: 'forest' },
        ben: { view: 'map', id: 'forest', playing: true },
        ida: { view: 'game' },
      })
      expect(places.followedAway('mia')).toBe(null)
      expect(places.followedAway('ben')).toBe('playing')
      expect(places.followedAway('ida')).toStrictEqual({ page: 'Game' })
      expect(places.followedAway(null)).toBe(null)
    })
  })
}
