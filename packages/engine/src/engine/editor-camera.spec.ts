// First: a camera alone would begin the circle of commands and components at the wrong end.
import '../engine.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type EventEmitter, vec } from 'excalibur'
import type { MapScene } from '../scenes/map.scene.ts'
import type { EngineEventMap } from '../types/index.ts'
import { EditorCamera } from './editor-camera.ts'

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
  const editor = new EditorCamera(view, () => scene, {} as EventEmitter<EngineEventMap>)
  editor.setInset({ top: 70 })
  editor.openAt('hero')
  return { zoom: camera.zoom, x: camera.pos.x, y: camera.pos.y }
}

export default async () => {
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
