import { describe, expect, it } from '@gjsify/unit'
import type { Command, MapData } from '@pixelrpg/engine'

import { MadeWithSteps } from './made-with-steps.ts'
import { roomMade, type RoomStore } from './room-made.ts'

const STEP = { kind: 'step' } as Command
const map = (id: string, name = id) => ({ id, name, layers: [] }) as unknown as MapData

function project() {
  let maps = [map('village'), map('room')]
  const [kept, log]: string[][] = [[], []]
  const doors: Record<string, string[]> = {}
  const store: RoomStore = {
    mapDatas: () => maps,
    maps: {
      mapsLeadingTo: (id) => doors[id] ?? [],
      startMapId: () => 'village',
      removeMap: (id) => {
        const gone = maps.filter((one) => one.id === id)
        maps = maps.filter((one) => one.id !== id)
        log.push(`remove ${id}`)
        return {
          left: () => !maps.some((one) => one.id === id),
          undo: () => {
            log.push(`bring back ${id}`)
            maps = [...maps, ...gone]
          },
        }
      },
    },
  }
  const rooms = new MadeWithSteps()
  rooms.add(
    STEP,
    roomMade(store, 'room', (name) => void kept.push(name)),
  )
  return {
    rooms,
    kept,
    log,
    doors,
    replace: (next: MapData) => {
      maps = maps.map((one) => (one.id === next.id ? next : one))
    },
    drop: (id: string) => {
      maps = maps.filter((one) => one.id !== id)
    },
  }
}

export default async () => {
  await describe('a room made with a door', async () => {
    await it('goes with the step and comes back with it, as often as one likes', async () => {
      const { rooms, log, kept } = project()
      for (let i = 0; i < 2; i++) {
        rooms.undone(STEP)
        rooms.beforeRedo(STEP)
      }
      expect(log).toStrictEqual(['remove room', 'bring back room', 'remove room', 'bring back room'])
      expect(kept).toStrictEqual([])
    })

    await it('stays while the undo is of another step, or of none', async () => {
      const { rooms, log } = project()
      rooms.undone({ kind: 'other' } as Command)
      rooms.undone(null)
      rooms.beforeRedo(STEP)
      rooms.beforeRedo(null)
      expect(log).toStrictEqual([])
    })

    await it('stays when somebody has worked in it, and that is said', async () => {
      const { rooms, log, kept, replace } = project()
      replace(map('room', 'My room'))
      rooms.undone(STEP)
      rooms.beforeRedo(STEP)
      expect([log, kept]).toStrictEqual([[], ['My room']])
    })

    await it('stays when another door leads there', async () => {
      const { rooms, log, kept, doors } = project()
      doors.room = ['Forest']
      rooms.undone(STEP)
      expect([log, kept]).toStrictEqual([[], []])
    })

    await it('is left alone when it was deleted by hand', async () => {
      const { rooms, log, drop } = project()
      drop('room')
      rooms.undone(STEP)
      rooms.beforeRedo(STEP)
      expect(log).toStrictEqual([])
    })
  })
}
