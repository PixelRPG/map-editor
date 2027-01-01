/** A house moved by hand: marked by a tap, then dragged by mouse, finger or keys, and what makes room for it. */

import { describe, expect, it } from '@gjsify/unit'

import { PaintCellsCommand, PlaceObjectCommand } from '../commands/index.ts'
import { buildingStamp } from '../resource/building.ts'
import { HOUSE } from '../resource/building.test-data.ts'
import type { MapData, ObjectPlacement, SpriteSetData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { lookAtPlace } from '../services/house-place.ts'
import { type Seat, seatPlayers } from '../services/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, type Hand, openMap } from './map-by-hand.fixture.ts'

const GRASS = 5
/** Solid, and by itself. */
const BENCH = 6

type Rig = Awaited<ReturnType<typeof openHamlet>>

const thing = (id: string, tileX: number, tileY: number, components: object[] = []): ObjectPlacement => ({
  ...{ id, layerId: 'walls', tileX, tileY },
  inline: { id, name: id, components } as ObjectPlacement['inline'],
})

/** 14 by 10 tiles of grass with a house of 3x4 at 1,1, its door at 2,4, and a bench at 8,4. */
async function openHamlet(change: (map: MapData, sheet: SpriteSetData) => void = () => {}) {
  const t = await openMap('select', (map, sheet) => {
    Object.assign(map, { columns: 14, rows: 10, objectPlacements: [thing('door', 2, 4)] })
    map.layers.push({ id: 'roofs', name: 'Roofs', visible: true, plane: 'overlay', sprites: [] })
    const tile = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: 'tiles', spriteId })
    const [grass, walls, roofs] = map.layers
    grass.sprites = Array.from({ length: 140 }, (_, i) => tile(i % 14, Math.floor(i / 14), GRASS))
    walls.sprites = [tile(8, 4, BENCH)]
    roofs.sprites = []
    for (const { plane, cells } of buildingStamp({ plan: HOUSE, spriteSetId: 'tiles' }).piece.layers) {
      const layer = plane === 'overlay' ? roofs : grass
      cells.forEach((stack, i) => {
        for (const { spriteId } of stack) layer.sprites?.push(tile(1 + (i % 3), 1 + Math.floor(i / 3), spriteId))
      })
    }
    sheet.sprites = Array.from({ length: 80 }, (_, id) => ({
      ...{ id, col: id % 10, row: Math.floor(id / 10) },
      ...(id === BENCH ? { solid: true } : {}),
    }))
    change(map, sheet)
  })
  const said: string[] = []
  t.events.on(EngineEvent.SHEET_BUILDINGS_WANTED, ({ use }) => use([{ name: 'House', plan: HOUSE, parts: [] }]))
  t.events.on(EngineEvent.HOUSE_MARKED, ({ isMarked }) => void said.push(isMarked ? 'marked' : 'not marked'))
  t.events.on(EngineEvent.HOUSE_ROOM_WANTED, ({ gone }) => {
    if (gone.length > 0) said.push(`room: ${gone.map((one) => one.spriteId)}`)
  })
  t.events.on(EngineEvent.HOUSE_STAYS, () => void said.push('stays'))
  t.events.on(EngineEvent.EDIT_WAITS, () => void said.push('waits'))
  const ways: string[] = []
  t.events.on(EngineEvent.HOUSE_MOVED, ({ way: { from, to, things } }) => {
    ways.push(`${from.area.x},${from.area.y} to ${to.x},${to.y} with ${things.map(({ id }) => id)}`)
  })
  return { ...t, said, ways }
}

const says = (text: string) => ({ type: 'actions', actions: [{ id: 'a', type: 'show-text', text }] })
const gives = { type: 'actions', actions: [{ id: 'a', type: 'give-item', itemId: 'bread' }] }
const press = { type: 'trigger', on: 'action-button' }
/** A shop of 2x2 at 10,2 in one picture: a light, a window to look at, its door, an area, and who and what is only there. */
const openShop = (more: (map: MapData) => void = () => {}) =>
  openHamlet((map, sheet) => {
    sheet.pieces = [{ col: 6, row: 6, columns: 2, rows: 2 }]
    const tile = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: 'tiles', spriteId })
    map.layers[1].sprites?.push(...[66, 67, 76, 77].map((id, i) => tile(10 + (i % 2), 2 + Math.floor(i / 2), id)))
    map.objectPlacements?.push(
      thing('light', 11, 2, [{ type: 'visual', spriteSetId: 'tiles', spriteId: 7 }]),
      thing('window', 10, 2, [press, says('Bread!')]),
      thing('shop door', 11, 3, [{ type: 'teleport', targetMapId: 'shop', targetTileX: 1, targetTileY: 1 }]),
      thing('anna', 11, 3, [{ type: 'movement', speed: 40 }]),
      thing('chest', 11, 3, [press, gives]),
      thing('coin', 11, 2, [{ type: 'item', itemId: 'coin' }]),
      thing('lamp', 13, 3, [{ type: 'visual', spriteSetId: 'tiles', spriteId: 7 }]),
    )
    map.zones = [{ id: 'bakery', name: 'Bakery', cells: [[3, 10, 11]] }]
    more(map)
  })
const ids = (t: Rig) => t.things().map((one) => one.replace(/ \S+$/, ''))

const tap = (t: Rig, x: number, y: number, hand: Hand = 'mouse') => {
  t.press(hand, x, y)
  t.lift(hand, x, y)
}

/** What the menu, a key or a button asks of the marked house; whether there was one. */
function ask(t: Rig, verb: 'move' | 'copy' | 'delete'): boolean {
  let isDone = false
  t.events.emit(EngineEvent.HOUSE_ASKED, { verb, done: () => (isDone = true) })
  return isDone
}

/** The top left tile of the house, from its ridge and its foot; they are in two layers. */
function house(t: Rig): string {
  const of = (layer: string, sprite: number) => t.tiles(layer).flatMap((one) => one.split(`:${sprite}`).slice(0, -1))
  return `${of('roofs', 10)} foot ${of('grass', 50)}`
}
const HOME = '1,1 foot 1,4'
const frame = (t: Rig) => {
  const { graphics, pos } = t.framed()
  return graphics.isVisible ? `${pos.x / 16},${pos.y / 16}` : 'none'
}
const everything = (t: Rig) =>
  JSON.stringify([...['grass', 'walls', 'roofs'].map((id) => t.tiles(id).sort()), t.things()])

export default async () => {
  // The frame is drawn on a canvas.
  if (!DOM_AVAILABLE) return
  await describe('a house under the select tool', async () => {
    await it('is marked by a tap, and a tap beside it takes the mark off', async () => {
      const t = await openHamlet()
      tap(t, 1, 3)
      expect(frame(t)).toBe('1,1')
      tap(t, 6, 6)
      expect(frame(t)).toBe('none')
      expect(t.said).toStrictEqual(['marked', 'not marked'])
      expect(t.sent()).toBe(0)
    })

    await it('is taken by the second tap on a thing that is on it', async () => {
      const t = await openHamlet()
      tap(t, 2, 4)
      expect([frame(t), t.opened.join()]).toStrictEqual(['none', 'door'])
      tap(t, 2, 4)
      expect(frame(t)).toBe('1,1')
      expect(t.session.selectedPlacements.length).toBe(0)
      tap(t, 2, 4)
      expect([frame(t), t.session.selectedPlacements.join()]).toStrictEqual(['none', 'door'])
    })

    await it('is not marked by another tool, nor is bare ground', async () => {
      const t = await openHamlet()
      tap(t, 6, 6)
      expect(frame(t)).toBe('none')
      tap(t, 1, 3)
      t.session.activeTool = 'eraser'
      expect(frame(t)).toBe('none')
    })
  })

  await describe('a marked house', async () => {
    for (const hand of ['mouse', 'finger'] as const) {
      await it(`goes where the ${hand} drags it, with its door, in one step`, async () => {
        const t = await openHamlet()
        const before = everything(t)
        tap(t, 1, 3, hand)
        t.drag(hand, [2, 4], [10, 7])
        expect([house(t), t.things().join()]).toStrictEqual(['9,4 foot 9,7', 'door 10,7'])
        expect(t.ways).toStrictEqual(['1,1 to 9,4 with door'])
        expect(frame(t)).toBe('9,4')
        expect(t.panned()).toBe(false)
        const after = everything(t)
        t.history.undo()
        expect(everything(t)).toBe(before)
        expect(t.history.canUndo()).toBe(false)
        t.history.redo()
        expect(everything(t)).toBe(after)
      })

      await it(`lets the ${hand} move the view beside it`, async () => {
        const t = await openHamlet()
        tap(t, 1, 3, hand)
        t.drag(hand, [7, 7], [9, 8])
        expect([house(t), t.panned()]).toStrictEqual([HOME, true])
      })
    }

    await it('goes with Shift and the arrows', async () => {
      const t = await openHamlet()
      t.goTo(1, 3)
      t.key({ kind: 'press' })
      for (let i = 0; i < 3; i++) t.step(1, 0, true)
      t.key({ kind: 'let-go' })
      expect(house(t)).toBe('4,1 foot 4,4')
      expect(t.cursor()).toBe('4,3')
    })

    await it('goes to the next tap after "Move", by the tile it was tapped at', async () => {
      const t = await openHamlet()
      tap(t, 1, 3, 'finger')
      ask(t, 'move')
      // The view may be moved in between.
      t.drag('finger', [7, 7], [7, 6])
      expect(house(t)).toBe(HOME)
      tap(t, 6, 7, 'finger')
      expect(house(t)).toBe('6,5 foot 6,8')
    })

    await it('stops at the edge of the map', async () => {
      const t = await openHamlet()
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [13, 9])
      expect(house(t)).toBe('11,6 foot 11,9')
    })

    await it('may move by one tile, over its own place', async () => {
      const t = await openHamlet()
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [2, 3])
      expect(house(t)).toBe('2,1 foot 2,4')
      expect(t.tiles('grass').filter((one) => one === '1,4:5').length).toBe(1)
    })

    await it('is where it was after Escape or a second finger, and nothing was sent', async () => {
      for (const giveUp of [(t: Rig) => t.putBack(), (t: Rig) => t.press('finger', 0, 9, 1)]) {
        const t = await openHamlet()
        const before = everything(t)
        tap(t, 1, 3, 'finger')
        t.press('finger', 1, 3)
        t.move('finger', 6, 5)
        expect(house(t)).toBe(' foot ')
        giveUp(t)
        t.move('finger', 7, 5)
        t.lift('finger', 7, 5)
        expect(everything(t)).toBe(before)
        expect(t.sent()).toBe(0)
      }
    })

    await it('says what makes room, and that goes away with the same step', async () => {
      const t = await openHamlet()
      const before = everything(t)
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [7, 3])
      expect(t.said).toStrictEqual(['marked', `room: ${BENCH}`])
      expect(t.tiles('walls')).toStrictEqual([])
      t.history.undo()
      expect(everything(t)).toBe(before)
    })

    await it('lets people step aside, and a chest stays', async () => {
      const t = await openHamlet((map) => {
        const walks = [{ type: 'movement', speed: 40 }]
        map.objectPlacements?.push(thing('anna', 8, 7, walks), thing('chest', 9, 7))
      })
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [7, 6])
      expect(house(t)).toBe('7,4 foot 7,7')
      const at = Object.fromEntries(t.things().map((one) => one.split(' ') as [string, string]))
      expect(at.chest).toBe('9,7')
      const [x, y] = at.anna.split(',').map(Number)
      expect(x < 7 || x > 9 || y < 4 || y > 7).toBe(true)
      t.history.undo()
      expect(t.things()).toStrictEqual(['door 2,4', 'anna 8,7', 'chest 9,7'])
    })

    await it('leaves what it was put down on, when it is moved on', async () => {
      const t = await openHamlet((map) => void map.objectPlacements?.push(thing('table', 8, 7)))
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [7, 6])
      t.drag('mouse', [7, 6], [4, 4])
      expect([house(t), t.things().join()]).toStrictEqual(['4,2 foot 4,5', 'door 5,5,table 8,7'])
      // Whoever comes back to it later means all that is in it.
      t.history.undo()
      tap(t, 0, 0)
      tap(t, 7, 6)
      t.drag('mouse', [7, 6], [4, 4])
      expect(t.things().join()).toBe('door 5,5,table 5,5')
    })

    await it('takes its area along', async () => {
      const t = await openHamlet((map) => {
        map.zones = [{ id: 'bakery', name: 'Bakery', cells: [[4, 1, 3]] }]
      })
      let zones = ''
      t.events.on(EngineEvent.HOUSE_MOVED, () => {
        zones = t.zones()
      })
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [6, 5])
      expect(zones).toBe('bakery 6,6 to 8,6')
      t.history.undo()
      expect(t.zones()).toBe('bakery 1,4 to 3,4')
    })

    await it('stays where a part of it is on a locked layer, and says so', async () => {
      const t = await openHamlet((map) => void Object.assign(map.layers[2], { locked: true }))
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [7, 5])
      expect([house(t), t.said.join(), t.sent(), t.panned()]).toStrictEqual([HOME, 'marked,stays', 0, false])
    })

    await it('is no house to a tap while its roof is hidden', async () => {
      const t = await openHamlet((map) => void Object.assign(map.layers[2], { visible: false }))
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [7, 5])
      expect([house(t), frame(t), t.sent()]).toStrictEqual([HOME, 'none', 0])
    })
  })

  await describe('a picture of several tiles', async () => {
    /** A tree of 2x2 at 6,2: its crown is above the hero. An inn of 2x2 at 10,1, which is one picture, with its door at 11,2. */
    const openPark = () =>
      openHamlet((map, sheet) => {
        sheet.pieces = [
          { col: 3, row: 6, columns: 2, rows: 2, above: 1 },
          { col: 6, row: 6, columns: 2, rows: 2 },
        ]
        const tile = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: 'tiles', spriteId })
        map.layers[2].sprites?.push(tile(6, 2, 63), tile(7, 2, 64))
        map.layers[1].sprites?.push(tile(6, 3, 73), tile(7, 3, 74))
        map.layers[1].sprites?.push(...[66, 67, 76, 77].map((id, i) => tile(10 + (i % 2), 1 + Math.floor(i / 2), id)))
        const leads = [{ type: 'teleport', targetMapId: 'room', targetTileX: 1, targetTileY: 1 }]
        map.objectPlacements = [thing('inn door', 11, 2, leads), thing('anna', 5, 7, [{ type: 'movement' }])]
      })

    await it('is moved whole, a tree with its crown', async () => {
      const t = await openPark()
      tap(t, 7, 3)
      expect(frame(t)).toBe('6,2')
      t.drag('mouse', [7, 3], [7, 7])
      const at = (layer: string, ...ids: number[]) =>
        t.tiles(layer).filter((one) => ids.some((id) => one.endsWith(`:${id}`)))
      expect(at('roofs', 63, 64)).toStrictEqual(['6,6:63', '7,6:64'])
      expect(at('walls', 73, 74)).toStrictEqual(['6,7:73', '7,7:74'])
    })

    await it('has its door where a thing leads away, and nobody is sent before it', async () => {
      const t = await openPark()
      tap(t, 10, 2)
      // Over Anna, who would step down to 5,8 if it were not before the door.
      t.drag('mouse', [10, 2], [4, 7])
      const at = Object.fromEntries(t.things().map((one) => one.split(/ (?=\d)/) as [string, string]))
      expect(at['inn door']).toBe('5,7')
      expect(['4,6', '5,6', '4,7', '5,7', '5,8'].includes(at.anna)).toBe(false)
    })
  })

  await describe('a house that makes room as a whole', async () => {
    await it('takes its light, its window, its door and its area along, in the same step', async () => {
      const t = await openShop()
      const before = [everything(t), t.zones()]
      tap(t, 1, 3)
      // Over its left column only.
      t.drag('mouse', [1, 3], [8, 4])
      expect(house(t)).toBe('8,2 foot 8,5')
      expect(t.tiles('walls').filter((one) => /:(66|67|76|77)$/.test(one))).toStrictEqual([])
      expect(ids(t)).toStrictEqual(['door', 'anna', 'chest', 'coin', 'lamp'])
      expect(t.things().includes('anna 11,3')).toBe(true)
      expect(t.zones()).toBe('')
      const after = everything(t)
      t.history.undo()
      expect([everything(t).length, t.things().sort().join(), t.zones()]).toStrictEqual([
        before[0].length,
        ['door 2,4', 'light 11,2', 'window 10,2', 'shop door 11,3', 'anna 11,3', 'chest 11,3', 'coin 11,2', 'lamp 13,3']
          .sort()
          .join(),
        before[1],
      ])
      expect(t.history.canUndo()).toBe(false)
      t.history.redo()
      expect(everything(t)).toBe(after)
    })

    await it('leaves what the rest of the game needs, and names the doors that go', async () => {
      const t = await openShop()
      const doors: string[] = []
      t.events.on(EngineEvent.HOUSE_ROOM_WANTED, (wanted) => void doors.push(wanted.doors.map(({ id }) => id).join()))
      t.events.on(EngineEvent.NEEDED_THINGS_WANTED, ({ use }) => use(new Set(['light'])))
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [8, 4])
      expect(doors.at(-1)).toBe('shop door')
      expect(ids(t).includes('light')).toBe(true)
      expect(ids(t).includes('window')).toBe(false)
    })

    await it('leaves everything where the house only stands beside it', async () => {
      const t = await openShop()
      tap(t, 1, 3)
      t.drag('mouse', [1, 3], [7, 4])
      expect(ids(t).length).toBe(8)
      expect(t.zones()).toBe('bakery 10,3 to 11,3')
    })
  })

  await describe('a marked house that is deleted', async () => {
    await it('goes with its light, its window, its door and its area, and the ground closes, in one step', async () => {
      const t = await openShop()
      const before = [everything(t), t.zones()]
      const gone: string[] = []
      t.events.on(EngineEvent.HOUSE_DELETED, ({ doors, house: { plan } }) => {
        gone.push(`${plan ? 'building' : 'picture'} ${doors.map(({ id }) => id)}`)
      })
      tap(t, 10, 3)
      expect(ask(t, 'delete')).toBe(true)
      expect(t.tiles('walls').filter((one) => /:(66|67|76|77)$/.test(one))).toStrictEqual([])
      expect(ids(t)).toStrictEqual(['door', 'anna', 'chest', 'coin', 'lamp'])
      expect([t.zones(), frame(t), gone.join()]).toStrictEqual(['', 'none', 'picture shop door'])
      const after = everything(t)
      t.history.undo()
      expect([everything(t).length, t.zones()]).toStrictEqual([before[0].length, before[1]])
      expect(t.history.canUndo()).toBe(false)
      t.history.redo()
      expect(everything(t)).toBe(after)
    })

    await it('leaves grass where its walls were', async () => {
      const t = await openHamlet()
      tap(t, 1, 3)
      ask(t, 'delete')
      expect(house(t)).toBe(' foot ')
      expect(t.tiles('grass').filter((one) => one.endsWith(`:${GRASS}`)).length).toBe(140)
    })

    await it('leaves what the rest of the game needs', async () => {
      const t = await openShop()
      t.events.on(EngineEvent.NEEDED_THINGS_WANTED, ({ use }) => use(new Set(['light'])))
      tap(t, 10, 3)
      ask(t, 'delete')
      expect(ids(t)).toStrictEqual(['door', 'light', 'anna', 'chest', 'coin', 'lamp'])
    })

    await it('stays with a part on a locked layer, and nothing happens where none is marked', async () => {
      const t = await openHamlet((map) => Object.assign(map.layers[2], { locked: true }))
      expect(ask(t, 'delete')).toBe(false)
      tap(t, 1, 3)
      expect([ask(t, 'delete'), ask(t, 'copy')]).toStrictEqual([false, false])
      expect([house(t), t.said.at(-1), t.sent()]).toStrictEqual([HOME, 'stays', 0])
    })
  })

  await describe('a marked house that is copied', async () => {
    const parts = (t: Rig) =>
      t
        .things()
        .filter(
          (one) =>
            !['door', 'light', 'window', 'shop door', 'anna', 'chest', 'coin', 'lamp'].some((id) =>
              one.startsWith(`${id} `),
            ),
        )

    await it('stands twice, with light, window, door and area, and without people and items, in one step', async () => {
      const t = await openShop()
      const before = [everything(t), t.zones()]
      const copied: string[] = []
      t.events.on(EngineEvent.HOUSE_COPIED, ({ things }) => {
        copied.push(...things.map(({ inline, tileX, tileY }) => `${inline?.name} ${tileX},${tileY}`))
      })
      tap(t, 10, 3)
      expect(ask(t, 'copy')).toBe(true)
      expect(t.sent()).toBe(0)
      tap(t, 6, 7)
      const walls = t.tiles('walls').filter((one) => /:(66|67|76|77)$/.test(one))
      expect(walls.sort()).toStrictEqual(
        ['10,2:66', '11,2:67', '10,3:76', '11,3:77', '6,6:66', '7,6:67', '6,7:76', '7,7:77'].sort(),
      )
      expect(copied.sort()).toStrictEqual(['light 7,6', 'shop door 7,7', 'window 6,6'])
      expect([ids(t).slice(0, 8).join(), parts(t).length]).toStrictEqual([
        'door,light,window,shop door,anna,chest,coin,lamp',
        3,
      ])
      expect(new Set(ids(t)).size).toBe(11)
      expect(t.zones()).toBe('bakery 10,3 to 11,3,bakery-2 6,7 to 7,7')
      expect(frame(t)).toBe('6,6')
      expect(t.ways).toStrictEqual([])
      const after = everything(t)
      t.history.undo()
      expect([everything(t), t.zones()]).toStrictEqual(before)
      expect(t.history.canUndo()).toBe(false)
      t.history.redo()
      expect(everything(t)).toBe(after)
    })

    await it('is one copy: the next tap marks again, and the first stays where it is', async () => {
      const t = await openHamlet()
      tap(t, 1, 3)
      ask(t, 'copy')
      tap(t, 9, 7)
      tap(t, 6, 7)
      expect(house(t)).toBe('1,1,9,5 foot 1,4,9,8')
      expect(frame(t)).toBe('none')
    })

    await it('hangs on the mouse meanwhile, and Delete lets go of it', async () => {
      const t = await openHamlet()
      const before = everything(t)
      tap(t, 1, 3)
      ask(t, 'copy')
      t.move('mouse', 9, 7)
      expect(frame(t)).toBe('9,5')
      expect(everything(t)).toBe(before)
      ask(t, 'delete')
      expect([frame(t), everything(t), t.sent()]).toStrictEqual(['1,1', before, 0])
      tap(t, 9, 7)
      expect(everything(t)).toBe(before)
    })

    await it('does nothing to the first one while the pointer is still on it, nor by a tap there', async () => {
      const t = await openHamlet()
      const before = everything(t)
      let asked = 0
      t.events.on(EngineEvent.HOUSE_ROOM_WANTED, () => (asked += 1))
      tap(t, 1, 3)
      ask(t, 'copy')
      t.move('mouse', 1, 3)
      expect(asked).toBe(0)
      t.move('mouse', 9, 7)
      t.move('mouse', 1, 3)
      expect([frame(t), asked]).toStrictEqual(['1,1', 1])
      tap(t, 1, 3)
      expect([everything(t), t.sent(), frame(t)]).toStrictEqual([before, 0, '1,1'])
    })

    await it('may be a move after all', async () => {
      const t = await openHamlet()
      tap(t, 1, 3)
      ask(t, 'copy')
      t.move('mouse', 6, 7)
      ask(t, 'move')
      tap(t, 9, 7)
      expect(house(t)).toBe('9,5 foot 9,8')
    })

    await it('makes room like a move', async () => {
      const t = await openShop()
      tap(t, 1, 3)
      ask(t, 'copy')
      tap(t, 9, 4)
      expect(ids(t).filter((id) => ['light', 'window', 'shop door'].includes(id))).toStrictEqual([])
      expect(t.zones()).toBe('')
    })

    await it('stays with a part on a locked layer', async () => {
      const t = await openHamlet((map) => Object.assign(map.layers[2], { locked: true }))
      tap(t, 1, 3)
      ask(t, 'copy')
      tap(t, 9, 7)
      expect([house(t), t.said.includes('stays')]).toStrictEqual([HOME, true])
    })
  })

  await describe('the place a house is held over', async () => {
    const look = (t: Rig, x: number, y: number, things: readonly string[] = []) => {
      const { mapResource, entityLibrary } = t.scene as unknown as MapScene
      const { piece } = buildingStamp({ plan: HOUSE, spriteSetId: 'tiles' })
      const stamp = { columns: 3, rows: 4, spriteIds: [], piece, doorway: { x: 1, y: 3 } }
      return lookAtPlace(mapResource, entityLibrary ?? [], { stamp, origin: { x, y } }, new Set(things))
    }

    await it('says what is missed, what would be in its walls, and where one comes out', async () => {
      const t = await openHamlet((map) => {
        map.objectPlacements = [thing('sign', 7, 3), thing('behind', 7, 2), thing('ann', 8, 3, [{ type: 'movement' }])]
        map.objectPlacements.push({ ...thing('garland', 9, 3), layerId: 'roofs' })
      })
      const place = look(t, 7, 2)
      expect(place.gone.map(({ x, y, sprite }) => `${x},${y}:${sprite.spriteId}`)).toStrictEqual([`8,4:${BENCH}`])
      expect(place.walledIn).toStrictEqual([{ x: 7, y: 3 }])
      expect(place.exit).toStrictEqual({ x: 8, y: 6, isFree: true, isInward: false })
      expect(look(t, 7, 2, ['sign']).walledIn).toStrictEqual([])
    })

    await it('says that nobody gets out where a wall or the edge of the map is', async () => {
      const t = await openHamlet()
      expect(look(t, 7, 0).exit?.isFree).toBe(false)
      expect(look(t, 7, 6).exit?.isFree).toBe(false)
      expect(look(t, 9, 0).exit?.isFree).toBe(true)
    })
  })

  await describe('whoever acts while a house is held', async () => {
    await it('waits as a whole in the run of friends where it has an area of its own', async () => {
      for (const isArea of [true, false]) {
        const t = await openHamlet((map) => {
          if (isArea) map.zones = [{ id: 'bakery', name: 'Bakery', cells: [[4, 1, 3]] }]
        })
        const before = everything(t)
        t.session.activeTool = 'select'
        SessionState.set(t.scene, new RuntimeModeComponent())
        const friend = { playerId: 'tom', source: { kind: 'line', lineId: 'l' } } as unknown as Seat
        seatPlayers(t.scene.engine, [{ playerId: 'p1', source: { kind: 'keyboard', part: 'whole' } }, friend], 'p1')
        tap(t, 1, 3)
        t.drag('mouse', [1, 3], [7, 5])
        expect([t.said.includes('waits'), everything(t) === before]).toStrictEqual([isArea, isArea])
      }
    })

    /** The bench under a friend's brush, or a wall of the house. */
    const paint = (x: number, y: number, spriteId: number, before: number[]) =>
      new PaintCellsCommand({
        layerId: 'grass',
        cells: [
          {
            ...{ tileX: x, tileY: y, sprites: [{ spriteSetId: 'tiles', spriteId }] },
            previousSprites: before.map((id) => ({ spriteSetId: 'tiles', spriteId: id })),
          },
        ],
      })

    await it('saves the house where it stood, and it goes on with the next move', async () => {
      const t = await openHamlet()
      tap(t, 1, 3)
      t.press('mouse', 1, 3)
      t.move('mouse', 6, 5)
      t.history.finishStroke(true)
      expect(house(t)).toBe(HOME)
      t.move('mouse', 7, 5)
      t.lift('mouse', 7, 5)
      expect(house(t)).toBe('7,3 foot 7,6')
    })

    await it('undoes the step before, and the drag is over', async () => {
      const t = await openHamlet()
      t.history.execute(paint(12, 8, 7, [GRASS]))
      tap(t, 1, 3)
      t.press('mouse', 1, 3)
      t.move('mouse', 6, 5)
      t.history.undo()
      t.move('mouse', 7, 5)
      t.lift('mouse', 7, 5)
      expect([house(t), t.tiles('grass').includes('12,8:5')]).toStrictEqual([HOME, true])
    })

    await it('leaves it in the hand where a friend works elsewhere', async () => {
      const t = await openHamlet()
      tap(t, 1, 3)
      t.press('mouse', 1, 3)
      t.move('mouse', 6, 5)
      t.history.applyRemote({ command: paint(12, 8, 7, [GRASS]), direction: 'apply' })
      t.lift('mouse', 6, 5)
      expect([house(t), t.tiles('grass').includes('12,8:7')]).toStrictEqual(['6,3 foot 6,6', true])
      t.history.undo()
      expect([house(t), t.tiles('grass').includes('12,8:7')]).toStrictEqual([HOME, true])
    })

    await it('takes it out of the hand where a friend changes the house or its door', async () => {
      const door = thing('door', 2, 4)
      for (const command of [
        paint(1, 3, 60, [GRASS, 40]),
        new PlaceObjectCommand({ placement: { ...door, tileX: 3 }, replaced: door }),
      ]) {
        const t = await openHamlet()
        tap(t, 3, 3)
        t.press('mouse', 3, 3)
        t.move('mouse', 6, 5)
        t.history.applyRemote({ command, direction: 'apply' })
        t.move('mouse', 8, 5)
        t.lift('mouse', 8, 5)
        expect([house(t), frame(t), t.sent()]).toStrictEqual([HOME, 'none', 0])
      }
    })
  })
}
