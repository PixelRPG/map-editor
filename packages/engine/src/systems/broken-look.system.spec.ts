/** What one sees of a thing that goes to pieces. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, EventEmitter, Scene } from 'excalibur'
import { CarriableComponent, PlacementIdComponent, RuntimeModeComponent } from '../components/index.ts'
import { drawnSprite } from '../services/drawn-sprite.fixture.ts'
import { moveFigure } from '../services/figure-layers.ts'
import { PIECES_MS, type PiecesGraphic, piecesOf } from '../services/pieces-graphic.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { BrokenLookSystem } from './broken-look.system.ts'

/** Something low and wide, 10 by 6, in an empty picture. */
const LOW = [...Array(8).fill('.'.repeat(16)), ...Array(6).fill('...##########...'), ...Array(2).fill('.'.repeat(16))]

function rig(reducedMotion = false) {
  const scene = new Scene()
  SessionState.set(scene, new RuntimeModeComponent())
  const pot = new Actor({ x: 56, y: 40, z: 3, width: 16, height: 16 })
  pot.graphics.use(drawnSprite(LOW))
  pot.addComponent(new CarriableComponent(true))
  pot.addComponent(new PlacementIdComponent('pot'))
  scene.add(pot)
  const events = new EventEmitter<EngineEventMap>()
  const system = new BrokenLookSystem(events, () => reducedMotion)
  system.onInitialize(scene.world, scene)
  return {
    scene,
    pot,
    system,
    pieces: () => scene.actors.filter(({ name, isActive }) => name === 'pieces' && isActive),
    breaks(placementId = 'pot') {
      events.emit(EngineEvent.THING_BROKE, { placementId })
    },
  }
}

/** Where the quarters are drawn, from the corner of the picture. */
function drawnAt(picture: PiecesGraphic, done: number): number[][] {
  picture.done = done
  const at: number[][] = []
  const inside = picture as unknown as {
    pieces: { sprite: { draw: unknown } }[]
    _drawImage: (ctx: object, x: number, y: number) => void
  }
  for (const { sprite } of inside.pieces) sprite.draw = (_: unknown, x: number, y: number) => at.push([x, y])
  inside._drawImage({}, 0, 0)
  return at
}

export default async () => {
  await describe('a thing that goes to pieces', async () => {
    if (typeof document === 'undefined') {
      await it.skip('needs a canvas', async () => {})
      return
    }

    await it('is seen in pieces where it lay, for a moment', async () => {
      const { pot, system, pieces, breaks } = rig()
      breaks('stone')
      expect(pieces()).toHaveLength(0)
      breaks()
      const [one] = pieces()
      expect([one.pos.x, one.pos.y, one.z]).toStrictEqual([pot.pos.x, pot.pos.y, pot.z])
      system.onUpdate(PIECES_MS - 1)
      expect(pieces()).toHaveLength(1)
      system.onUpdate(1)
      expect(pieces()).toHaveLength(0)
    })

    await it('breaks where it is seen, though its tile is another: it has hit somebody in the air', async () => {
      const { pot, pieces, breaks } = rig()
      moveFigure(pot, { x: 9, y: -4 })
      breaks()
      expect([pieces()[0].pos.x, pieces()[0].pos.y]).toStrictEqual([pot.pos.x + 9, pot.pos.y - 4])
    })

    await it('leaves none behind when the run is over', async () => {
      const { scene, system, pieces, breaks } = rig()
      breaks()
      SessionState.unset(scene, RuntimeModeComponent)
      system.onUpdate(16)
      expect(pieces()).toHaveLength(0)
    })

    await it('comes apart in the middle of what is drawn, and to both sides', async () => {
      const picture = piecesOf(drawnSprite(LOW), false)
      if (!picture) throw new Error('no pieces')
      expect(drawnAt(picture, 0)).toStrictEqual([
        [3, 8],
        [8, 8],
        [3, 11],
        [8, 11],
      ])
      const [left, right] = drawnAt(picture, 0.5)
      expect([left[0] < 0, right[0] > 11, left[1] < 8]).toStrictEqual([true, true, true])
    })

    await it('lies still for whoever wants no motion', async () => {
      const { pieces, breaks } = rig(true)
      breaks()
      const picture = pieces()[0].graphics.current as PiecesGraphic
      expect(drawnAt(picture, 0.1)).toStrictEqual(drawnAt(picture, 0.9))
    })
  })
}
