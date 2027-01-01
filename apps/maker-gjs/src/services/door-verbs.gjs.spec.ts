import { describe, expect, it } from '@gjsify/unit'
import { type MapData, type ObjectPlacement, PlaceObjectCommand, RemoveObjectCommand } from '@pixelrpg/engine'

import { DoorVerbs, type DoorVerbsHost } from './door-verbs.ts'
import { MadeWithSteps } from './made-with-steps.ts'
import type { UndoOffer } from './undo-toasts.ts'

const WAY = { id: 'way', name: 'Way', components: [{ type: 'trigger', on: 'walk-onto' }, { type: 'teleport' }] }

const door = (id: string, tileX: number, targetMapId = '', targetTileX = 0) =>
  ({
    ...{ id, layerId: 'ground', tileX, tileY: 1, defId: 'way' },
    overrides: { components: [{ type: 'teleport', targetMapId, targetTileX, targetTileY: 1 }] },
  }) as unknown as ObjectPlacement

/** The village is open, with `things` on it, and the cave has `inCave`. `isStored`: a door takes its new target. */
function setUp({ things = [] as ObjectPlacement[], inCave = [] as ObjectPlacement[], isStored = true } = {}) {
  const log: string[] = []
  const say = (what: string) => void log.push(what)
  const size = { columns: 9, rows: 9, tileWidth: 16, tileHeight: 16 }
  const map = (id: string, name: string, objectPlacements: ObjectPlacement[]) =>
    ({ id, name, ...size, layers: [{ id: 'ground', name: 'Ground', sprites: [] }], objectPlacements }) as MapData
  const datas = [map('village', 'Village', things), map('cave', 'Cave', inCave)]
  const maps = new Map(datas.map((mapData) => [mapData.id, { mapData, tileMaps: () => [] }]))
  const data = { entityLibrary: [WAY] }
  const state = { newest: null as unknown, press: () => {}, undo: null as UndoOffer | null }
  const taken = { kind: 'taken' }
  const host = {
    window: null,
    store: {
      data,
      resource: { maps, data },
      mapDatas: () => datas,
      maps: {
        startMapId: () => 'village',
        mapsLeadingTo: () => [],
        addMap: () => {
          datas.push(map('room', 'Room', []))
          say('make a room')
          return 'room'
        },
        removeMap: (id: string) => void say(`remove ${id}`),
      },
      takeOffMap: ({ mapId, placement }: { mapId: string; placement: ObjectPlacement }) => {
        say(`take ${placement.id} off ${mapId}`)
        return taken
      },
    },
    scenes: {
      currentSceneId: 'village',
      getScene: (id: string) => datas.find((one) => one.id === id) ?? null,
      open: (id: string, ready?: () => void) => {
        say(`open ${id}`)
        ready?.()
      },
    },
    toasts: {
      showToast: say,
      offer: (words: string, button: string, press: () => void) => {
        say(`${words} [${button}]`)
        state.press = press
        return { dismiss: () => {} }
      },
      showUndoToast: (words: string, offer: UndoOffer) => {
        say(words)
        state.undo = offer
      },
    },
    mapVerbs: { presentNew: async () => {} },
    mapLists: { ready: Promise.resolve() },
    madeWithSteps: new MadeWithSteps(),
    engine: () => ({
      nextStep: () => state.newest,
      joinNewestStep: (id: string, command: unknown) => say(`join ${id} ${command === taken}`),
    }),
    mapView: () => ({
      roomFor: () => ({ room: { name: 'Room', about: 'A bed', arrival: { x: 2, y: 3 } }, belongs: true }),
    }),
    things: () => ({
      placement: (id: string) => things.find((thing) => thing.id === id) ?? null,
      door: (id: string) => {
        const thing = things.find((one) => one.id === id)
        const teleport = thing?.overrides?.components?.[0]
        return thing ? { tile: { x: thing.tileX, y: thing.tileY }, definition: WAY, teleport } : null
      },
      pointDoor: (id: string, mapId: string, { x, y }: { x: number; y: number }) => {
        say(`point ${id} at ${mapId} ${x},${y}`)
        return isStored
      },
    }),
    isFullView: () => false,
    refreshHistory: () => {},
    select: () => {},
    focusPlacement: () => {},
    collectPaintedTiles: (id: string) => say(`collect ${id}`),
    emptyTheHand: () => say('empty the hand'),
    offerStepBack: say,
  }
  return { doors: new DoorVerbs(host as unknown as DoorVerbsHost), log, state }
}

/** A copy of a house was put down: its door leads where the first one does. */
async function ownRoomFor(isStored: boolean) {
  const copy = door('copy', 5, 'cave', 2)
  const rig = setUp({ things: [door('first', 1, 'cave', 2), copy], isStored })
  rig.doors.newDoor.commandDone(new PlaceObjectCommand({ placement: copy }))
  rig.state.newest = { kind: 'object.place' }
  rig.log.length = 0
  rig.state.press()
  await Promise.resolve()
  return rig
}

export default async () => {
  await describe('what one can do with a door', async () => {
    await it('puts the door of one map on a tile of another, and says so', async () => {
      const { doors, log } = setUp()
      doors.retarget('village', 'a', 'cave', { x: 3, y: 4 })
      expect(log).toStrictEqual(['open village', 'point a at cave 3,4', 'This door now leads to “Cave”'])
    })

    await it('says when that did not work', async () => {
      const { doors, log } = setUp({ isStored: false })
      doors.retarget('village', 'a', 'cave', { x: 3, y: 4 })
      expect(log.at(-1)).toBe('Could not set where this door leads')
    })

    await it('asks about a new door that leads nowhere, and about nothing that is no door', async () => {
      const placement = door('new', 5)
      const { doors, log } = setUp({ things: [placement] })
      doors.newDoor.commandDone(new PlaceObjectCommand({ placement }))
      expect(log).toStrictEqual(['empty the hand', 'Where does this door lead? [Choose…]'])
      doors.ask('gone')
      expect(log.length).toBe(2)
    })

    await it('makes a copied house its own room, and offers to open it', async () => {
      const { log, state } = await ownRoomFor(true)
      expect(log).toStrictEqual([
        'collect village',
        'make a room',
        'point copy at room 2,3',
        'There is a room behind this door now. [Open the room]',
      ])
      state.press()
      expect(log.at(-1)).toBe('open room')
    })

    await it('leaves no room behind when the door could not be led there', async () => {
      const { log } = await ownRoomFor(false)
      expect(log.slice(-2)).toStrictEqual(['remove room', 'Could not set where this door leads'])
    })
  })

  await describe('the other door of one that was deleted', async () => {
    const gone = door('house', 3, 'cave', 4)

    await it('can go as well, as one step with the first', async () => {
      const { doors, log, state } = setUp({ inCave: [door('out', 5, 'village', 4)] })
      state.newest = new RemoveObjectCommand({ placement: gone })
      expect(doors.offerLeftBehind('Deleted “House”')).toBe(true)
      expect(log).toStrictEqual(['Deleted “House”. The way out of “Cave” still leads here.'])
      state.undo?.undo()
      expect(log.slice(1)).toStrictEqual(['take out off cave', 'join cave true', 'Deleted both doors'])
    })

    await it('is not spoken of when there is none, or when nothing was deleted', async () => {
      const { doors, log, state } = setUp({ things: [], inCave: [] })
      expect(doors.offerLeftBehind('Deleted “House”')).toBe(false)
      state.newest = new RemoveObjectCommand({ placement: gone })
      expect(doors.offerLeftBehind('Deleted “House”')).toBe(false)
      expect(log).toStrictEqual([])
    })
  })
}
