/** Some of us are on another map than the others when their hearts are gone. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, CollisionType, type Scene } from 'excalibur'
import {
  ControlLockComponent,
  GameOverStateComponent,
  InvulnerableUntilComponent,
  MenuStateComponent,
  SitsOutComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { GAME_OVER_PAGE } from '../services/game-over-menu.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { RUN_OVER_QUIET_MS } from '../services/run-over.ts'
import { isPutAway, livingMaps } from '../services/scene-life.ts'
import { SITS_OUT_MS } from '../services/sitting-out.ts'
import { EngineEvent } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import { type Apart, apart } from './apart-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { later, SECOND, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const FRAME_MS = 100

async function fight(options: Apart = {}) {
  const game = await apart(options)
  const { loader, frame, cave, engine } = game
  let lost = 0
  engine.events.on(EngineEvent.GAME_OVER, () => void lost++)
  const out = (scene: Scene, playerId: string) => heroOf(scene, playerId)?.has(SitsOutComponent)
  return {
    ...game,
    lost: () => lost,
    out,
    async wait(ms: number) {
      frame(Math.round(ms / FRAME_MS), FRAME_MS)
      for (let i = 0; i < 40 && loader.isChanging; i++) await later()
      frame()
    },
    fallThere(...playerIds: string[]) {
      for (const playerId of playerIds) game.hurtThere(playerId, 9)
      frame()
    },
    fallHere(...playerIds: string[]) {
      for (const playerId of playerIds) game.hurt(playerId, 9)
      frame()
    },
    isSafe(scene: Scene, playerId: string) {
      const until = heroOf(scene, playerId)?.get(InvulnerableUntilComponent)?.untilMs ?? 0
      return until > combatSession(scene).nowMs
    },
    over: (scene: Scene) => SessionState.get(scene, GameOverStateComponent) !== null,
    whoIsIn: () => heroesIn(cave).map(whose).sort(),
  }
}

const everybodyOn = (scene: Scene) => heroesIn(scene).map(whose).sort()
const apartBy = (one: Actor | null, other: Actor | null) => {
  if (!one || !other) return null
  const [[x, y], [toX, toY]] = [tileOf(one), tileOf(other)]
  return Math.abs(x - toX) + Math.abs(y - toY)
}

export default async () => {
  await describe('somebody without hearts, alone on their map', async () => {
    if (!DOM_AVAILABLE) return

    await it('sits out there, and comes back beside the others on theirs', async () => {
      const { scene, cave, fallThere, wait, out, lost, hp, isSafe } = await fight()
      fallThere(SECOND)
      expect([out(cave, SECOND), lost()]).toStrictEqual([true, 0])
      expect(heroOf(cave, SECOND)?.body.collisionType).toBe(CollisionType.PreventCollision)
      await wait(SITS_OUT_MS - 1000)
      expect([out(cave, SECOND), isPutAway(cave)]).toStrictEqual([true, false])
      await wait(1000)
      expect([everybodyOn(scene()), isPutAway(cave)]).toStrictEqual([[ME, SECOND].sort(), true])
      expect([out(scene(), SECOND), hp(SECOND), isSafe(scene(), SECOND)]).toStrictEqual([false, 3, true])
      expect(apartBy(heroOf(scene(), SECOND), heroOf(scene(), ME))).toBe(1)
    })

    await it('comes back on their own map as long as somebody stands there', async () => {
      const { cave, fallThere, wait, out, whoIsIn } = await fight({ others: [SECOND, THIRD] })
      fallThere(SECOND)
      await wait(SITS_OUT_MS)
      expect([out(cave, SECOND), whoIsIn()]).toStrictEqual([false, [SECOND, THIRD]])
    })

    await it('goes there after the other one who fell, to a tile of their own', async () => {
      const { scene, cave, fallThere, wait, lost } = await fight({ others: [SECOND, THIRD] })
      fallThere(SECOND, THIRD)
      await wait(SITS_OUT_MS)
      await wait(FRAME_MS)
      expect([everybodyOn(scene()), isPutAway(cave), lost()]).toStrictEqual([[ME, SECOND, THIRD].sort(), true, 0])
      expect(new Set(heroesIn(scene()).map((hero) => tileOf(hero).join())).size).toBe(3)
    })

    await it('takes the screen along to who stands elsewhere, when it is I', async () => {
      const { scene, cave, fallHere, wait, lost, hp, isSafe } = await fight({ here: [THIRD] })
      fallHere(ME, THIRD)
      expect(lost()).toBe(0)
      await wait(SITS_OUT_MS)
      expect([scene() === cave, everybodyOn(cave)]).toStrictEqual([true, [ME, SECOND].sort()])
      // The third player has a device of their own, so they come after me.
      await wait(FRAME_MS)
      expect(everybodyOn(cave)).toStrictEqual([ME, SECOND, THIRD].sort())
      expect([hp(ME), hp(THIRD), hp(SECOND)]).toStrictEqual([3, 3, 5])
      expect([isSafe(cave, ME), isSafe(cave, THIRD), isSafe(cave, SECOND)]).toStrictEqual([true, true, false])
      expect(heroesIn(cave).some((hero) => hero.has(SitsOutComponent))).toBe(false)
    })

    await it('tries again after a while when the way to the others leads nowhere', async () => {
      const { scene, engine, fallThere, wait, whoIsIn } = await fight()
      const resource = engine.gameProjectResource
      if (!resource) throw new Error('no project')
      const { loadMap } = resource
      let tries = 0
      resource.loadMap = async () => {
        tries++
        throw new Error('not now')
      }
      fallThere(SECOND)
      await wait(SITS_OUT_MS)
      for (let i = 0; i < 6; i++) await wait(FRAME_MS)
      expect([tries, whoIsIn()]).toStrictEqual([1, [SECOND]])
      resource.loadMap = loadMap
      await wait(1000)
      expect(everybodyOn(scene())).toStrictEqual([ME, SECOND].sort())
    })

    await it('is led out of no scene', async () => {
      const { scene, cave, fallThere, wait, whoIsIn } = await fight()
      fallThere(SECOND)
      SessionState.set(cave, new ControlLockComponent())
      await wait(SITS_OUT_MS + 1000)
      expect(whoIsIn()).toStrictEqual([SECOND])
      SessionState.unset(cave, ControlLockComponent)
      await wait(FRAME_MS)
      expect(everybodyOn(scene())).toStrictEqual([ME, SECOND].sort())
    })

    await it('is back at once where they are when nobody stands any more who could be met', async () => {
      const { scene, fallHere, away, wait, out, lost } = await fight()
      fallHere(ME)
      away(SECOND)
      await wait(FRAME_MS)
      expect([out(scene(), ME), lost(), heroOf(scene(), ME)?.get(StatsRuntimeComponent)?.hp]).toStrictEqual([
        false,
        0,
        3,
      ])
    })
  })

  await describe('a game of several maps', async () => {
    if (!DOM_AVAILABLE) return

    await it('is lost once, when nobody stands on any of them', async () => {
      for (const isAtOnce of [true, false]) {
        const { scene, cave, hurt, hurtThere, frame, lost, over, wait, engine } = await fight()
        hurt(ME, 9)
        if (!isAtOnce) await wait(1000)
        hurtThere(SECOND, 9)
        frame()
        expect([lost(), over(scene()), over(cave)]).toStrictEqual([1, true, true])
        await wait(SITS_OUT_MS)
        expect([lost(), livingMaps(engine.excalibur).length]).toStrictEqual([1, 2])
      }
    })

    await it('is lost when the only one who still stood is away', async () => {
      const { fallHere, away, frame, lost } = await fight()
      away(SECOND)
      frame(2)
      fallHere(ME)
      expect(lost()).toBe(1)
    })

    await it('asks once how to go on, and leads into one run', async () => {
      const { scene, cave, hurt, hurtThere, frame, engine } = await fight()
      hurt(ME, 9)
      hurtThere(SECOND, 9)
      frame()
      await new Promise((resolve) => setTimeout(resolve, RUN_OVER_QUIET_MS + 50))
      const menu = SessionState.get(scene(), MenuStateComponent)
      expect(menu && topMenuPage(menu).id).toBe(GAME_OVER_PAGE)
      await engine.newGame()
      frame(2)
      expect([isPutAway(cave), livingMaps(engine.excalibur).length]).toStrictEqual([true, 1])
      expect(SessionState.get(scene(), GameOverStateComponent)).toBe(null)
      expect(everybodyOn(scene())).toStrictEqual([ME, SECOND].sort())
    })

    await it('ends for everybody when the story does, and leads nobody through a door any more', async () => {
      const { scene, cave, over, wait, whoIsIn } = await fight()
      const door = { targetMapId: 'room', targetTileX: 8, targetTileY: 8, playerId: SECOND }
      cave.mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, door)
      cave.mapEvents.emit(EngineEvent.ENDING_REACHED, { text: 'The end.' })
      await wait(FRAME_MS)
      expect([over(scene()), over(cave), whoIsIn()]).toStrictEqual([true, true, [SECOND]])
    })
  })
}
