/** Nobody on a map beside the screen is there for a moment, and their seats wait: it is held, and goes on when they are back. */

import { describe, expect, it } from '@gjsify/unit'
import {
  DialogueStateComponent,
  GameOverStateComponent,
  InvulnerableUntilComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { heroesIn } from '../services/heroes.ts'
import { whose } from '../services/hero-arrival.ts'
import { waitedForOn } from '../services/map-waits.ts'
import { pauseRun } from '../services/run-pause.ts'
import { isHeld, isPutAway } from '../services/scene-life.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { apart, WHERE } from './apart-rig.ts'
import { SECOND, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

export default async () => {
  await describe('a map whose only player is away for a moment', async () => {
    if (!DOM_AVAILABLE) return

    await it('stands still with all that is under way, and goes on when they are back', async () => {
      const { cave, away, back, there, frame, clock, say, text, maps } = await apart()
      say()
      frame(2)
      const [hero, open] = [there(SECOND), text()]
      expect(open === null).toBe(false)
      const seen = JSON.stringify(open)
      const at = tileOf(hero)
      away(SECOND)
      const before = clock()
      frame(100, 100)
      expect([isHeld(cave), clock() - before, maps()]).toStrictEqual([true, 0, 2])
      expect([text() === open, JSON.stringify(text())]).toStrictEqual([true, seen])
      back(SECOND)
      frame(1, 100)
      expect([isHeld(cave), Math.round(clock() - before)]).toStrictEqual([false, 100])
      expect([there(SECOND) === hero, text() === open, tileOf(hero)]).toStrictEqual([true, true, at])
    })

    await it('hurts nobody in the moment they come back into a fight', async () => {
      const { away, back, there, frame } = await apart({ slimeAt: WHERE })
      const hp = () => there(SECOND).get(StatsRuntimeComponent)?.hp ?? 0
      // It hits every two and a half seconds, so the next one is due in the first second.
      frame(20, 100)
      away(SECOND)
      frame()
      const before = hp()
      back(SECOND)
      frame(10, 100)
      expect(hp()).toBe(before)
      frame(20, 100)
      expect(hp() < before).toBe(true)
    })

    await it('keeps nobody from saving, but for a text that is open there', async () => {
      const { engine, cave, away, frame, put, saved, say, back, text } = await apart({ slimeAt: WHERE })
      const leave = () => engine.mapEvents?.emit(EngineEvent.PLAYER_LEAVES, {})
      put(ME, [7, 7])
      leave()
      expect((await saved()).length).toBe(0)
      away(SECOND)
      frame()
      leave()
      const [file] = await saved()
      expect([file.mapName, file.record.players[SECOND].mapId]).toStrictEqual(['Room', 'cave'])
      back(SECOND)
      say()
      frame()
      expect(text() === null).toBe(false)
      away(SECOND)
      frame()
      // Something is new.
      put(ME, [8, 7])
      leave()
      expect((await saved()).length).toBe(0)
      SessionState.unset(cave, DialogueStateComponent)
      leave()
      expect((await saved()).length).toBe(1)
    })

    await it('does not count as somebody who stands when the others are out', async () => {
      const { away, hurt, frame, scene, cave } = await apart()
      away(SECOND)
      frame()
      hurt(ME, 9)
      frame(2)
      expect(SessionState.get(scene(), GameOverStateComponent) === null).toBe(false)
      expect(isPutAway(cave)).toBe(false)
    })

    await it('keeps its walls when the game is given to somebody', async () => {
      const { cave, away, frame, engine } = await apart()
      away(SECOND)
      frame()
      const ground = cave.mapResource.getTileMapForPlane('ground')
      for (const { id } of engine.gameProjectResource?.data.maps ?? []) engine.releaseMap(id)
      expect([
        isHeld(cave),
        ground !== undefined,
        cave.mapResource.getTileMapForPlane('ground') === ground,
      ]).toStrictEqual([true, true, true])
    })

    await it('ends at once when nobody waits for them any more, also in a pause and with a text open', async () => {
      for (const isPaused of [false, true]) {
        const { cave, away, sit, frame, player, engine, scene, maps, say } = await apart()
        cave.mapEvents.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1, playerId: SECOND })
        say()
        frame(2)
        away(SECOND)
        frame()
        if (isPaused) pauseRun(scene())
        sit()
        frame()
        expect([isPutAway(cave), maps()]).toStrictEqual([true, 1])
        engine.resumeRun()
        frame(2)
        expect([player(ME)?.bag, player(SECOND)?.bag]).toStrictEqual([{ apple: 1 }, {}])
      }
    })

    await it('keeps nobody waiting for the things of somebody who stops elsewhere', async () => {
      const { away, sit, frame, player, engine, say, text } = await apart({ here: [THIRD] })
      engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1, playerId: THIRD })
      say()
      frame(2)
      away(SECOND)
      frame()
      sit(SECOND)
      away(SECOND)
      frame(3)
      expect([text() === null, player(ME)?.bag, player(THIRD)?.bag]).toStrictEqual([false, { apple: 1 }, {}])
    })

    await it('is met as it is by those who come to it, and whoever comes back does so beside them', async () => {
      const { cave, engine, scene, away, back, say, text, frame, clock, maps } = await apart()
      say()
      frame()
      const open = text()
      away(SECOND)
      frame()
      const before = clock()
      await engine.loadMap('cave', { keepRuntimeMode: true })
      expect([scene() === cave, isHeld(cave), text() === open, maps()]).toStrictEqual([true, false, true, 1])
      frame(2, 100)
      expect([clock() > before, heroesIn(cave).map(whose)]).toStrictEqual([true, [ME]])
      back(SECOND)
      frame(2)
      expect(heroesIn(cave).map(whose)).toStrictEqual([ME, SECOND])
    })
  })

  await describe('two on a map beside the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('play on when one is away, who comes back there where they were', async () => {
      const { cave, away, back, there, frame, clock, scene } = await apart({ others: [SECOND, THIRD] })
      const at = tileOf(there(THIRD))
      away(THIRD)
      const before = clock()
      frame(3, 100)
      expect([isHeld(cave), clock() > before, heroesIn(cave).map(whose)]).toStrictEqual([false, true, [SECOND]])
      back(THIRD)
      frame(2)
      expect([heroesIn(scene()).map(whose), tileOf(there(THIRD))]).toStrictEqual([[ME], at])
      expect(waitedForOn(cave)).toStrictEqual([])
    })

    await it('go on fighting, and nothing hurts whoever comes back into that at once', async () => {
      const { away, back, there, frame } = await apart({ others: [SECOND, THIRD], slimeAt: WHERE })
      away(THIRD)
      frame()
      back(THIRD)
      frame()
      expect([SECOND, THIRD].map((id) => there(id).get(InvulnerableUntilComponent)?.isShown)).toStrictEqual([
        undefined,
        true,
      ])
    })

    await it('are not joined there by whoever gets the seat of somebody who gave up', async () => {
      const { cave, away, sit, frame, scene } = await apart({ others: [SECOND, THIRD] })
      away(THIRD)
      frame()
      sit(SECOND)
      frame()
      sit(SECOND, THIRD)
      frame(2)
      expect([scene(), cave].map((map) => heroesIn(map).map(whose))).toStrictEqual([[ME, THIRD], [SECOND]])
    })

    await it('come back to the nearest free tile when somebody put a thing on theirs', async () => {
      const { cave, away, back, there, frame } = await apart({ others: [SECOND, THIRD] })
      const [tileX, tileY] = tileOf(there(THIRD))
      away(THIRD)
      frame()
      const tile = cave.mapResource.getTileMapForPlane('ground')?.getTile(tileX, tileY)
      if (tile) tile.isSolid = true
      back(THIRD)
      frame(2)
      const [x, y] = tileOf(there(THIRD))
      expect(Math.abs(x - tileX) + Math.abs(y - tileY)).toBe(1)
    })

    await it('come back on the tile of nobody else when theirs is not free', async () => {
      /** Where they come back with a wall on their tile, and somebody `steps` beside it. */
      const comesBack = async (steps?: readonly [number, number]) => {
        const { cave, away, back, there, frame } = await apart({ others: [SECOND, THIRD] })
        const [tileX, tileY] = tileOf(there(THIRD))
        const { x, y } = there(THIRD).pos
        away(THIRD)
        if (steps) there(SECOND).pos.setTo(x + steps[0] * 16, y + steps[1] * 16)
        frame(2)
        const tile = cave.mapResource.getTileMapForPlane('ground')?.getTile(tileX, tileY)
        if (tile) tile.isSolid = true
        back(THIRD)
        frame(2)
        const [nowX, nowY] = tileOf(there(THIRD))
        return [nowX - tileX, nowY - tileY] as const
      }
      const nearest = await comesBack()
      const other = await comesBack(nearest)
      expect(other).not.toStrictEqual(nearest)
      expect(Math.abs(other[0]) + Math.abs(other[1])).toBe(1)
    })

    await it('hold it until the last of them gives up', async () => {
      const { cave, away, back, sit, frame, player, maps, hurtThere } = await apart({ others: [SECOND, THIRD] })
      away(THIRD)
      frame(2)
      away(SECOND)
      frame(2)
      expect(isHeld(cave)).toBe(true)
      hurtThere(SECOND, 2)
      sit(THIRD)
      away(THIRD)
      frame(3)
      expect([isHeld(cave), isPutAway(cave), heroesIn(cave).length]).toStrictEqual([true, false, 0])
      expect((player(SECOND)?.components.stats as { hp?: number }).hp).toBe(3)
      back(THIRD)
      frame(2)
      expect([isHeld(cave), heroesIn(cave).map(whose)]).toStrictEqual([false, [THIRD]])
      away(THIRD)
      frame(2)
      sit()
      frame()
      expect([isPutAway(cave), maps()]).toStrictEqual([true, 1])
    })
  })
}
