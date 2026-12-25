/**
 * The run camera driven the way excalibur drives it: `runStrategies` once per
 * frame, after the systems. The arithmetic has its own spec
 * (`utils/play-camera.spec.ts`); this one is about WHO decides the frame.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, type Engine, Scene } from 'excalibur'

import { CameraFocusComponent } from '../components/camera-focus.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { PlayCameraStrategy } from './play-camera.strategy.ts'

const TILE = 16
/** 40 x 30 tiles, seen through 10 x 10 of them: the camera may stand on 80..560 / 80..400. */
const SIZE = { width: 640, height: 480 }

function rig(reducedMotion = false) {
  const view = { drawWidth: 160, drawHeight: 160 }
  const reduced = { value: reducedMotion }
  const scene = new Scene()
  const hero = new Actor({ x: 320, y: 240, width: TILE, height: TILE })
  const map = { id: 'here', area: SIZE, tile: { width: TILE, height: TILE } }
  scene.camera.addStrategy(new PlayCameraStrategy(hero, scene, map, () => reduced.value))
  const frame = (elapsedMs = 0) => {
    scene.camera.runStrategies(view as unknown as Engine, elapsedMs)
    return { x: scene.camera.pos.x, y: scene.camera.pos.y }
  }
  const look = (tileX: number, tileY: number, easeMs = 0, mapId = 'here') =>
    SessionState.set(scene, new CameraFocusComponent(mapId, tileX, tileY, easeMs))
  const release = () => SessionState.unset(scene, CameraFocusComponent)
  frame()
  return { scene, hero, view, reduced, frame, look, release }
}

export default async () => {
  await describe('PlayCameraStrategy — the follow', async () => {
    await it('stands on the hero and moves with them', async () => {
      const { hero, frame } = rig()
      expect(frame()).toStrictEqual({ x: 320, y: 240 })
      hero.pos.x = 330
      expect(frame()).toStrictEqual({ x: 330, y: 240 })
    })

    await it('stops at the edge of the map', async () => {
      const { hero, frame } = rig()
      hero.pos.x = 4
      hero.pos.y = 479
      expect(frame()).toStrictEqual({ x: 80, y: 400 })
    })
  })

  await describe('PlayCameraStrategy — a focus', async () => {
    await it('jumps to the middle of the tile without an ease, whatever the hero does', async () => {
      const { hero, frame, look } = rig()
      look(10, 10)
      expect(frame()).toStrictEqual({ x: 168, y: 168 })
      hero.pos.x = 400
      expect(frame(16)).toStrictEqual({ x: 168, y: 168 })
    })

    await it('eases from where the camera is, slow at both ends, and then holds', async () => {
      const { frame, look } = rig()
      look(10, 15, 400) // (168, 248)
      expect(frame(16)).toStrictEqual({ x: 320, y: 240 }) // the frame that set it
      const quarter = frame(100).x
      expect(Math.abs(quarter - (320 - 152 * 0.15625)) < 1e-9).toBe(true)
      expect(frame(100)).toStrictEqual({ x: 244, y: 244 }) // half the time, half the way
      expect(frame(200)).toStrictEqual({ x: 168, y: 248 })
      expect(frame(500)).toStrictEqual({ x: 168, y: 248 })
    })

    await it('never shows the void, and eases to the clamped place rather than past it', async () => {
      const { frame, look } = rig()
      look(0, 15, 400) // the tile is at x = 8, the camera can only reach 80
      frame()
      expect(frame(200).x).toBe(200) // half way from 320 to 80, not to 8
      expect(frame(200).x).toBe(80)
    })

    await it('stays inside the map when the view grows during the ease', async () => {
      const { frame, look, view } = rig()
      look(39, 15, 400)
      frame()
      frame(300)
      view.drawWidth = 1000
      expect(frame(16).x).toBe(320) // wider than the map: centred
    })

    await it('is a jump with reduced motion, also when that is switched on half way', async () => {
      const still = rig(true)
      still.look(10, 10, 400)
      expect(still.frame()).toStrictEqual({ x: 168, y: 168 })

      const moving = rig()
      moving.look(10, 10, 400)
      moving.frame()
      moving.frame(100)
      moving.reduced.value = true
      expect(moving.frame(16)).toStrictEqual({ x: 168, y: 168 })
    })

    await it('hands the camera back in the frame it is removed, half way through an ease too', async () => {
      const { hero, frame, look, release } = rig()
      look(10, 10, 400)
      frame()
      frame(200)
      hero.pos.x = 350
      release()
      expect(frame(16)).toStrictEqual({ x: 350, y: 240 })
    })

    await it('takes a second focus from where the camera is, not from the hero', async () => {
      const { frame, look } = rig()
      look(10, 10)
      frame()
      look(20, 10, 400) // (328, 168)
      expect(frame(16)).toStrictEqual({ x: 168, y: 168 })
      expect(frame(200)).toStrictEqual({ x: 248, y: 168 })
    })

    await it('eases back to a walking hero when the focus names no tile', async () => {
      const { scene, hero, frame, look } = rig()
      look(10, 10)
      frame()
      SessionState.set(scene, new CameraFocusComponent('here', null, null, 400))
      expect(frame(16)).toStrictEqual({ x: 168, y: 168 })
      hero.pos.x = 360
      expect(frame(200)).toStrictEqual({ x: 264, y: 204 }) // half way to where the hero is now
      expect(frame(200)).toStrictEqual({ x: 360, y: 240 })
      hero.pos.x = 370
      expect(frame(16)).toStrictEqual({ x: 370, y: 240 }) // and follows from there
    })

    await it('ignores a focus on another map', async () => {
      const { frame, look } = rig()
      look(10, 10, 0, 'elsewhere')
      expect(frame()).toStrictEqual({ x: 320, y: 240 })
    })
  })
}
