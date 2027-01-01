/** A building pulled as big as somebody wants it: by mouse, finger and keys, its corner afterwards, and what makes room. */

import { describe, expect, it } from '@gjsify/unit'
import type { GraphicsGroup } from 'excalibur'

import { buildingStamp } from '../resource/building.ts'
import { HOUSE } from '../resource/building.test-data.ts'
import type { MapData, SpriteSetData } from '../types/data/index.ts'
import { DOM_AVAILABLE, type Hand, openMap } from './map-by-hand.fixture.ts'

type Rig = Awaited<ReturnType<typeof openMap>>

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
