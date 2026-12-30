/** One engine plays two maps of a run side by side: I am in the room, and somebody else in the cave. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor, Scene } from 'excalibur'
import {
  ControlLockComponent,
  InputSourceComponent,
  SaveSessionComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import type { PlayerRecord } from '../format/save-record.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { whose } from '../services/hero-arrival.ts'
import { steerOverLine } from '../services/line-hands.ts'
import { pauseRun, resumeRun } from '../services/run-pause.ts'
import { isPutAway, livingMaps } from '../services/scene-life.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { later, play, SECOND, seatsOf, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

/** In the cave, two tiles to the left of where somebody comes in. */
const WALL = [4, 5] as const

/** The second player goes into the cave, and plays there at another device. I stay in the room. */
async function apart(others = [SECOND]) {
  const game = await play(others, { caveWalls: [WALL] })
  const { engine } = game
  const { loader } = engine as unknown as { loader: ProjectLoader }
  const stick = { moveX: 0, moveY: 0 }
  steerOverLine(engine.excalibur, SECOND, {
    begin: () => {},
    steer: (hero) => void Object.assign(hero.get(InputSourceComponent) ?? {}, stick),
  })
  const go = (mapId: string, ...who: string[]) => loader.playElsewhere(mapId, who, { tileX: 6, tileY: 5 })
  const isThere = await go('cave', SECOND)
  const cave = loader.mapElsewhere('cave')
  if (!isThere || !cave) throw new Error('nobody is in the cave')
  game.frame(2)
  const there = () => heroOf(cave, SECOND) as Actor
  return {
    ...game,
    cave,
    go,
    there,
    walkThere: (moveX: number) => void Object.assign(stick, { moveX }),
    hurtThere: (amount: number) =>
      cave.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId: SECOND }, amount }),
    saved: async () => {
      await later()
      return game.files.splice(0)
    },
  }
}

const hpIn = (player?: PlayerRecord) => (player?.components.stats as { hp?: number } | undefined)?.hp
const whoIsOn = (scene: Scene) => heroesIn(scene).map(whose)
const maps = ({ engine }: Pick<Awaited<ReturnType<typeof apart>>, 'engine'>) => livingMaps(engine.excalibur).length

export default async () => {
  await describe('two maps of one run', async () => {
    if (!DOM_AVAILABLE) return

    await it('have everybody once', async () => {
      const { scene, cave, there, player, frame } = await apart([SECOND, THIRD])
      frame(3)
      expect([whoIsOn(scene()), whoIsOn(cave)]).toStrictEqual([[ME, THIRD], [SECOND]])
      expect(tileOf(there())).toStrictEqual([6, 5])
      expect([ME, SECOND].map((id) => player(id)?.mapId)).toStrictEqual(['room', 'cave'])
    })

    await it('go on by the same frame, and a long one leads nobody through a wall', async () => {
      const { hold, frame, there, walkThere, heroOf: here } = await apart()
      hold(ME, [1, 0])
      walkThere(-1)
      frame(8, 250)
      expect(tileOf(here(ME))[0] > 6).toBe(true)
      expect(tileOf(there())).toStrictEqual([5, 5])
    })

    await it('count the time of the run once', async () => {
      const { scene, frame } = await apart()
      const time = () => SessionState.get(scene(), SaveSessionComponent)?.playTimeMs ?? 0
      const before = time()
      frame(10, 100)
      expect(Math.round(time() - before)).toBe(1000)
    })

    await it('stand still together when the run is paused', async () => {
      const { scene, frame, there, walkThere } = await apart()
      walkThere(1)
      pauseRun(scene())
      const { x } = there().pos
      frame(10)
      expect(there().pos.x).toBe(x)
      resumeRun(scene())
      frame(10)
      expect(there().pos.x > x).toBe(true)
    })
  })

  await describe('a save of a run on two maps', async () => {
    if (!DOM_AVAILABLE) return

    await it('holds everybody, whichever map asks for it, and leads to the map of the first player', async () => {
      const { scene, cave, frame, hurt, hurtThere, saved, load, heroOf: here, hp, engine } = await apart()
      hurt(ME, 1)
      hurtThere(2)
      frame(2)
      const seen = []
      for (const map of [scene(), cave]) {
        map.mapEvents.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
        const [file, ...more] = await saved()
        expect(more.length).toBe(0)
        const { players } = file.record
        seen.push([
          file.mapName,
          file.playTimeMs > 0,
          ...[ME, SECOND].map((id) => [players[id].mapId, hpIn(players[id])]),
        ])
        if (map !== cave) continue
        await load(file)
        frame(2)
        expect([isPutAway(cave), livingMaps(engine.excalibur).length]).toStrictEqual([true, 1])
        expect([hp(ME), hp(SECOND), here(SECOND).scene === scene()]).toStrictEqual([4, 3, true])
      }
      expect(seen[0]).toStrictEqual(['Room', true, ['room', 4], ['cave', 3]])
      expect(seen[1]).toStrictEqual(seen[0])
    })

    await it('is taken by itself only when it is calm on both', async () => {
      const { cave, engine, put, saved, frame } = await apart()
      const leave = () => engine.mapEvents?.emit(EngineEvent.PLAYER_LEAVES, {})
      put(ME, [7, 7])
      SessionState.set(cave, new ControlLockComponent())
      leave()
      expect((await saved()).length).toBe(0)
      SessionState.unset(cave, ControlLockComponent)
      leave()
      expect((await saved()).length).toBe(1)
      frame()
    })

    await it('is taken once for something found on the other map', async () => {
      const { cave, saved, frame } = await apart()
      frame(400)
      await saved()
      cave.mapEvents.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1, playerId: SECOND })
      frame(400)
      const files = await saved()
      expect(files.map(({ record }) => record.players[SECOND].bag)).toStrictEqual([{ apple: 1 }])
    })

    await it('that a step of one map asks for waits until nothing is under way on the other', async () => {
      const { scene, cave, saved, frame } = await apart()
      SessionState.set(scene(), new ControlLockComponent())
      cave.mapEvents.emit(EngineEvent.SAVE_POINT_REACHED, {})
      expect((await saved()).length).toBe(0)
      frame(30)
      expect((await saved()).length).toBe(0)
      SessionState.unset(scene(), ControlLockComponent)
      frame(30)
      expect((await saved()).map(({ mapName }) => mapName)).toStrictEqual(['Room'])
    })
  })

  await describe('a map that is played beside the one on the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('is put away in the frame the last player is gone from it', async () => {
      const game = await apart()
      const { cave, sit, hurtThere, frame, player } = game
      hurtThere(2)
      frame()
      sit()
      expect([isPutAway(cave), maps(game)]).toStrictEqual([true, 1])
      expect(hpIn(player(SECOND))).toBe(3)
      sit(SECOND)
      frame(2)
      expect(game.hp(SECOND)).toBe(3)
    })

    await it('ends with the run', async () => {
      for (const end of [
        ({ engine }: Awaited<ReturnType<typeof apart>>) => engine.setRuntimeMode(false),
        ({ engine }: Awaited<ReturnType<typeof apart>>) => engine.newGame(),
        ({ engine }: Awaited<ReturnType<typeof apart>>) => engine.loadMap('room'),
      ]) {
        const game = await apart()
        await end(game)
        expect([isPutAway(game.cave), maps(game)]).toStrictEqual([true, 1])
      }
    })

    await it('goes on when the others go through a door, and is met by whoever comes to it', async () => {
      const game = await apart()
      const { engine, cave, there, walkThere, frame, scene, hurtThere, hp } = game
      hurtThere(2)
      await engine.loadMap('room', { keepRuntimeMode: true })
      const { x } = there().pos
      walkThere(1)
      frame(5)
      expect([maps(game), there().pos.x > x]).toStrictEqual([2, true])
      expect(whoIsOn(scene())).toStrictEqual([ME])
      await engine.loadMap('cave', { keepRuntimeMode: true })
      frame(2)
      expect([scene() === cave, isPutAway(cave), maps(game)]).toStrictEqual([true, false, 1])
      expect(whoIsOn(cave).sort()).toStrictEqual([ME, SECOND].sort())
      expect(hp(SECOND)).toBe(3)
    })

    await it('is not begun for the first player, for somebody who is not here, or twice', async () => {
      const { go, engine } = await apart([SECOND, THIRD])
      expect([await go('cave', THIRD), await go('room', THIRD)]).toStrictEqual([false, false])
      expect([await go('cave', ME), await go('cave', SECOND), await go('cave')]).toStrictEqual([false, false, false])
      expect(livingMaps(engine.excalibur).length).toBe(2)
    })

    await it('that cannot be built gives back who was on the way there, with what they are like', async () => {
      const { engine, go, hurt, frame, hp, scene } = await apart([SECOND, THIRD])
      hurt(THIRD, 2)
      frame()
      const { plugins } = engine.excalibur as unknown as { plugins: object[] }
      const fails = {
        onScenePreInitialize() {
          throw new Error('no room')
        },
      }
      // The cave is free again.
      engine.setSeats(seatsOf(THIRD))
      frame()
      plugins.push(fails)
      expect(await go('cave', THIRD).catch(() => 'failed')).toBe('failed')
      plugins.pop()
      frame(2)
      expect([livingMaps(engine.excalibur).length, whoIsOn(scene()), hp(THIRD)]).toStrictEqual([1, [ME, THIRD], 3])
      expect(await go('cave', THIRD)).toBe(true)
    })

    await it('keeps its walls when somebody is given the game', async () => {
      const { engine, frame, there, walkThere } = await apart()
      for (const { id } of engine.gameProjectResource?.data.maps ?? []) engine.releaseMap(id)
      walkThere(-1)
      frame(60)
      expect(tileOf(there())).toStrictEqual([5, 5])
      expect(there().get(StatsRuntimeComponent)?.hp).toBe(5)
    })
  })
}
