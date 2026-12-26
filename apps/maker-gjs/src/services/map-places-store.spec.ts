import { describe, expect, it } from '@gjsify/unit'

import {
  layerForThings,
  layerToLayOn,
  layerToOpen,
  type MapPlace,
  mapsByLastUse,
  parseMapPlaces,
  withMapPlace,
} from './map-places-store.ts'
import { PlaceTracker } from './place-tracker.ts'

const place = (mapId: string, x = 1): MapPlace => ({ mapId, x, y: 2, zoom: 2, layerId: 'ground' })
const layer = (id: string, more: object = {}) => ({ id, visible: true, locked: false, ...more })
const layers = [layer('ground'), layer('plants'), layer('decor'), layer('roof'), layer('hidden', { visible: false })]
const view = (x: number) => ({ x, y: 0, zoom: 1 })

export default async () => {
  await describe('map places', async () => {
    await it('reads a damaged file as never opened', async () => {
      expect(parseMapPlaces('{')).toStrictEqual({})
      expect(parseMapPlaces('[]')).toStrictEqual({})
      expect(parseMapPlaces('{"/a":{"mapId":"m"}}')).toStrictEqual({})
      expect(parseMapPlaces('{"/a":[{"mapId":"m","x":null,"y":0,"zoom":1,"layerId":null}]}')['/a']).toStrictEqual([])
    })

    await it('keeps the last used map first, per project path', async () => {
      let store = withMapPlace({}, '/a', place('town'))
      store = withMapPlace(store, '/a', place('cave'))
      store = withMapPlace(store, '/a', place('town', 9))
      expect(store['/a']).toStrictEqual([place('town', 9), place('cave')])
      expect(store['/a copy']).toBeUndefined()
      expect(parseMapPlaces(JSON.stringify(store))).toStrictEqual(store)
    })

    await it('lists maps by last use and drops a deleted one', async () => {
      const maps = [{ id: 'town' }, { id: 'new' }, { id: 'cave' }]
      const ids = mapsByLastUse(maps, [place('cave'), place('gone'), place('town')]).map((m) => m.id)
      expect(ids).toStrictEqual(['cave', 'town', 'new'])
    })

    await it('opens the remembered layer while the map still has it', async () => {
      expect(layerToOpen(layers, 'roof')).toBe('roof')
      expect(layerToOpen(layers, 'hidden')).toBe('hidden')
      expect(layerToOpen([], 'roof')).toBe(null)
    })

    await it('starts on the lowest layer, where the tiles are, and there too when the layer is gone', async () => {
      expect(layerToOpen(layers, null)).toBe('ground')
      expect(layerToOpen(layers, 'removed')).toBe('ground')
    })

    await it('starts on no hidden or locked layer unless there is no other', async () => {
      const [ground, , , roof, hidden] = layers
      expect(layerToOpen([hidden, ground, roof], null)).toBe('ground')
      expect(layerToOpen([{ ...ground, locked: true }, roof], null)).toBe('roof')
      expect(layerToOpen([hidden], null)).toBe('hidden')
    })

    await it('has things on the topmost layer at the height of the hero that one can use', async () => {
      const at = (id: string, plane: string, more: object = {}) => layer(id, { plane, ...more })
      const [ground, plants, people] = [at('ground', 'ground'), at('plants', 'hero'), at('people', 'hero')]
      const roof = at('roof', 'overlay')
      expect(layerForThings([ground, plants, people, roof])).toBe('people')
      expect(layerForThings([ground, plants, { ...people, locked: true }, roof])).toBe('plants')
      expect(layerForThings([ground, { ...plants, visible: false }, roof])).toBe(null)
    })

    await it('finds a layer for a door back when the active one is locked', async () => {
      const at = (id: string, plane: string, more: object = {}) => layer(id, { plane, ...more })
      const [ground, path, people] = [at('ground', 'ground'), at('path', 'ground'), at('people', 'hero')]
      const roof = at('roof', 'overlay')
      const shut = (one: ReturnType<typeof at>) => ({ ...one, locked: true })
      expect(layerToLayOn([ground, path, people, roof], 'ground')).toBe('ground')
      expect(layerToLayOn([shut(ground), path, people, roof], 'ground')).toBe('people')
      expect(layerToLayOn([shut(ground), path, { ...people, visible: false }, roof], 'ground')).toBe('path')
      expect(layerToLayOn([shut(ground), roof], 'ground')).toBe('roof')
      expect(layerToLayOn([shut(ground), shut(people)], 'ground')).toBe(null)
    })
  })

  await describe('PlaceTracker', async () => {
    await it('takes no camera before the map is restored', async () => {
      const tracker = new PlaceTracker()
      expect(tracker.sample('town', view(0), null, false)).toBe(null)
      tracker.arrive('town')
      expect(tracker.sample('town', view(3), 'roof', false)).toStrictEqual({
        mapId: 'town',
        ...view(3),
        layerId: 'roof',
      })
    })

    await it('does not count a run that ends on another map', async () => {
      const tracker = new PlaceTracker()
      tracker.arrive('town')
      expect(tracker.sample('town', view(1), null, true)).toBe(null)
      tracker.arrive('cave')
      expect(tracker.sample('cave', view(5), null, true)).toBe(null)
      expect(tracker.sample('cave', view(5), null, false)).toBe(null)
      expect(tracker.sample('cave', view(5), null, false)).toBe(null)
      expect(tracker.sample('cave', view(6), null, false)?.x).toBe(6)
    })

    await it('takes the camera a run left once the person touches the map', async () => {
      const tracker = new PlaceTracker()
      tracker.arrive('town')
      tracker.sample('town', view(1), null, true)
      tracker.sample('town', view(5), null, false)
      tracker.touch()
      expect(tracker.sample('town', view(5), null, false)?.x).toBe(5)
    })
  })
}
