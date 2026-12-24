/** The "Goes to" flow of a door over two maps: what it writes where, what one undo takes back, and what is selected after it. */

import { describe, expect, it } from '@gjsify/unit'
import type { Command, EntityDefinition } from '@pixelrpg/engine'
import { DoorTargetFlow } from './door-target-flow.ts'

const definition = {
  id: 'door-def',
  name: 'Door',
  components: [{ type: 'trigger', on: 'walk-onto' }, { type: 'teleport' }],
} as EntityDefinition
const ARRIVAL = { x: 3, y: 3 }

/** A flow whose door is on "village"; `log` says what it asked for, in order and with the map that was open. */
function rig({ target = 'cave', addDoorBack = true, room = true } = {}) {
  const log: string[] = []
  let open = 'village'
  let placed: EntityDefinition | null = null
  const command = { kind: 'object.place' } as Command
  const say = (what: string) => void log.push(`${open}: ${what}`)
  const flow = new DoorTargetFlow({
    readDoor: () => ({ tile: { x: 9, y: 5 }, definition, teleport: { type: 'teleport' } }),
    currentMapId: () => open,
    mapBounds: () => ({ columns: 20, rows: 14 }),
    askForMap: (_current, onChoose) => onChoose({ targetMapId: target, addDoorBack }),
    openMap: (mapId, onReady) => {
      open = mapId
      onReady()
    },
    armPick: () => {},
    setPicking: () => {},
    placeInline: (made) => {
      placed = made
      say('place')
      return room ? command : null
    },
    pointDoor: (id, mapId, tile) => {
      say(`point ${id} at ${mapId} ${tile.x},${tile.y}`)
      return true
    },
    joinNewestStep: (mapId, joined) => say(`join ${mapId} ${joined === command}`),
    selectDoor: (id) => say(`select ${id}`),
    reportCancelled: () => say('cancelled'),
    reportTargetSet: () => {},
    reportDoorBackFailed: () => say('no door back'),
    reportFailed: () => say('failed'),
  })
  flow.start('door')
  const tap = () =>
    flow.arrivalPicked({ sourceMapId: 'village', doorPlacementId: 'door', targetMapId: target, coords: ARRIVAL })
  return { log, flow, tap, back: () => placed?.components.find(({ type }) => type === 'teleport') }
}

export default async () => {
  await describe('where a door goes', async () => {
    await it('selects the door again at home, and makes the door back part of the one step', async () => {
      const { log, tap, back } = rig()
      tap()
      expect(log).toStrictEqual([
        'cave: place',
        'village: select door',
        'village: point door at cave 3,3',
        'village: join cave true',
      ])
      expect(back()?.targetMapId).toBe('village')
    })

    await it('joins nothing without a door back, wanted or not', async () => {
      const none = rig({ addDoorBack: false })
      none.tap()
      expect(none.log.some((line) => /join|place|back/.test(line))).toBe(false)
      const full = rig({ room: false })
      full.tap()
      expect(full.log.some((line) => line.includes('join'))).toBe(false)
      expect(full.log.at(-1)).toBe('village: no door back')
    })

    await it('is one step on a single map too', async () => {
      const { log, tap } = rig({ target: 'village' })
      tap()
      expect(log.at(-1)).toBe('village: join village true')
    })

    await it('selects the door again when the person cancels', async () => {
      const { log, flow } = rig()
      flow.cancel()
      expect(log.at(-1)).toBe('village: select door')
    })
  })
}
