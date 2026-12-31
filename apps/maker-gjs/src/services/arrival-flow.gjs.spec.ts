/** The "Goes to" flow over two maps: what it writes where, what one undo takes back, and who is shown after it. */

import { describe, expect, it } from '@gjsify/unit'
import type { Command, EntityDefinition, MoveStep, PlaceObjectCommand } from '@pixelrpg/engine'
import { type ArrivalAsker, ArrivalFlow, type DoorMaps, type WayBack } from './arrival-flow.ts'
import type { PlacedThing } from './placed-things.ts'

const definition = {
  id: 'door-def',
  name: 'Door',
  components: [{ type: 'trigger', on: 'walk-onto' }, { type: 'teleport' }],
} as EntityDefinition
const ARRIVAL = { x: 3, y: 3 }
const BOUNDS = { columns: 20, rows: 14 }

/** A flow asked by somebody on "village"; `log` says what it asked for, in order and with the map that was open. */
function rig({
  target = 'cave',
  addDoorBack = true,
  room = true,
  mapId = 'village' as string | null,
  isDoor = true,
  shut = '',
  free = ARRIVAL,
  old = null as string | null,
  isStored = true,
  there = null as string | null,
  made = undefined as { x: number; y: number } | undefined,
} = {}) {
  const log: string[] = []
  let open = 'village'
  let armed = ''
  let placed: EntityDefinition | null = null
  let leadsBack: WayBack | null = null
  const command = { kind: 'object.place', payload: { placement: { id: 'new' } } } as PlaceObjectCommand
  const removed = { kind: 'object.remove' } as Command
  const say = (what: string) => void log.push(`${open}: ${what}`)
  const maps: DoorMaps = {
    standingRoom: (id, tile) => ({ tile, bounds: BOUNDS, fits: () => id !== shut }),
    doorRoom: (id, tile) => ({ tile, bounds: BOUNDS, fits: () => id !== shut }),
    freeArrival: (id, _tile, without) => {
      if (without) say(`look at ${id} without ${without}`)
      return free
    },
    wayBackOf: () => (old === null ? null : ({ mapId: old, placement: { id: 'old' } } as PlacedThing)),
    doorTo: (to, on, without) =>
      there === null || there === without
        ? null
        : ({ mapId: on, placement: { id: `${there} to ${to}` } } as PlacedThing),
  }
  const flow = new ArrivalFlow(maps, {
    takeOff: ({ mapId: from, placement }) => {
      say(`take ${placement.id} off ${from}`)
      return removed
    },
    askForMap: (_asker, onChoose) =>
      onChoose({ targetMapId: target, addDoorBack, arrival: made && { tile: made, facing: 'up' } }),
    openMap: (id, onReady) => {
      open = id
      onReady()
    },
    armPick: (request) => {
      if (request) armed = request.askId
    },
    armWay: () => {},
    drawnSteps: () => [],
    undoWay: () => {},
    showWay: () => {},
    setPicking: () => {},
    placeInline: (made) => {
      placed = made
      say('place')
      return room ? command : null
    },
    joinNewestStep: (id, joined) => say(`join ${id} ${joined === removed ? 'old' : joined === command}`),
    reportMade: (id, isSet) => say(`made ${id} ${isSet}`),
    reportDoorBackFailed: (hasRoom) => say(hasRoom ? 'no layer for a door back' : 'no door back'),
  })
  const asker: ArrivalAsker = {
    mapId,
    question: { kind: 'arrival', targetMapId: null },
    ...(isDoor ? { door: { tile: { x: 9, y: 5 }, definition, teleport: {} } } : {}),
    leave: () => say('leave'),
    answer: (answer) => {
      if (answer.kind === 'arrival')
        say(['point at', answer.mapId, `${answer.tile.x},${answer.tile.y}`, answer.facing].filter(Boolean).join(' '))
      return isStored
    },
    comeBack: (then) => {
      say('come back')
      then()
    },
    reportCancelled: () => say('cancelled'),
    reportSet: (_answer, moved, back) => {
      say(moved ? 'set beside it' : 'set')
      leadsBack = back
    },
    reportFailed: () => say('failed'),
    abandoned: () => say('abandoned'),
  }
  flow.start(asker)
  const tap = (askId = armed) => flow.arrivalPicked({ askId, targetMapId: target, coords: ARRIVAL })
  return {
    log,
    flow,
    asker,
    tap,
    asked: () => armed,
    leadsBack: () => leadsBack,
    back: () => placed?.components.find(({ type }) => type === 'teleport'),
  }
}

export default async () => {
  await describe('where a door or a step goes', async () => {
    await it('goes home, stores the answer and shows who asked; the door back is part of the one step', async () => {
      const { log, tap, back } = rig()
      tap()
      expect(log).toStrictEqual([
        'village: leave',
        'cave: place',
        'village: point at cave 3,3',
        'village: join cave true',
        'village: come back',
        'village: set',
      ])
      expect(back()?.targetMapId).toBe('village')
    })

    await it('is answered at once by a map made for it, and nobody leaves their own', async () => {
      const { log, asked } = rig({ made: { x: 4, y: 6 }, old: 'hill' })
      expect(log).toStrictEqual([
        'village: point at cave 4,6 up',
        'village: take old off hill',
        'village: join hill old',
        'village: made cave true',
      ])
      expect(asked()).toBe('')
      expect(rig({ made: { x: 4, y: 6 }, old: 'hill', isStored: false }).log).toStrictEqual([
        'village: point at cave 4,6 up',
        'village: made cave false',
      ])
    })

    await it('goes to the nearest free tile when nobody can stand on the one that was tapped, and says so', async () => {
      const { log, tap, back } = rig({ free: { x: 3, y: 6 } })
      tap()
      expect(log).toContain('village: point at cave 3,6')
      expect(log.at(-1)).toBe('village: set beside it')
      expect(back()?.targetMapId).toBe('village')
    })

    await it('takes the way back of the choice before along, whatever map it is on, in the one step', async () => {
      const same = rig({ old: 'cave' })
      same.tap()
      expect(same.log).toStrictEqual([
        'village: leave',
        // Its tile is free again, for the arrival and for the new one.
        'cave: look at cave without old',
        'cave: place',
        'village: point at cave 3,3',
        'village: join cave true',
        'village: take old off cave',
        'village: join cave old',
        'village: come back',
        'village: set',
      ])
      const other = rig({ old: 'cellar', addDoorBack: false })
      other.tap()
      expect(other.log.slice(1, 4)).toStrictEqual([
        'village: point at cave 3,3',
        'village: take old off cellar',
        'village: join cellar old',
      ])
    })

    await it('leaves the way back where it is when the answer could not be stored', async () => {
      const { log, tap } = rig({ old: 'cellar', addDoorBack: false, isStored: false })
      tap()
      expect(log).toStrictEqual([
        'village: leave',
        'village: point at cave 3,3',
        'village: come back',
        'village: failed',
      ])
    })

    await it('takes the new door back away again when the answer could not be stored', async () => {
      const other = rig({ isStored: false })
      other.tap()
      expect(other.log.slice(1)).toStrictEqual([
        'cave: place',
        'village: point at cave 3,3',
        'village: take new off cave',
        'village: come back',
        'village: failed',
      ])
      const same = rig({ target: 'village', isStored: false })
      same.tap()
      expect(same.log.slice(3, 5)).toStrictEqual(['village: take new off village', 'village: join village old'])
    })

    await it('joins nothing without a door back, wanted or not', async () => {
      const none = rig({ addDoorBack: false })
      none.tap()
      expect(none.log.some((line) => /join|place|no door|no layer/.test(line))).toBe(false)
      const full = rig({ room: false })
      full.tap()
      expect(full.log.some((line) => line.includes('join'))).toBe(false)
      expect(full.log.at(-1)).toBe('village: no layer for a door back')
    })

    await it('places no door back where one map has no room for it, and says so', async () => {
      for (const shut of ['village', 'cave']) {
        const { log, tap } = rig({ shut })
        tap()
        expect(log).toStrictEqual([
          'village: leave',
          'village: point at cave 3,3',
          'village: come back',
          'village: set',
          'village: no door back',
        ])
      }
    })

    await it('says which door leads back: the new one, or one that was there and is not about to go', async () => {
      const answer = (options: Parameters<typeof rig>[0]) => {
        const { tap, leadsBack } = rig(options)
        tap()
        return leadsBack()
      }
      expect(answer({})).toStrictEqual({ mapId: 'cave', placementId: 'new', isNew: true })
      expect(answer({ addDoorBack: false, there: 'gate' })).toStrictEqual({
        ...{ mapId: 'cave', placementId: 'gate to village' },
        isNew: false,
      })
      expect(answer({ addDoorBack: false, there: 'old', old: 'cave' })).toBe(null)
      expect(answer({ addDoorBack: false })).toBe(null)
      // A step is no door, and nobody asks how one gets back from it.
      expect(answer({ isDoor: false, there: 'gate' })).toBe(null)
    })

    await it('leaves no door back for a step, whatever the answer says', async () => {
      const { log, tap } = rig({ isDoor: false })
      tap()
      expect(log.some((line) => /place|join|no door/.test(line))).toBe(false)
    })

    await it('leaves the way back to a list that is on no map', async () => {
      const { log, tap } = rig({ mapId: null, isDoor: false })
      tap()
      expect(log.slice(1)).toStrictEqual(['cave: point at cave 3,3', 'cave: come back', 'cave: set'])
    })

    await it('is one step on a single map too', async () => {
      const { log, tap } = rig({ target: 'village' })
      tap()
      expect(log).toContain('village: join village true')
    })

    await it('shows who asked when the person cancels, and changes nothing', async () => {
      const { log, flow } = rig()
      flow.cancel()
      expect(log).toStrictEqual(['village: leave', 'village: come back', 'village: cancelled'])
    })

    await it('takes no answer to an older question', async () => {
      const { log, flow, asker, tap, asked } = rig()
      const old = asked()
      flow.start(asker)
      tap(old)
      expect(log.some((line) => line.includes('point'))).toBe(false)
      tap()
      expect(log.at(-1)).toBe('village: set')
    })

    await it('lets the asker know when the person goes elsewhere', async () => {
      const { log, flow, tap } = rig()
      flow.abandon()
      tap()
      expect(log.at(-1)).toBe('cave: abandoned')
    })
  })

  await describe('the way of a walk', async () => {
    const step = (tiles: number): MoveStep => ({ kind: 'walk', dir: 'up', tiles })

    /** A way that is drawn on "cave" for a list in the Library; `steps` is what is on the map. */
    function drawing(before: MoveStep[] = []) {
      const log: string[] = []
      let steps: readonly MoveStep[] = before
      const walk = { id: 'w', type: 'move-route', target: 'this', steps: before } as const
      const say = (what: string) => void log.push(what)
      const maps: DoorMaps = {
        standingRoom: () => null,
        doorRoom: () => null,
        freeArrival: (_id, tile) => tile,
        wayBackOf: () => null,
        doorTo: () => null,
      }
      const flow = new ArrivalFlow(maps, {
        takeOff: () => null,
        askForMap: (_asker, onChoose) => onChoose({ targetMapId: 'cave', addDoorBack: false, ownerId: 'ann' }),
        openMap: (id, onReady) => {
          say(`open ${id}`)
          onReady()
        },
        armPick: (request) => request && say('pick'),
        armWay: (way) => say(way ? `arm for ${way.ownerId}` : 'disarm'),
        drawnSteps: () => steps,
        undoWay: () => say('undo'),
        showWay: (_question, did) => say(`say ${did}`),
        setPicking: (kind) => say(`bar ${kind}`),
        placeInline: () => null,
        joinNewestStep: () => {},
        reportMade: () => {},
        reportDoorBackFailed: () => {},
      })
      flow.start({
        question: { kind: 'way', walks: [walk], flags: {}, who: 'Ann' },
        mapId: null,
        leave: () => say('leave'),
        answer: (answer) => {
          say(JSON.stringify(answer))
          return true
        },
        comeBack: (then) => {
          say('come back')
          then()
        },
        reportCancelled: () => say('cancelled'),
        reportSet: () => say('set'),
        reportFailed: () => say('failed'),
        abandoned: () => say('abandoned'),
      })
      return {
        flow,
        draw: (next: MoveStep[]) => {
          steps = next
        },
        told: () => log.splice(0),
      }
    }

    await it('takes the taps until Done, and stores it once', async () => {
      const { flow, draw, told } = drawing()
      expect(told()).toStrictEqual(['leave', 'open cave', 'arm for ann', 'bar way', 'say null'])
      draw([step(2)])
      flow.wayTapped('ask-1', 'added')
      flow.wayTapped('ask-0', 'no-way')
      expect([flow.undoTap(), ...told()]).toStrictEqual([true, 'say added', 'undo', 'say null'])
      flow.end()
      const answer = JSON.stringify({ kind: 'way', steps: [step(2)] })
      expect(told()).toStrictEqual(['disarm', 'bar null', answer, 'come back', 'set'])
      expect([flow.picking, flow.undoTap()]).toStrictEqual([false, false])
    })

    await it('stores and says nothing when it is as it was', async () => {
      const { flow, told } = drawing([step(3)])
      told()
      flow.end()
      expect(told()).toStrictEqual(['disarm', 'bar null', 'come back'])
    })

    await it('is not lost when the person goes elsewhere', async () => {
      const { flow, draw, told } = drawing()
      draw([step(1)])
      told()
      flow.abandon()
      const answer = JSON.stringify({ kind: 'way', steps: [step(1)] })
      expect(told()).toStrictEqual(['disarm', 'bar null', answer, 'abandoned'])
    })
  })
}
