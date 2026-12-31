/** The stars somebody sees who was hit by a thrown thing. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, EventEmitter, type Graphic, Scene } from 'excalibur'
import {
  CombatSessionComponent,
  FigureLayersComponent,
  PlacementIdComponent,
  RuntimeModeComponent,
} from '../components/index.ts'
import { drawnSprite } from '../services/drawn-sprite.fixture.ts'
import { topOf } from '../services/figure-layers.ts'
import type { StarsGraphic } from '../services/stars-round-head.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SeenStarsSystem } from './seen-stars.system.ts'
import { STARS_MS } from './thrown-hit.system.ts'

function rig(reducedMotion = false) {
  const scene = new Scene()
  const session = new CombatSessionComponent()
  SessionState.set(scene, new RuntimeModeComponent())
  SessionState.set(scene, session)
  const wolf = new Actor({ x: 40, y: 40, width: 16, height: 16 })
  wolf.graphics.use(drawnSprite(Array(16).fill('#'.repeat(16))))
  wolf.addComponent(new PlacementIdComponent('wolf'))
  scene.add(wolf)
  const events = new EventEmitter<EngineEventMap>()
  const system = new SeenStarsSystem(events, () => reducedMotion)
  system.onInitialize(scene.world, scene)
  return {
    scene,
    wolf,
    frame(ms: number) {
      session.nowMs += ms
      system.onUpdate()
    },
    hit: () =>
      events.emit(EngineEvent.THING_HIT, {
        playerId: 'local',
        placementId: 'stone',
        target: { placementId: 'wolf' },
        hit: 'stars',
      }),
    stars: () => wolf.get(FigureLayersComponent)?.layers.stars?.picture as StarsGraphic | undefined,
  }
}

/** Where each of them is drawn, from the corner of the picture. */
function drawnAt(picture: StarsGraphic): string[] {
  const at: string[] = []
  const inside = picture as unknown as {
    star: Graphic
    _drawImage: (ctx: object, x: number, y: number) => void
  }
  const { star } = inside
  inside.star = {
    width: star.width,
    height: star.height,
    draw: (_: unknown, x: number, y: number) => at.push(`${x},${y}`),
  } as never
  inside._drawImage({}, 0, 0)
  inside.star = star
  return at
}

export default async () => {
  await describe('the stars after a hit', async () => {
    if (typeof document === 'undefined') {
      await it.skip('needs a canvas', async () => {})
      return
    }

    await it('go round the head for as long as the enemy sees them, and once more after another hit', async () => {
      const { frame, hit, stars } = rig()
      hit()
      frame(0)
      const first = stars()
      const places = first && drawnAt(first)
      expect(new Set(places).size).toBe(3)
      frame(300)
      expect(first && drawnAt(first)).not.toStrictEqual(places)
      frame(STARS_MS - 400)
      hit()
      frame(STARS_MS - 1)
      expect(stars() !== undefined).toBe(true)
      frame(1)
      expect(stars()).toBeUndefined()
    })

    await it('stand still for somebody who wants less motion', async () => {
      const { frame, hit, stars } = rig(true)
      hit()
      frame(0)
      const places = drawnAt(stars() as StarsGraphic)
      frame(300)
      expect(drawnAt(stars() as StarsGraphic)).toStrictEqual(places)
    })

    await it('are the highest thing on it, so its hearts stand above them', async () => {
      const { wolf, frame, hit } = rig()
      const before = topOf(wolf)
      hit()
      frame(0)
      expect(topOf(wolf) < before).toBe(true)
    })

    await it('are gone when the run is over', async () => {
      const { scene, frame, hit, stars } = rig()
      hit()
      SessionState.unset(scene, RuntimeModeComponent)
      frame(16)
      expect(stars()).toBeUndefined()
    })
  })
}
