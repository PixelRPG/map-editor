import { describe, expect, it } from '@gjsify/unit'

import { mapToPlaceOn, placeOnMap, type PlaceOnMapContext } from './place-on-map.ts'

const map = (id: string, wasOpened = false) => ({ id, wasOpened })

/** A window whose maps load only when `load` is called, and what it did. */
function editor(maps: ReturnType<PlaceOnMapContext['maps']>, current: string | null = null) {
  const did: string[] = []
  let ready: (() => void) | undefined
  const ctx: PlaceOnMapContext = {
    currentMapId: () => current,
    maps: () => maps,
    startMapId: () => 'town',
    openMap: (id, then) => {
      current = id
      ready = then
      did.push(`open ${id}`)
    },
    arm: (id) => did.push(`arm ${id}`),
    armOnOpened: (id, mapId) => did.push(`arm ${id} on ${mapId}`),
    reportNoMap: () => did.push('no map'),
  }
  return { ctx, did, load: () => ready?.(), leaveFor: (id: string) => (current = id) }
}

export default async () => {
  await describe('"Place on map"', async () => {
    await it('stays on the open map', async () => {
      const { ctx, did } = editor([map('town', true), map('cave')], 'cave')
      placeOnMap(ctx, 'sign')
      expect(did).toStrictEqual(['open cave', 'arm sign'])
    })

    await it('opens the only map, and takes the thing in hand once it is there', async () => {
      const { ctx, did, load } = editor([map('cave')])
      placeOnMap(ctx, 'sign')
      expect(did).toStrictEqual(['open cave'])
      load()
      expect(did).toStrictEqual(['open cave', 'arm sign on cave'])
    })

    await it('does not look for the map of the game that was open before', async () => {
      const { ctx, did, load } = editor([map('town')], 'old-game-map')
      placeOnMap(ctx, 'sign')
      load()
      expect(did).toStrictEqual(['open town', 'arm sign on town'])
    })

    await it('takes the last used map, then the start map, then the first', async () => {
      expect(mapToPlaceOn([map('cave', true), map('town', true)], 'town')).toBe('cave')
      expect(mapToPlaceOn([map('cave'), map('town')], 'town')).toBe('town')
      expect(mapToPlaceOn([map('cave'), map('lake')], 'gone')).toBe('cave')
    })

    await it('leaves whoever went to another map meanwhile alone', async () => {
      const { ctx, did, load, leaveFor } = editor([map('town')])
      placeOnMap(ctx, 'sign')
      leaveFor('cave')
      load()
      expect(did).toStrictEqual(['open town'])
    })

    await it('asks which of several maps is meant, the last used first', async () => {
      const { ctx, did, load } = editor([map('town'), map('cave', true), map('lake')])
      let pick: (mapId: string) => void = () => {}
      ctx.chooseMap = (ids, onChosen) => {
        did.push(`ask ${ids}`)
        pick = onChosen
      }
      placeOnMap(ctx, 'sign')
      expect(did).toStrictEqual(['ask cave,town,lake'])
      pick('lake')
      load()
      // Whoever chose the map need not be told which one it is.
      expect(did.slice(1)).toStrictEqual(['open lake', 'arm sign'])
      placeOnMap(ctx, 'sign')
      expect(did.at(-1)).toBe('ask lake,town,cave')
      pick('lake')
      expect(did.slice(-2)).toStrictEqual(['open lake', 'arm sign'])
    })

    await it('does not ask where there is one map', async () => {
      const { ctx, did, load } = editor([map('cave')])
      ctx.chooseMap = () => did.push('ask')
      placeOnMap(ctx, 'sign')
      load()
      expect(did).toStrictEqual(['open cave', 'arm sign on cave'])
    })

    await it('says so in a game without a map', async () => {
      const { ctx, did } = editor([])
      placeOnMap(ctx, 'sign')
      expect(did).toStrictEqual(['no map'])
    })
  })
}
