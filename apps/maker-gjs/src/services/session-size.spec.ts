import { describe, expect, it } from '@gjsify/unit'
import {
  boundsOf,
  mapBottom,
  mapLeft,
  mapRight,
  mapTop,
  type ObjectPlacement,
  PaintCellsCommand,
  PlaceObjectCommand,
  RemoveObjectCommand,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(20)

const GRASS = 1
const ref = (spriteId: number) => ({ spriteSetId: 'terrain', spriteId })
const SMALL = { columns: 4, rows: 4 }

/** Both have a room of 4 x 4 on grass; who has it open is for the spec. */
async function together(): Promise<Rig> {
  const rig = await twoGames()
  const room = rig.host.map('room')
  Object.assign(room, SMALL, { floor: { layerId: room.layers[0].id, ...ref(GRASS) }, objectPlacements: [] })
  room.layers[0].sprites = Array.from({ length: 16 }, (_, i) => ({ x: i % 4, y: Math.floor(i / 4), ...ref(GRASS) }))
  return rig
}

async function bothOpen(): Promise<Rig> {
  const rig = await together()
  await rig.host.openMap('room')
  await rig.join()
  await rig.guest.openMap('room')
  return rig
}

const sizes = ({ host, guest }: Rig) => [boundsOf(host.map('room')), boundsOf(guest.map('room'))]
const same = ({ host, guest }: Rig) => expect(guest.digest('room')).toBe(host.digest('room'))

function paint(side: Side, tileX: number, tileY: number, sprite: number): void {
  side.collect()
  const { layers } = side.map('room')
  const before = layers[0].sprites?.filter(({ x, y }) => x === tileX && y === tileY) ?? []
  const previousSprites = before.map(({ spriteId }) => ref(spriteId))
  const cell = { tileX, tileY, sprites: sprite ? [ref(sprite)] : [], previousSprites }
  side.engine?.executeCommand(new PaintCellsCommand({ layerId: layers[0].id, cells: [cell] }))
}

function thing(side: Side, id: string, tileX: number, tileY: number): ObjectPlacement {
  return { id, layerId: side.map('room').layers[0].id, tileX, tileY, defId: 'nobody' }
}

const place = (side: Side, placement: ObjectPlacement) =>
  side.engine?.executeCommand(new PlaceObjectCommand({ placement }))

const spot = (side: Side, id: string) => {
  const found = side.map('room').objectPlacements?.find((candidate) => candidate.id === id)
  return found && [found.tileX, found.tileY]
}

/**
 * Both do whatever comes, each with things of their own, often without waiting for each other. Answers in which
 * rounds the two maps differ.
 */
async function anyOrder(rig: Rig, seed: number, rounds: number): Promise<number[]> {
  const pick = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * below)
  }
  const act = (side: Side) => {
    const map = side.map('room')
    const [left, top, right, bottom] = [mapLeft(map), mapTop(map), mapRight(map), mapBottom(map)]
    const cell = () => [left + pick(right - left), top + pick(bottom - top)] as const
    const what = pick(12)
    if (what < 3) side.engine?.undo()
    else if (what === 3) side.engine?.redo()
    else if (what < 6) {
      const x = Math.max(-3, Math.min(2, left + pick(3) - 1))
      const y = Math.max(-3, Math.min(2, top + pick(3) - 1))
      side.resize('room', {
        columns: Math.max(1, Math.min(7, right + pick(3) - 1) - x),
        rows: Math.max(1, Math.min(7, bottom + pick(3) - 1) - y),
        origin: { x, y },
      })
    } else if (what < 9) paint(side, ...cell(), pick(5))
    else if (what < 11) place(side, thing(side, `${side.name}-${pick(3)}`, ...cell()))
    else {
      const gone = map.objectPlacements?.find(({ id }) => id.startsWith(side.name))
      if (gone) side.engine?.executeCommand(new RemoveObjectCommand({ placement: gone }))
    }
  }
  const differing: number[] = []
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < 5; i++) {
      act(pick(2) ? rig.host : rig.guest)
      if (pick(3) === 0) await wait()
    }
    await wait(3)
    if (rig.host.digest('room') !== rig.guest.digest('room')) differing.push(round)
  }
  return differing
}

export default async () => {
  await describe('the size of a map two people have', async () => {
    if (!DOM_AVAILABLE) return

    await it('is the new one for the friend at once, on the map and away from it', async () => {
      const rig = await bothOpen()
      rig.host.resize('room', { columns: 6, rows: 5, origin: { x: -2, y: -1 } })
      await settle()
      expect(sizes(rig)).toStrictEqual(Array(2).fill({ columns: 6, rows: 5, origin: { x: -2, y: -1 } }))
      same(rig)
      rig.guest.closeMap()
      rig.host.engine?.undo()
      await settle()
      expect(sizes(rig)).toStrictEqual([SMALL, SMALL])
      same(rig)
      await rig.close()
    })

    await it('changes on a map nobody has open, and that can be undone there and once it is open', async () => {
      const rig = await together()
      await rig.join()
      const before = rig.host.digest('room')
      const first = rig.guest.resize('room', { columns: 2, rows: 4 })
      await settle()
      expect(sizes(rig)[0].columns).toBe(2)
      same(rig)
      expect(first && rig.guest.undoStep('room', first)).toBe(true)
      await settle()
      expect(rig.host.digest('room')).toBe(before)
      same(rig)
      rig.guest.resize('room', { columns: 9, rows: 4 })
      await rig.guest.openMap('room')
      rig.guest.engine?.undo()
      await settle()
      expect(rig.host.digest('room')).toBe(before)
      same(rig)
      await rig.close()
    })

    await it('leaves a stroke on the tile it was drawn on, however the two cross', async () => {
      const rig = await bothOpen()
      rig.host.resize('room', { columns: 7, rows: 6, origin: { x: -3, y: -2 } })
      paint(rig.guest, 1, 3, 7)
      await settle()
      expect([rig.host.row('room')[1], rig.guest.row('room')[1]]).toStrictEqual([7, 7])
      same(rig)
      await rig.close()
    })

    await it('keeps a thing the friend put where the map was cut in that moment', async () => {
      for (const cuts of ['host', 'guest'] as const) {
        const rig = await bothOpen()
        const [cutter, friend] = cuts === 'host' ? [rig.host, rig.guest] : [rig.guest, rig.host]
        cutter.resize('room', { columns: 2, rows: 4 })
        place(friend, thing(friend, 'new', 3, 2))
        await settle()
        expect([spot(rig.host, 'new'), spot(rig.guest, 'new')]).toStrictEqual(Array(2).fill([1, 2]))
        same(rig)
        await rig.close()
      }
    })

    await it('comes while the friend plays the map, who changes none then', async () => {
      const rig = await bothOpen()
      rig.guest.engine?.setRuntimeMode(true)
      expect(rig.guest.resize('room', { columns: 9, rows: 4 })).toBe(null)
      rig.host.resize('room', { columns: 6, rows: 4 })
      await settle()
      expect([sizes(rig)[1].columns, rig.guest.engine?.isPlayedHere()]).toStrictEqual([6, true])
      rig.guest.engine?.setRuntimeMode(false)
      same(rig)
      await rig.close()
    })

    await it('and everything on it ends the same, whatever crosses', async () => {
      for (const seed of [5, 8, 100, 129]) {
        const rig = await bothOpen()
        expect(await anyOrder(rig, seed, 40)).toStrictEqual([])
        await rig.close()
      }
    })
  })
}
