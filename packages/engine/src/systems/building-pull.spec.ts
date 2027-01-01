/** A building pulled as big as somebody wants it: by mouse, finger and keys, its corner afterwards, and what makes room. */

import { describe, expect, it } from '@gjsify/unit'
import type { GraphicsGroup } from 'excalibur'

import { buildingStamp } from '../resource/building.ts'
import { HOUSE, ROOM } from '../resource/building.test-data.ts'
import type { MapData, SpriteSetData } from '../types/data/index.ts'
import type { Engine } from '../engine.ts'
import type { DecodedOperation, OwnEdit } from '../sync/apply-operation.ts'
import { createConnectedSessionPair, flushMicrotasks } from '../sync/in-memory-transport.ts'
import { SessionController } from '../sync/session-controller.ts'
import { PlaceObjectCommand } from '../commands/index.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, type Hand, openMap } from './map-by-hand.fixture.ts'

/** The same plot on the devices of two people, over a line that is real but for the network. */
async function openTwoPlots(change?: (map: MapData, sheet: SpriteSetData) => void) {
  const [mine, friend, line] = await Promise.all([openPlot(change), openPlot(change), createConnectedSessionPair()])
  const controllers = ([mine, friend] as const).map(
    ({ events, history }, i) =>
      new SessionController({
        engine: {
          events,
          currentMapId: 'field',
          applyRemote: (edit: DecodedOperation, own?: readonly OwnEdit[]) => history.applyRemote(edit, own),
        } as unknown as Engine,
        session: i === 0 ? line.host : line.joiner,
        peerId: i === 0 ? 'mine' : 'friend',
      }),
  )
  return {
    mine,
    friend,
    /** What both have on their maps, once everything has arrived. */
    async both() {
      await flushMicrotasks()
      return [mine, friend].map((t) => ({
        tiles: ['grass', 'walls', 'roofs'].map((id) => t.tiles(id).sort()),
        things: t.things().sort(),
      }))
    },
    close() {
      for (const controller of controllers) controller.close()
      line.close()
    },
  }
}

type Rig = Awaited<ReturnType<typeof openMap>>

/** A map where somebody begins on these tiles. */
const beginningAt =
  (...starts: readonly [id: string, x: number, y: number][]) =>
  (map: MapData) => {
    map.objectPlacements = starts.map(([id, tileX, tileY]) => ({
      ...{ id, layerId: 'walls', tileX, tileY },
      inline: { id, name: id, components: [{ type: 'spawn-point', spawnId: id }] },
    })) as MapData['objectPlacements']
  }
const startsIn = (things: readonly string[]) => things.filter((thing) => /^(player|second)/.test(thing))

/** Twelve by ten bare tiles with a house in the hand. */
async function openPlot(change: (map: MapData, sheet: SpriteSetData) => void = () => {}): Promise<Rig> {
  const t = await openMap('pencil', (map, sheet) => {
    Object.assign(map, { columns: 12, rows: 10, objectPlacements: [] })
    map.layers.push({ id: 'roofs', name: 'Roofs', visible: true, plane: 'overlay', sprites: [] })
    for (const layer of map.layers) layer.sprites = []
    sheet.sprites = Array.from({ length: 80 }, (_, id) => ({ id, col: id % 10, row: Math.floor(id / 10) }))
    change(map, sheet)
  })
  t.session.activeStamp = buildingStamp({ plan: HOUSE, spriteSetId: 'tiles', doorId: 'door' })
  return t
}

const tap = (t: Rig, x: number, y: number, hand: Hand = 'mouse') => {
  t.press(hand, x, y)
  t.lift(hand, x, y)
}

/** The tiles the walls and the lower roof cover, `from-to`, and the place of the door. */
function built(t: Rig): string {
  const at = [...t.tiles('grass'), ...t.tiles('roofs')].map((tile) => tile.split(':')[0].split(',').map(Number))
  if (at.length === 0) return 'nothing'
  const [xs, ys] = [at.map(([x]) => x), at.map(([, y]) => y)]
  const doors = t.things().map((thing) => thing.split(' ')[1])
  return `${Math.min(...xs)},${Math.min(...ys)} to ${Math.max(...xs)},${Math.max(...ys)}, door ${doors.join(' and ')}`
}

const undoAll = (t: Rig) => {
  let steps = 0
  while (t.history.canUndo()) {
    t.history.undo()
    steps++
  }
  return steps
}

export default async () => {
  // The thing in the doorway is drawn on a canvas.
  if (!DOM_AVAILABLE) return
  await describe('a building in the hand', async () => {
    await it('is laid in its smallest size by a tap, and is one step', async () => {
      const t = await openPlot()
      tap(t, 2, 3)
      expect(built(t)).toBe('2,3 to 4,6, door 3,6')
      expect(undoAll(t)).toBe(1)
      expect(built(t)).toBe('nothing')
      t.history.redo()
      expect(built(t)).toBe('2,3 to 4,6, door 3,6')
    })

    for (const hand of ['mouse', 'finger'] as const) {
      await it(`is as big as the ${hand} pulls it, in every direction`, async () => {
        for (const [from, to] of [
          [
            [2, 1],
            [7, 6],
          ],
          [
            [7, 6],
            [2, 1],
          ],
          [
            [7, 1],
            [2, 6],
          ],
        ] as [[number, number], [number, number]][]) {
          const t = await openPlot()
          t.drag(hand, from, to)
          expect(built(t)).toBe('2,1 to 7,6, door 4,6')
          expect(t.panned()).toBe(false)
          expect(undoAll(t)).toBe(1)
        }
      })
    }

    await it('shows itself in its size while it is pulled, and the map has it only when it is let go', async () => {
      const t = await openPlot()
      t.press('mouse', 2, 1)
      t.move('mouse', 7, 5)
      const ghost = t.ghost().graphics
      expect(ghost.isVisible).toBe(true)
      // Six by five cells, of which one sees the top tile, and the door.
      expect((ghost.current as GraphicsGroup).members.length).toBe(30 + 1)
      expect(t.framed().graphics.current.width).toBe(6 * 16)
      expect(built(t)).toBe('nothing')
      t.lift('mouse', 7, 5)
      expect(t.ghost().graphics.isVisible).toBe(false)
    })

    await it('stays whole at the edge of the map', async () => {
      const t = await openPlot()
      tap(t, 11, 9)
      expect(built(t)).toBe('9,6 to 11,9, door 10,9')
      undoAll(t)
      t.drag('mouse', [10, 2], [11, 9])
      expect(built(t)).toBe('9,2 to 11,9, door 10,9')
    })

    await it('is not laid when a second finger comes', async () => {
      const t = await openPlot()
      t.press('finger', 2, 1)
      t.move('finger', 7, 5)
      t.press('finger', 9, 8, 1)
      expect(built(t)).toBe('nothing')
      expect(t.framed().graphics.isVisible).toBe(false)
    })

    await it('is pulled by the keys', async () => {
      const t = await openPlot()
      t.goTo(2, 1)
      for (let i = 0; i < 4; i++) t.step(1, 1, true)
      t.key({ kind: 'let-go' })
      expect(built(t)).toBe('2,1 to 6,5, door 4,5')
      // The cursor is on its corner now.
      t.step(1, 0, true)
      t.key({ kind: 'let-go' })
      expect(built(t)).toBe('2,1 to 7,5, door 4,5')
      expect(undoAll(t)).toBe(1)
    })
  })

  await describe('the corner of a building that was just built', async () => {
    const standing = async () => {
      const t = await openPlot()
      t.drag('mouse', [2, 1], [5, 5])
      return t
    }

    await it('changes the same building, still one step', async () => {
      const t = await standing()
      t.drag('mouse', [5, 5], [8, 7])
      expect(built(t)).toBe('2,1 to 8,7, door 5,7')
      t.drag('finger', [8, 7], [4, 4])
      expect(built(t)).toBe('2,1 to 4,4, door 3,4')
      expect(undoAll(t)).toBe(1)
      expect(built(t)).toBe('nothing')
    })

    await it('stays when the brush is put away, as the maker does once a door is laid, and while one looks around', async () => {
      for (const hand of ['mouse', 'finger'] as const) {
        const t = await standing()
        t.session.activeTool = 'select'
        t.drag('finger', [9, 8], [10, 9])
        expect(t.panned()).toBe(true)
        t.press(hand, 5, 5)
        t.move(hand, 8, 7)
        expect([t.ghost().graphics.isVisible, t.tileBorder().graphics.isVisible]).toStrictEqual([true, false])
        t.lift(hand, 8, 7)
        expect(built(t)).toBe('2,1 to 8,7, door 5,7')
        expect(t.framed().graphics.isVisible).toBe(true)
        tap(t, 10, 8)
        expect(t.framed().graphics.isVisible).toBe(false)
        expect(undoAll(t)).toBe(1)
      }
    })

    await it('is there for a slow finger, which picks no tile up', async () => {
      const t = await standing()
      t.hold(5, 5)
      t.move('finger', 6, 6)
      t.lift('finger', 6, 6)
      expect(t.heard).toStrictEqual([])
      expect(built(t)).toBe('2,1 to 6,6, door 4,6')
    })

    await it('puts it back when the pull is given up', async () => {
      const t = await standing()
      t.press('finger', 5, 5)
      t.move('finger', 9, 9)
      expect(built(t)).toBe('nothing')
      t.press('finger', 1, 1, 1)
      expect(built(t)).toBe('2,1 to 5,5, door 3,5')
      expect(undoAll(t)).toBe(1)
    })

    await it('is gone as soon as something else is done', async () => {
      const acts: [string, (t: Rig) => void][] = [
        ['another tool', (t) => (t.session.activeTool = 'eraser')],
        ['another brush', (t) => (t.session.activeTile = 5)],
        ['an undo', (t) => t.history.undo()],
        ['a tap on it', (t) => tap(t, 3, 3)],
      ]
      for (const [what, act] of acts) {
        const t = await standing()
        expect(t.framed().graphics.isVisible).toBe(true)
        act(t)
        expect(`${what}: ${t.framed().graphics.isVisible}`).toBe(`${what}: false`)
      }
    })

    await it('belongs to the next one after a tap elsewhere', async () => {
      const t = await standing()
      tap(t, 7, 1)
      t.drag('mouse', [9, 4], [10, 6])
      expect(t.things().map((thing) => thing.split(' ')[1])).toStrictEqual(['3,5', '8,6'])
      expect(undoAll(t)).toBe(2)
    })

    await it('is built first when somebody undoes in the middle of a pull', async () => {
      const t = await standing()
      t.press('mouse', 5, 5)
      t.move('mouse', 8, 8)
      t.history.undo()
      expect(built(t)).toBe('nothing')
      t.lift('mouse', 8, 8)
      expect(built(t)).toBe('nothing')
      t.history.redo()
      expect(built(t)).toBe('2,1 to 8,8, door 5,8')
    })
  })

  await describe('a building a friend works on', async () => {
    const paint = (t: Rig, x: number, y: number) => {
      t.session.activeTile = 8
      tap(t, x, y)
    }
    const acts: [string, (friend: Rig) => void][] = [
      ['paints a tile of it', (friend) => paint(friend, 3, 4)],
      [
        'puts a thing on it',
        (friend) => {
          const placement = { id: 'theirs', layerId: 'grass', tileX: 4, tileY: 4, defId: 'sign' }
          friend.history.execute(new PlaceObjectCommand({ placement }))
        },
      ],
      [
        'moves its door away',
        (friend) => {
          const placementId = friend.things()[0].split(' ')[0]
          friend.events.emit(EngineEvent.PLACEMENT_MOVE_REQUESTED, { placementId, coords: { x: 9, y: 8 } })
        },
      ],
    ]
    for (const [what, act] of acts) {
      await it(`stays as it is when the friend ${what}, and its corner is gone`, async () => {
        const two = await openTwoPlots()
        const { mine, friend } = two
        mine.drag('mouse', [2, 1], [5, 5])
        const [before] = await two.both()
        act(friend)
        const [now, theirs] = await two.both()
        expect(now).toStrictEqual(theirs)
        expect(JSON.stringify(now) === JSON.stringify(before)).toBe(false)
        expect(mine.framed().graphics.isVisible).toBe(false)
        mine.session.activeTool = 'select'
        mine.drag('mouse', [5, 5], [8, 7])
        expect(await two.both()).toStrictEqual([now, now])
        two.close()
      })
    }

    await it('can be pulled again when the friend works somewhere else', async () => {
      const two = await openTwoPlots()
      const { mine, friend } = two
      mine.drag('mouse', [2, 1], [5, 5])
      await two.both()
      paint(friend, 10, 8)
      const theirs = (await two.both())[1].tiles.flat().find((tile) => tile.startsWith('10,8')) ?? 'nothing'
      expect(mine.framed().graphics.isVisible).toBe(true)
      mine.drag('mouse', [5, 5], [8, 7])
      const [now, seen] = await two.both()
      expect(now).toStrictEqual(seen)
      expect(now.things.map((thing) => thing.split(' ')[1])).toStrictEqual(['5,7'])
      expect(undoAll(mine)).toBe(1)
      const gone = { tiles: [[theirs], [], []], things: [] }
      expect(await two.both()).toStrictEqual([gone, gone])
      two.close()
    })

    await it('stands again when its step cannot be taken back whole', async () => {
      const two = await openTwoPlots()
      const { mine, friend } = two
      mine.drag('mouse', [2, 1], [5, 5])
      await two.both()
      acts[2][1](friend)
      const [now] = await two.both()
      const command = mine.history.next('undo')
      const told: string[] = []
      if (command) mine.events.emit(EngineEvent.STEP_BACK_WANTED, { command, done: () => void told.push('back') })
      expect(told).toStrictEqual([])
      expect(await two.both()).toStrictEqual([now, now])
      two.close()
    })
  })

  await describe('a building of two people over the start', async () => {
    /** Where the starts are, the same for both. */
    const starts = async (two: Awaited<ReturnType<typeof openTwoPlots>>) => {
      const [mine, theirs] = await two.both()
      expect(mine).toStrictEqual(theirs)
      return startsIn(mine.things)
    }

    await it('moves it for both, also with every new size, and one undo brings it home for both', async () => {
      const two = await openTwoPlots(beginningAt(['player', 4, 3]))
      two.mine.drag('mouse', [2, 1], [6, 5])
      expect(await starts(two)).toStrictEqual(['player 4,6'])
      two.mine.drag('mouse', [6, 5], [6, 7])
      expect(await starts(two)).toStrictEqual(['player 4,8'])
      expect(undoAll(two.mine)).toBe(1)
      expect(await starts(two)).toStrictEqual(['player 4,3'])
      two.mine.history.redo()
      expect(await starts(two)).toStrictEqual(['player 4,8'])
      two.close()
    })

    await it('leaves it where the friend puts it afterwards, whatever is undone', async () => {
      const two = await openTwoPlots(beginningAt(['player', 4, 3]))
      two.mine.drag('mouse', [2, 1], [6, 5])
      await two.both()
      two.friend.events.emit(EngineEvent.PLACEMENT_MOVE_REQUESTED, { placementId: 'player', coords: { x: 10, y: 8 } })
      expect(await starts(two)).toStrictEqual(['player 10,8'])
      undoAll(two.mine)
      expect(await starts(two)).toStrictEqual(['player 10,8'])
      two.close()
    })
  })

  await describe('a building over the start', async () => {
    const withStarts = (...starts: [id: string, x: number, y: number][]) => openPlot(beginningAt(...starts))
    const starts = (t: Rig) => startsIn(t.things())

    await it('moves it to the free tile before the door, and one undo brings both back', async () => {
      const t = await withStarts(['player', 4, 3])
      t.drag('mouse', [2, 1], [6, 5])
      expect([built(t).split(', ')[0], ...starts(t)]).toStrictEqual(['2,1 to 6,5', 'player 4,6'])
      expect(undoAll(t)).toBe(1)
      expect([built(t).split(', ')[0], ...starts(t)]).toStrictEqual(['nothing', 'player 4,3'])
    })

    await it('takes it along when the corner is pulled again, and brings it home where the house is smaller', async () => {
      const t = await withStarts(['player', 6, 4])
      t.drag('mouse', [2, 1], [7, 5])
      expect(starts(t)).toStrictEqual(['player 4,6'])
      t.drag('mouse', [7, 5], [7, 7])
      expect(starts(t)).toStrictEqual(['player 4,8'])
      t.drag('mouse', [7, 7], [4, 7])
      expect(starts(t)).toStrictEqual(['player 6,4'])
      expect(undoAll(t)).toBe(1)
    })

    await it('finds the nearest free tile where none is before the door, and one for each start', async () => {
      const t = await withStarts(['player', 4, 7], ['second', 5, 7])
      t.drag('mouse', [2, 5], [6, 9])
      const places = starts(t)
      expect(new Set(places.map((one) => one.split(' ')[1])).size).toBe(2)
      for (const one of places) {
        const [x, y] = one.split(' ')[1].split(',').map(Number)
        expect(x < 2 || x > 6 || y < 5).toBe(true)
      }
    })

    await it('leaves it on the floor of a room, and takes it inside when it would be in the wall', async () => {
      const t = await withStarts(['player', 4, 3], ['second', 2, 4])
      t.session.activeStamp = buildingStamp({ plan: ROOM, spriteSetId: 'tiles', doorId: 'door' })
      t.drag('mouse', [2, 1], [6, 5])
      expect(starts(t).sort()).toStrictEqual(['player 4,3', 'second 4,4'])
      expect(undoAll(t)).toBe(1)
      expect(starts(t).sort()).toStrictEqual(['player 4,3', 'second 2,4'])
    })

    await it('leaves a start beside it alone', async () => {
      const t = await withStarts(['player', 9, 8])
      t.drag('mouse', [2, 1], [6, 5])
      expect(starts(t)).toStrictEqual(['player 9,8'])
    })
  })

  await describe('a building over the people of a map', async () => {
    const thing = (id: string, x: number, y: number, components: object[], template?: string) => ({
      ...{ id, layerId: 'walls', tileX: x, tileY: y },
      inline: { id, name: id, components, ...(template && { editorData: { template } }) },
    })
    const round = {
      type: 'npc-route',
      mode: 'route',
      waypoints: [
        { tileX: 5, tileY: 3 },
        { tileX: 9, tileY: 3 },
      ],
    }
    const withPeople = (...things: object[]) =>
      openPlot((map) => {
        map.objectPlacements = things as MapData['objectPlacements']
      })
    const tileOf = (t: Rig, id: string) =>
      t
        .things()
        .find((one) => one.startsWith(`${id} `))
        ?.split(' ')[1]

    await it('sets each of them on the nearest free tile, not before the door, and one undo brings all back', async () => {
      const t = await withPeople(thing('miller', 4, 5, [], 'npc'), thing('guard', 5, 5, [{ type: 'hostile' }]))
      t.drag('mouse', [2, 1], [6, 5])
      const places = ['miller', 'guard'].map((id) => tileOf(t, id) ?? '')
      expect(new Set(places).size).toBe(2)
      expect(places.every((at) => at.endsWith(',6') && at !== '4,6')).toBe(true)
      expect(undoAll(t)).toBe(1)
      expect(['miller', 'guard'].map((id) => tileOf(t, id))).toStrictEqual(['4,5', '5,5'])
    })

    await it('leaves a sign where it is, and the stops of a round', async () => {
      let onMap: MapData | undefined
      const t = await openPlot((map) => {
        onMap = map
        map.objectPlacements = [
          thing('sign', 3, 4, [], 'sign'),
          thing('walker', 5, 5, [round]),
        ] as MapData['objectPlacements']
      })
      t.drag('mouse', [2, 1], [6, 5])
      expect(tileOf(t, 'sign')).toBe('3,4')
      expect(tileOf(t, 'walker')).toBe('5,6')
      const walker = onMap?.objectPlacements?.find(({ id }) => id === 'walker')
      expect(walker?.inline?.components).toStrictEqual([round])
    })
  })

  await describe('what is where a building goes', async () => {
    /** A tree of two rows and one of its two columns, 0 over 1, the crown above the hero. */
    const withTree = (x: number, y: number) => (map: MapData, sheet: SpriteSetData) => {
      sheet.pieces = [{ col: 0, row: 0, columns: 1, rows: 2, above: 1 }]
      const tile = (at: number, spriteId: number) => ({ x, y: at, spriteSetId: 'tiles', spriteId })
      map.layers[1].sprites = [tile(y + 1, 10)]
      map.layers[2].sprites = [tile(y, 0)]
    }

    await it('goes as a whole: no crown stays without its trunk, and the undo brings both', async () => {
      const t = await openPlot(withTree(3, 3))
      tap(t, 2, 2)
      expect(t.tiles('walls')).toStrictEqual([])
      expect(t.tiles('roofs').sort()).toStrictEqual(['2,2:10', '3,2:11', '4,2:12'])
      expect(undoAll(t)).toBe(1)
      expect([t.tiles('walls'), t.tiles('roofs')]).toStrictEqual([['3,4:10'], ['3,3:0']])
    })

    await it('takes what one reads on it and its area along, but not who stands there', async () => {
      const t = await openPlot((map, sheet) => {
        withTree(3, 3)(map, sheet)
        const on = (id: string, type: object) => ({
          ...{ id, layerId: 'walls', tileX: 3, tileY: 4 },
          inline: { id, name: id, components: [type] },
        })
        map.objectPlacements = [
          on('carving', { type: 'dialogue', lines: ['A heart.'] }),
          on('anna', { type: 'movement', speed: 40 }),
        ] as MapData['objectPlacements']
        map.zones = [{ id: 'shade', name: 'Shade', cells: [[4, 3, 3]] }]
      })
      tap(t, 2, 2)
      const ids = t.things().map((one) => one.split(' ')[0])
      expect([ids.includes('anna'), ids.includes('carving'), t.zones()]).toStrictEqual([true, false, ''])
      expect(undoAll(t)).toBe(1)
      expect([t.things().sort(), t.zones()]).toStrictEqual([['anna 3,4', 'carving 3,4'], 'shade 3,4 to 3,4'])
    })

    await it('goes from the floor of a room too', async () => {
      const t = await openPlot(withTree(3, 2))
      t.session.activeStamp = buildingStamp({ plan: ROOM, spriteSetId: 'tiles', doorId: 'door' })
      t.drag('mouse', [1, 1], [5, 5])
      expect([t.tiles('walls'), t.tiles('roofs')]).toStrictEqual([[], []])
      expect(undoAll(t)).toBe(1)
      expect([t.tiles('walls'), t.tiles('roofs')]).toStrictEqual([['3,3:10'], ['3,2:0']])
    })

    await it('stays when it stands in front of the walls', async () => {
      const t = await openPlot(withTree(3, 5))
      tap(t, 2, 2)
      expect(t.tiles('walls')).toStrictEqual(['3,6:10'])
      expect(t.tiles('roofs').includes('3,5:0')).toBe(true)
    })

    await it('stays when it is only behind the ridge', async () => {
      const t = await openPlot(withTree(3, 1))
      tap(t, 2, 2)
      expect(t.tiles('walls')).toStrictEqual(['3,2:10'])
      expect(t.tiles('roofs').includes('3,1:0')).toBe(true)
    })

    await it('stays on a layer that is locked', async () => {
      const t = await openPlot((map, sheet) => {
        withTree(3, 3)(map, sheet)
        map.layers[1].locked = true
      })
      tap(t, 2, 2)
      expect(t.tiles('walls')).toStrictEqual(['3,4:10'])
    })
  })
}
