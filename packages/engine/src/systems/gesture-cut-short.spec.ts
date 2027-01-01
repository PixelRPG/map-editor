/** What becomes of a gesture on the map when a run, another tool, the keys or a second finger come in between. */

import { describe, expect, it } from '@gjsify/unit'

import { PlaceObjectCommand } from '../commands/index.ts'
import type { WayDraft } from '../components/pending-way.component.ts'
import { buildingStamp } from '../resource/building.ts'
import { HOUSE } from '../resource/building.test-data.ts'
import type { MapData } from '../types/data/index.ts'
import { DOM_AVAILABLE, openMap } from './map-by-hand.fixture.ts'

type Rig = Awaited<ReturnType<typeof openMap>>

const tap = (t: Rig, hand: 'mouse' | 'finger' | 'right', x: number, y: number) => {
  t.press(hand, x, y)
  t.lift(hand, x, y)
}
const isFramed = (t: Rig) => t.framed().graphics.isVisible
const hasGhost = (t: Rig) => t.ghost().graphics.isVisible

/** A house that was just built, with the corner it can be pulled by once more. */
async function openHouse(): Promise<Rig> {
  const t = await openMap('pencil', (map: MapData, sheet) => {
    Object.assign(map, { columns: 12, rows: 10, objectPlacements: [] })
    map.layers.push({ id: 'roofs', name: 'Roofs', visible: true, plane: 'overlay', sprites: [] })
    sheet.sprites = Array.from({ length: 80 }, (_, id) => ({ id, col: id % 10, row: Math.floor(id / 10) }))
  })
  t.session.activeStamp = buildingStamp({ plan: HOUSE, spriteSetId: 'tiles', doorId: 'door' })
  t.drag('mouse', [2, 1], [5, 5])
  return t
}

export default async () => {
  await describe('a run that begins', async () => {
    await it('ends a frame, and the release takes nothing', async () => {
      const t = await openMap('eyedropper')
      t.press('mouse', 2, 2)
      t.move('mouse', 1, 1)
      t.run(true)
      expect(isFramed(t)).toBe(false)
      t.lift('mouse', 1, 1)
      expect(t.heard).toStrictEqual([])
    })

    await it('ends the pull at an edge of the map, which stays as it was', async () => {
      const t = await openMap('pencil')
      t.press('mouse', 8, 1.5)
      t.move('mouse', 11, 1.5)
      t.run(true)
      expect(isFramed(t)).toBe(false)
      t.lift('mouse', 11, 1.5)
      expect(t.heard).toStrictEqual([])
    })

    await it('puts a dragged thing back', async () => {
      if (!DOM_AVAILABLE) return
      const t = await openMap('select')
      t.press('mouse', 4, 1)
      t.move('mouse', 6, 3)
      t.run(true)
      expect([t.thingGhost(), t.grip()]).toStrictEqual([null, 'none'])
      t.lift('mouse', 6, 3)
      expect([t.things(), t.sent()]).toStrictEqual([['sign 4,1'], 0])
    })

    await it('takes the corner off a house', async () => {
      if (!DOM_AVAILABLE) return
      const t = await openHouse()
      expect(isFramed(t)).toBe(true)
      t.run(true)
      expect(isFramed(t)).toBe(false)
    })

    await it('takes the ghost, the open hand and the cursor of the keys off the map', async () => {
      const t = await openMap('pencil')
      t.move('mouse', 5, 2)
      expect(hasGhost(t)).toBe(true)
      t.run(true)
      expect(hasGhost(t)).toBe(false)
      const edge = await openMap('pencil')
      edge.move('mouse', 8, 1.5)
      expect(edge.grip()).toBe('open')
      edge.run(true)
      expect(edge.grip()).toBe('none')
      const keys = await openMap('pencil')
      keys.goTo(3, 2)
      keys.run(true)
      expect(keys.cursor()).toBe(null)
    })

    await it('brings the ghost back below a mouse that lies still, once it is over', async () => {
      const t = await openMap('pencil')
      t.move('mouse', 5, 2)
      t.run(true)
      t.run(false)
      expect(hasGhost(t)).toBe(true)
    })

    await it('leaves no tap, no menu and no hold to the tools', async () => {
      const t = await openMap('pencil')
      t.run(true)
      tap(t, 'mouse', 5, 2)
      tap(t, 'right', 4, 1)
      tap(t, 'right', 1, 1)
      t.hold(1, 1)
      expect(isFramed(t)).toBe(false)
      t.lift('finger', 1, 1)
      expect([t.sent(), t.heard, t.ground]).toStrictEqual([0, [], []])
    })
  })

  await describe('another tool', async () => {
    await it('ends the pull at an edge of the map', async () => {
      const t = await openMap('pencil')
      t.press('mouse', 8, 1.5)
      t.move('mouse', 11, 1.5)
      t.session.activeTool = 'fill'
      t.lift('mouse', 11, 1.5)
      expect(t.heard).toStrictEqual([])
    })

    await it('ends nothing when it is the one that was taken already', async () => {
      const t = await openMap('pencil')
      t.press('mouse', 8, 1.5)
      t.move('mouse', 11, 1.5)
      t.session.activeTool = 'pencil'
      t.lift('mouse', 11, 1.5)
      expect(t.heard).toStrictEqual(['right 3'])
    })

    await it('leaves a thing chosen unless it lays tiles', async () => {
      const chosenWith = async (tool: 'eraser' | 'pencil' | 'fill') => {
        const t = await openMap('eyedropper')
        t.session.selectedPlacements = ['sign']
        t.session.activeTool = tool
        return t.session.selectedPlacements
      }
      expect(await chosenWith('eraser')).toStrictEqual(['sign'])
      expect(await chosenWith('pencil')).toStrictEqual([])
      expect(await chosenWith('fill')).toStrictEqual([])
    })

    await it('shows at once what a click would do now', async () => {
      const t = await openMap('eraser')
      t.move('mouse', 5, 2)
      expect(hasGhost(t)).toBe(false)
      t.session.activeTool = 'pencil'
      expect(hasGhost(t)).toBe(true)
    })

    await it('opens the hand at once over a thing that can be dragged now', async () => {
      if (!DOM_AVAILABLE) return
      const t = await openMap('eraser')
      t.move('mouse', 4, 1)
      expect(t.grip()).toBe('none')
      t.session.activeTool = 'select'
      expect(t.grip()).toBe('open')
    })

    await it('shows it where the keys are once they took over from the mouse', async () => {
      const t = await openMap('eraser')
      t.move('mouse', 5, 2)
      t.goTo(2, 3)
      t.session.activeTool = 'pencil'
      expect([t.ghost().pos.x / 16, t.ghost().pos.y / 16]).toStrictEqual([2, 3])
    })
  })

  await describe('a finger', async () => {
    await it('leaves no ghost where it lifted, also when another tool is taken then', async () => {
      const t = await openMap('pencil')
      t.drag('finger', [5, 2], [6, 2])
      expect(hasGhost(t)).toBe(false)
      t.session.activeTool = 'eraser'
      t.session.activeTool = 'pencil'
      expect(hasGhost(t)).toBe(false)
    })

    await it('takes its ghost along as soon as a second one lands', async () => {
      const t = await openMap('pencil')
      t.press('finger', 5, 2)
      t.move('finger', 6, 2)
      expect(hasGhost(t)).toBe(true)
      t.press('finger', 1, 1, 1)
      expect([hasGhost(t), t.sent()]).toStrictEqual([false, 0])
    })

    await it('lets go of the edge of the map for a second one, and the next drag moves the view', async () => {
      const t = await openMap('eyedropper')
      t.press('finger', 8, 1.5)
      t.move('finger', 11, 1.5)
      t.press('finger', 1, 1, 1)
      expect(isFramed(t)).toBe(false)
      t.lift('finger', 1, 1, 1)
      t.lift('finger', 11, 1.5)
      t.drag('finger', [1, 1], [4, 1])
      expect(t.heard).toStrictEqual([])
    })
  })

  await describe('something else on the map', async () => {
    await it('takes the corner off a house once it is a step', async () => {
      if (!DOM_AVAILABLE) return
      const t = await openHouse()
      const placement = { id: 'sign', layerId: 'grass', tileX: 9, tileY: 8, defId: 'sign' }
      t.history.execute(new PlaceObjectCommand({ placement }))
      expect(isFramed(t)).toBe(false)
    })

    await it('opens no menu while a tap is asked for', async () => {
      const t = await openMap('select')
      t.session.pendingStops = 'sign'
      tap(t, 'right', 4, 1)
      tap(t, 'right', 1, 1)
      expect([t.heard, t.ground]).toStrictEqual([[], []])
    })

    await it('takes the ghost away at once when a tap is asked for, and brings it back', async () => {
      const t = await openMap('pencil')
      t.move('mouse', 5, 2)
      t.session.pendingStops = 'sign'
      expect(hasGhost(t)).toBe(false)
      t.session.pendingStops = null
      expect(hasGhost(t)).toBe(true)
      t.session.pendingWay = { askId: 'way', preview: { steps: [] }, start: null, before: [] } as unknown as WayDraft
      expect(hasGhost(t)).toBe(false)
      t.session.pendingWay = null
      expect(hasGhost(t)).toBe(true)
    })
  })
}
