import { describe, expect, it } from '@gjsify/unit'

import { HandOnMap, type HandOnMapHost } from './hand-on-map.ts'

/** A game with these maps, none of them open; taking a thing goes through the hand as in the window. */
function setUp({ maps = ['village'], terrains = [] as string[] } = {}) {
  const log: string[] = []
  const say = (words: string) => void log.push(words)
  const scenes = {
    currentSceneId: null as string | null,
    scenes: maps.map((id) => ({ id, name: id })),
    getScene: (id: string) => ({ id, name: id }),
    open: (id: string, ready?: () => void) => {
      scenes.currentSceneId = id
      log.push(`open ${id}`)
      ready?.()
    },
  }
  const hand: HandOnMap = new HandOnMap({
    window: null,
    store: { maps: { startMapId: () => maps[0] ?? null }, data: { entityLibrary: [] }, resource: null },
    scenes,
    places: { ordered: (all: object[]) => all, remembered: () => null },
    toasts: {
      about: (_matter: unknown, show: () => unknown) => show(),
      askForMap: (show: () => unknown) => show(),
      offer: (words: string, button: string) => say(`${words} [${button}]`),
      settle: () => {},
      showNotice: () => say('tap the map'),
      showToast: say,
    },
    mapView: () => ({
      brushes: {
        adoptPiece: () => say('piece in the hand'),
        hand: {
          groundOf: ({ spriteSetId, terrainId }: { spriteSetId: string; terrainId: string }) =>
            spriteSetId === 'woods' && terrains.includes(terrainId) ? { id: terrainId } : undefined,
        },
        selectTileByGlobalId: (id: number) => say(`tile ${id}`),
      },
      popBrushBadge: () => {},
      selectTerrainBrush: (id: string) => {
        if (terrains.includes(id)) say(`brush ${id}`)
        return terrains.includes(id)
      },
      setArmedObjectBrush: (id: string | null) => {
        say(`hand: ${id}`)
        return id !== null
      },
    }),
    takeThing: (id: string) => hand.thingChanged(id),
    takePencil: () => say('pencil'),
  } as unknown as HandOnMapHost)
  return { hand, log, scenes }
}

export default async () => {
  await describe('what goes on a map next', async () => {
    await it('is put on the only map there is, and one is told no map before there is one', async () => {
      const { hand, log } = setUp({ maps: [] })
      hand.placeThing('chest')
      expect(log).toStrictEqual(['Make a map first'])
      const rig = setUp()
      rig.hand.paintWithSheet('grass', () => rig.log.push('tiles in the hand'))
      expect(rig.log).toStrictEqual(['open village', 'tiles in the hand'])
    })

    await it('asks for the tap when a thing is taken, but not when something else says so already', async () => {
      const { hand, log } = setUp()
      hand.takeInSilence('chest')
      expect(log.splice(0)).toStrictEqual(['hand: chest'])
      hand.thingChanged(null)
      expect(log).toStrictEqual(['hand: null'])
    })

    await it('is the brush that drew a tile, or the tile when that brush is not here', async () => {
      const { hand, log } = setUp({ terrains: ['path'] })
      hand.tilePicked({ globalTileId: 7, spriteSetId: 'woods', terrainId: 'path' })
      hand.tilePicked({ globalTileId: 7, spriteSetId: 'woods', terrainId: 'water' })
      // Another sheet calls one of its grounds the same.
      hand.tilePicked({ globalTileId: 9, spriteSetId: 'cave', terrainId: 'path' })
      hand.tilePicked({ globalTileId: 8, spriteSetId: 'woods' })
      expect(log).toStrictEqual(['brush path', 'pencil', 'tile 7', 'pencil', 'tile 9', 'pencil', 'tile 8', 'pencil'])
    })
  })

  await describe('a piece that was laid', async () => {
    type Laid = Parameters<HandOnMap['pieceLaid']>[0]
    const laid = (what: Partial<Laid>) => ({ mapId: 'village', closed: false, sheetGone: false, ...what }) as Laid

    await it('says once for each map that a part is missing, and each time that its tiles are gone', async () => {
      const { hand, log } = setUp()
      hand.pieceLaid(laid({ closed: true }))
      hand.pieceLaid(laid({ closed: true }))
      expect(log.length).toBe(1)
      hand.pieceLaid(laid({ closed: true, mapId: 'cave' }))
      expect(log.length).toBe(2)
      hand.pieceLaid(laid({ sheetGone: true }))
      hand.pieceLaid(laid({ sheetGone: true }))
      expect(log.length).toBe(4)
    })
  })
}
