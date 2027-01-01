/** Somebody builds while a friend plays on: the map is theirs to drag and to zoom, whatever goes on in the run. */

import { describe, expect, it } from '@gjsify/unit'
import { PointerType } from 'excalibur'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { openMenu } from '../services/menu-state.ts'
import { isRunPaused, pauseRun } from '../services/run-pause.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { buildWithFriend, MIDDLE } from './hands-on-the-map.fixture.ts'

const RIGHT = { moveX: 1, moveY: 0 }
const ALONG = [
  [40, 24],
  [40, 24],
]

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the map while somebody builds and a friend plays', async () => {
    await it('goes along with the mouse and with a finger, and stays there', async () => {
      const { rig, drag } = await buildWithFriend()
      rig.guest.wish = RIGHT
      expect(await drag(PointerType.Mouse)).toStrictEqual(ALONG)
      expect(await drag(PointerType.Touch)).toStrictEqual(ALONG)
    })

    await it('comes nearer with the wheel, and stays so', async () => {
      const { rig, hand, view } = await buildWithFriend()
      const before = view()
      hand.wheel([120, 40], 1)
      const after = view()
      expect(after.zoom).toBeGreaterThan(before.zoom)
      // What lies under the wheel stays there, so the middle goes that way.
      expect([after.x > before.x, after.y < before.y]).toStrictEqual([true, true])
      await rig.pass(600)
      expect(view()).toStrictEqual(after)
    })

    await it('goes along with the arrow keys', async () => {
      const { rig, engine, view } = await buildWithFriend()
      const before = view()
      engine.mapCursor({ kind: 'show' })
      for (let i = 0; i < 12; i++) {
        engine.mapCursor({ kind: 'step', dx: 1, dy: 0, held: false } as never)
        await rig.pass(20)
      }
      const moved = view().x - before.x
      expect(moved).toBeGreaterThan(40)
      await rig.pass(600)
      expect(view().x - before.x).toBe(moved)
    })

    await it('leads to a friend who is followed, and is free again after', async () => {
      const { rig, engine, view, drag } = await buildWithFriend()
      engine.panCameraTo(200, 220)
      await rig.pass(2000)
      expect([view().x, view().y]).toStrictEqual([200, 220])
      engine.stopCameraFollow()
      expect(await drag()).toStrictEqual(ALONG)
    })

    await it('can be dragged after a thing was moved, and after that was undone', async () => {
      const { rig, engine, drag } = await buildWithFriend({
        things: [{ id: 'stone', at: [18, 24], components: [{ type: 'collision' }] }],
      })
      expect(engine.movePlacement('stone', 20, 22)).toBe(true)
      await rig.pass(200)
      expect(await drag()).toStrictEqual(ALONG)
      expect(engine.undo()).toBe(true)
      expect(await drag()).toStrictEqual(ALONG)
    })

    await it('can be dragged on another map, and back on the first', async () => {
      const { rig, engine, drag } = await buildWithFriend()
      for (const map of ['cave', 'room']) {
        await engine.loadMap(map)
        await rig.pass(600)
        expect([map, engine.currentMapId, await drag()]).toStrictEqual([map, map, ALONG])
      }
    })

    await it('can be dragged in a world that stands still', async () => {
      const { scene, drag, hand, view } = await buildWithFriend()
      expect(pauseRun(scene())).toBe(true)
      expect(await drag()).toStrictEqual(ALONG)
      const { zoom } = view()
      hand.wheel(MIDDLE, 1)
      expect(view().zoom).toBeGreaterThan(zoom)
    })

    await it('can be dragged by somebody who had a menu open as they began to build', async () => {
      const { rig, engine, scene, drag } = await buildWithFriend()
      engine.buildInRun(false)
      await rig.pass(200)
      openMenu(scene(), { id: 'bag', rows: [], cursor: 0 } as never)
      await rig.pass(200)
      engine.buildInRun(true)
      await rig.pass(200)
      expect([isRunPaused(scene()), SessionState.get(scene(), MenuStateComponent)]).toStrictEqual([false, null])
      expect(await drag()).toStrictEqual(ALONG)
    })

    await it('is the camera of the run again as soon as they play on, in the middle of what they saw', async () => {
      const { rig, engine, view, drag } = await buildWithFriend()
      const before = view()
      await drag()
      engine.buildInRun(false)
      await rig.pass(600)
      // Two and a half tiles to the left and one and a half up, to the nearest tile; the camera stands to the hero as before.
      expect([view().x - before.x, view().y - before.y]).toStrictEqual([-48, -32])
    })
  })
}
