/** Somebody builds while a friend plays: a tap on the friend's hero says who it is, and the camera can go along. */

import { describe, expect, it } from '@gjsify/unit'
import { PointerType, Rectangle, vec } from 'excalibur'
import { ActiveToolComponent } from '../components/index.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { EngineEvent, type FollowedHero } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import { buildWithFriend } from './hands-on-the-map.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { GUEST } from './two-devices-rig.ts'

const TILE = 16
const MIA = { playerId: GUEST, name: 'Mia' }

/** Mia plays, and the leader has the hand that chooses. */
async function besideMia(hasName = true) {
  const game = await buildWithFriend({ canPaint: true, ...(hasName && { names: ['Ben', 'Mia'] }) })
  const { rig, engine, scene } = game
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
  const tapped: unknown[] = []
  const followed: (FollowedHero | null)[] = []
  engine.events.on(EngineEvent.FRIENDS_HERO_TAPPED, (friend) => void tapped.push(friend))
  engine.events.on(EngineEvent.HERO_FOLLOWED, ({ hero }) => void followed.push(hero))
  SessionState.set(scene(), new ActiveToolComponent('select'))
  const hero = () => heroOf(scene(), GUEST)
  // The rig has no sheets, so she gets her picture here.
  hero()?.graphics.use(new Rectangle({ width: TILE, height: TILE }))
  await rig.pass(50)
  const walk = async (ms: number) => {
    rig.guest.wish = { moveX: 1, moveY: 0 }
    await rig.pass(ms)
    rig.guest.wish = {}
    await rig.pass(600)
  }
  const goTo = async (targetMapId: string) => {
    const door = { targetMapId, targetTileX: 6, targetTileY: 6, playerId: GUEST }
    const from = livingMaps(scene().engine).find((map) => heroOf(map, GUEST))
    if (from) mapEventsOf(from)?.emit(EngineEvent.TELEPORT_REQUESTED, door)
    for (let i = 0; i < 100 && rig.guest.game.engine.currentMapId !== targetMapId; i++) await rig.pass(100)
    await rig.pass(600)
  }
  /** How far the middle of the picture is from her, in pixels. */
  const distance = () => {
    const at = hero()?.pos
    return at ? Math.round(at.distance(scene().camera.pos)) : null
  }
  return { ...game, tapped, followed, hero, walk, goTo, distance }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a friend who plays where somebody builds', async () => {
    await it('is named by a tap on their hero, with the mouse and with a finger', async () => {
      const { hand, hero, tapped } = await besideMia()
      const at = hand.seen(hero()?.pos ?? { x: 0, y: 0 })
      hand.tap(at, PointerType.Mouse)
      hand.tap(at, PointerType.Touch)
      expect(tapped).toStrictEqual([MIA, MIA])
      hand.tap([20, 20], PointerType.Mouse)
      expect(tapped.length).toBe(2)
    })

    await it('is tapped without a name when they have not said one', async () => {
      const { hand, hero, tapped } = await besideMia(false)
      hand.tap(hand.seen(hero()?.pos ?? { x: 0, y: 0 }))
      expect(tapped).toStrictEqual([{ playerId: GUEST }])
    })

    await it('is kept in the middle of the picture until somebody has done with it', async () => {
      const { engine, rig, scene, walk, distance, view, followed } = await besideMia()
      engine.followHero(GUEST)
      await walk(1200)
      expect(distance()).toBeLessThan(2)
      engine.followHero(null)
      // Somebody drags the map: nothing pulls it back.
      scene().camera.pos = scene().camera.pos.add(vec(2 * TILE, 0))
      const before = view()
      await walk(600)
      expect(view()).toStrictEqual(before)
      expect(distance()).toBeGreaterThan(TILE)
      await rig.pass(100)
      expect(followed).toStrictEqual([{ ...MIA, isHere: true }, null])
    })

    await it('is waited for while they are on another map', async () => {
      const { engine, goTo, view, followed, distance, hero } = await besideMia()
      engine.followHero(GUEST)
      await goTo('cave')
      expect(hero()).toBe(null)
      const before = view()
      await goTo('room')
      expect(followed).toStrictEqual([
        { ...MIA, isHere: true },
        { ...MIA, isHere: false },
        { ...MIA, isHere: true },
      ])
      expect(distance()).toBeLessThan(2)
      expect(before).not.toStrictEqual(view())
    })

    await it('is followed no longer once the leader plays themselves, or the friend has gone', async () => {
      const played = await besideMia()
      played.engine.followHero(GUEST)
      await played.rig.pass(100)
      played.engine.buildInRun(false)
      await played.rig.pass(100)
      expect(played.followed.at(-1)).toBe(null)

      const gone = await besideMia()
      gone.engine.followHero(GUEST)
      await gone.rig.pass(100)
      gone.rig.leave()
      await gone.rig.pass(300)
      expect(gone.followed.at(-1)).toBe(null)
    })
  })
}
