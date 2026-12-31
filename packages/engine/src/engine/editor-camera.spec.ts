// First: a camera alone would begin the circle of commands and components at the wrong end.
import '../engine.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Engine as ExcaliburEngine, Vector, vec } from 'excalibur'
import type { MapScene } from '../scenes/map.scene.ts'
import { EditorCamera } from './editor-camera.ts'

/** A map of 40 × 40 tiles, seen through a window of 10 × 10, looking at its middle. */
function rig(tileX: number, tileY: number, isWorldAlive = false) {
  const moves: { x: number; y: number }[] = []
  const camera = {
    zoom: 1,
    pos: new Vector(320, 320),
    move: async (to: Vector) => void moves.push({ x: to.x, y: to.y }),
  }
  const thing = { id: 'lost', layerId: 'l', tileX, tileY, defId: 'd' }
  const mapData = { tileWidth: 16, tileHeight: 16, columns: 40, rows: 40, objectPlacements: [thing] }
  const engine = { screen: { resolution: { width: 160, height: 160 } } }
  const world = { entityManager: { entities: [] } }
  const scene = { engine, camera, mapResource: { mapData }, actors: [], entities: [], world }
  const editor = new EditorCamera(
    engine as unknown as ExcaliburEngine,
    () => scene as unknown as MapScene,
    () => isWorldAlive,
  )
  const moveTo = (x: number, y: number) => {
    camera.pos = new Vector(x, y)
  }
  return { editor, moves, moveTo, at: () => ({ x: camera.pos.x, y: camera.pos.y }), zoom: () => camera.zoom }
}

/** The zoom and the place a map of so many tiles opens with, in a window with 70 pixels of buttons on top. */
function opened(columns: number, rows: number, width: number, height: number) {
  const camera = { pos: vec(0, 0), zoom: 1 }
  const mapData = {
    columns,
    rows,
    tileWidth: 16,
    tileHeight: 16,
    objectPlacements: [{ id: 'hero', tileX: 1, tileY: 1 }],
  }
  const scene = { camera, mapResource: { mapData } } as unknown as MapScene
  const view = { screen: { resolution: { width, height } } } as unknown as ConstructorParameters<typeof EditorCamera>[0]
  const editor = new EditorCamera(view, () => scene)
  editor.setInset({ top: 70 })
  editor.openAt('hero')
  return { zoom: camera.zoom, x: camera.pos.x, y: camera.pos.y }
}

export default async () => {
  await describe('the camera that goes to a thing', async () => {
    await it('stays where it is when one sees it already', async () => {
      const { editor, moves, at } = rig(17, 22)
      expect(editor.goTo('lost', false)).toBe(true)
      expect([moves, at()]).toStrictEqual([[], { x: 320, y: 320 }])
    })

    await it('shows nothing beside the map for a thing in its corner', async () => {
      const { editor, moves } = rig(0, 39)
      editor.goTo('lost', false)
      expect(moves).toStrictEqual([{ x: 80, y: 560 }])
    })

    await it('is there at once where less motion is wanted', async () => {
      const { editor, moves, at } = rig(30, 20)
      editor.goTo('lost', true)
      expect([moves, at()]).toStrictEqual([[], { x: 488, y: 328 }])
    })

    await it('knows a thing that is not there', async () => {
      expect(rig(1, 1).editor.goTo('other', false)).toBe(false)
    })
  })

  await describe('a map that opens at a spot', async () => {
    const middle = { x: 80, y: 80 }

    await it('has it where it was in the window, as large as asked', async () => {
      const { editor, at, zoom } = rig(1, 1)
      expect(editor.openAtSpot({ x: 200, y: 360, zoom: 2, at: { x: 100, y: 20 } }, false)).toBe(true)
      expect([at(), zoom()]).toStrictEqual([{ x: 190, y: 390 }, 2])
      editor.beforeFrame(500)
      expect(at()).toStrictEqual({ x: 190, y: 390 })
      editor.openAtSpot({ x: 320, y: 320, zoom: 99, at: middle }, false)
      expect(zoom()).toBe(8)
    })

    await it('glides away from what lies beside the map, or is there at once', async () => {
      const { editor, at } = rig(1, 1)
      const edge = { x: 0, y: 640, zoom: 1, at: middle }
      editor.openAtSpot(edge, false)
      editor.beforeFrame(50)
      const { x, y } = at()
      expect([x > 0 && x < 80, y > 560 && y < 640]).toStrictEqual([true, true])
      editor.beforeFrame(150)
      expect(at()).toStrictEqual({ x: 80, y: 560 })
      editor.openAtSpot(edge, true)
      expect(at()).toStrictEqual({ x: 80, y: 560 })
    })

    await it('lies still for as long as another page fades away over it', async () => {
      const { editor, at } = rig(1, 1)
      let covers = true
      editor.openAtSpot({ x: 0, y: 640, zoom: 1, at: middle }, false, () => covers)
      for (let frame = 0; frame < 5; frame += 1) editor.beforeFrame(200)
      expect(at()).toStrictEqual({ x: 0, y: 640 })
      covers = false
      editor.beforeFrame(50)
      expect(at().x > 0 && at().x < 80).toBe(true)
      editor.beforeFrame(150)
      expect(at()).toStrictEqual({ x: 80, y: 560 })
    })

    await it('stays there without a glide as long as nobody sees it', async () => {
      const { editor, at } = rig(1, 1)
      expect(editor.lookAtSpot({ x: 0, y: 640, zoom: 1, at: middle })).toBe(true)
      expect(at()).toStrictEqual({ x: 0, y: 640 })
    })

    await it('stops gliding for whoever moves the map', async () => {
      const { editor, at, moveTo } = rig(1, 1)
      for (const isCovered of [false, true]) {
        let covers = isCovered
        editor.openAtSpot({ x: 0, y: 640, zoom: 1, at: middle }, false, () => covers)
        editor.beforeFrame(50)
        moveTo(300, 200)
        covers = false
        editor.beforeFrame(50)
        editor.beforeFrame(50)
        expect(at()).toStrictEqual({ x: 300, y: 200 })
      }
    })
  })

  await describe('the way out of a map by zooming', async () => {
    /** The map is 640 px wide and high, the window 160: all of it is seen at a quarter of its size. */
    const withWayOut = (isFree = true) => {
      const all = rig(1, 1)
      const came: string[] = []
      all.editor.setWayOut({ mayLeave: () => isFree, came: (at) => void came.push(at) })
      return { ...all, came }
    }

    await it('begins where all of the map is seen, beside what the host covers', async () => {
      const { editor } = withWayOut()
      expect(editor.borderOut()).toBe(0.25)
      editor.setInset({ top: 32 })
      expect(editor.borderOut()).toBe(0.2)
      expect(withWayOut(false).editor.borderOut()).toBe(null)
      expect(rig(1, 1).editor.borderOut()).toBe(null)
    })

    await it('is not there while the world is alive, and the zoom ends as on a map without one', async () => {
      const { editor, zoom } = rig(1, 1, true)
      const came: string[] = []
      editor.setWayOut({ mayLeave: () => true, came: (at) => void came.push(at) })
      const plain = rig(1, 1)
      expect(editor.borderOut()).toBe(null)
      for (let turn = 0; turn < 30; turn += 1) for (const one of [editor, plain.editor]) one.stepZoom(-1, false)
      expect([zoom() === plain.zoom(), zoom() < 0.25, came]).toStrictEqual([true, true, []])
      expect(editor.byWheel(0.26, -1)).toBe(plain.editor.byWheel(0.26, -1))
    })

    await it('stops the wheel there, and swallows what is left of the turn that led in', async () => {
      const { editor, came } = withWayOut()
      expect(editor.byWheel(0.26, -1)).toBe(0.25)
      expect(editor.byWheel(0.25, -1)).toBe(0.25)
      expect(came).toStrictEqual(['reached'])
      editor.swallowWheel()
      expect(editor.byWheel(2, 1)).toBe(2)
      expect(editor.byWheel(2, -1)).toBe(1)
    })

    await it('listens to the wheel again once the map is seen and the wheel lay still', async () => {
      const { editor } = withWayOut()
      editor.swallowWheel()
      // Longer than a wheel has to lie still, which counts only from the first picture on.
      await new Promise((resolve) => setTimeout(resolve, 260))
      expect(editor.byWheel(2, 1)).toBe(2)
      editor.beforeFrame(16)
      editor.beforeFrame(16)
      await new Promise((resolve) => setTimeout(resolve, 260))
      expect(editor.byWheel(2, 1)).toBe(3)
    })

    await it('takes one press to get there and the next to leave, by the steps of the wheel', async () => {
      const { editor, zoom, at, came } = withWayOut()
      editor.stepZoom(1, false)
      expect([zoom(), at()]).toStrictEqual([2, { x: 320, y: 320 }])
      for (let press = 0; press < 12; press += 1) editor.stepZoom(-1, true)
      expect([zoom(), came]).toStrictEqual([0.25, ['reached']])
      editor.stepZoom(-1, false)
      expect([zoom(), came]).toStrictEqual([0.25, ['reached', 'through']])
    })

    await it('leads nowhere without a page around the map', async () => {
      const { editor, zoom } = rig(1, 1)
      for (let press = 0; press < 30; press += 1) editor.stepZoom(-1, false)
      expect(zoom()).toBe(0.1)
    })
  })

  await describe('how large a map opens', async () => {
    await it('shows a small one as large as all of it fits, in whole steps, in the middle', async () => {
      expect(opened(24, 14, 1280, 800)).toStrictEqual({ zoom: 3, x: 192, y: 112 - 70 / 6 })
      expect(opened(24, 14, 900, 700).zoom).toBe(2)
    })

    await it('stops at four times, however large the window', async () => {
      expect(opened(8, 6, 2560, 1440).zoom).toBe(4)
    })

    await it('leaves a map its size that fits just so, or not at all', async () => {
      expect(opened(20, 14, 360, 640).zoom).toBe(1)
      expect(opened(120, 80, 1280, 800).zoom).toBe(1)
      expect(opened(120, 80, 0, 0).zoom).toBe(1)
    })
  })
}
