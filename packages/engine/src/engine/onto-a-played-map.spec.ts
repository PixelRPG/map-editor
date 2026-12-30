/** Those at the screen go to a map somebody else plays on already: it goes on as it is, and they are met there. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import {
  DialogueStateComponent,
  PlayerSessionComponent,
  SaveSessionComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { whose } from '../services/hero-arrival.ts'
import { isRunPaused, pauseRun } from '../services/run-pause.ts'
import { isPutAway, livingMaps } from '../services/scene-life.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { named } from '../utils/named.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { door, FOURTH, play, SECOND, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const WHERE = [6, 6] as const
const SLIME = [
  { type: 'visual', spriteSetId: 'none', spriteId: 0 },
  { type: 'stats', maxHp: 3 },
  { type: 'hurtbox' },
  { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0, respawn: false },
]

/** `others` of us are in the room, where a door leads into the cave. The second player is there already, with an enemy. */
async function met(...others: string[]) {
  const things = [door('way', [5, 3], 'cave', WHERE)]
  const game = await play([SECOND, ...others], { things, figures: { slime: SLIME } })
  const { engine, data, maps } = game
  engine.setRuntimeMode(false)
  maps.cave.objectPlacements = [{ id: 'slime', defId: 'slime', layerId: 'ground', tileX: 10, tileY: 10 }]
  Object.assign(maps.cave, { mood: 'cave' })
  applyGameSystemsSet(data, { ...data.gameSystems, atmosphere: { enabled: true } })
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  const { loader } = engine as unknown as { loader: ProjectLoader }
  await loader.playElsewhere('cave', [SECOND], { tileX: WHERE[0] + 1, tileY: WHERE[1] })
  const cave = loader.mapElsewhere('cave')
  if (!cave) throw new Error('nobody plays in the cave')
  game.frame(2)
  const slime = cave.world.entities.find(({ name }) => name === 'entity:slime') as Actor
  return {
    ...game,
    cave,
    slime,
    /** I walk onto the door. */
    async go() {
      game.put(ME, [5, 4])
      game.walk(ME, [0, -1], 16)
      await game.arrived()
      game.frame(2)
    },
  }
}

export default async () => {
  await describe('a map that is played already and comes onto the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes on with what is there, and is played once', async () => {
      const { scene, cave, slime, go, engine, frame } = await met()
      cave.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(slime), amount: 1 })
      cave.mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Drip.' })
      frame(2)
      const text = SessionState.get(cave, DialogueStateComponent)
      const second = heroOf(cave, SECOND)
      await go()
      expect([scene() === cave, engine.currentMapId, livingMaps(engine.excalibur).length]).toStrictEqual([
        true,
        'cave',
        1,
      ])
      expect([slime.isActive, slime.get(StatsRuntimeComponent)?.hp]).toStrictEqual([true, 2])
      expect(text !== null && SessionState.get(cave, DialogueStateComponent) === text).toBe(true)
      expect(heroOf(cave, SECOND) === second).toBe(true)
      const time = () => SessionState.get(cave, SaveSessionComponent)?.playTimeMs ?? 0
      const before = time()
      frame(10, 100)
      expect(Math.round(time() - before)).toBe(1000)
    })

    await it('has everybody where the door leads or beside it, on a tile of their own, as they were', async () => {
      const { cave, go, hurt, give, hp, player } = await met(THIRD, FOURTH)
      hurt(ME, 1)
      hurt(THIRD, 2)
      give(THIRD, 'apple', 7)
      await go()
      expect(heroesIn(cave).map(whose).sort()).toStrictEqual([ME, SECOND, THIRD, FOURTH].sort())
      const tiles = heroesIn(cave).map((hero) => tileOf(hero).join())
      expect(new Set(tiles).size).toBe(4)
      expect(tileOf(heroOf(cave, ME) as Actor)).toStrictEqual([...WHERE])
      expect([ME, SECOND, THIRD].map(hp)).toStrictEqual([4, 5, 3])
      expect([player(THIRD)?.gold, player(THIRD)?.bag, player(ME)?.mapId]).toStrictEqual([7, { apple: 1 }, 'cave'])
    })

    await it('is seen and heard, follows me with its picture and goes by my keys', async () => {
      const { cave, go, hold, frame, heroOf: here } = await met()
      await go()
      const hasMood = cave.world.entities.some(({ name, isActive }) => name === 'mood' && isActive)
      const films = SessionState.get(cave, PlayerSessionComponent)?.films
      expect([cave.isOutOfSight, hasMood, films === here(ME)]).toStrictEqual([false, true, true])
      const { x } = here(ME).pos
      hold(ME, [-1, 0])
      frame(10)
      expect(here(ME).pos.x < x).toBe(true)
    })

    await it('is saved from then on, with everybody', async () => {
      const { go, save, engine } = await met()
      const before = engine.getRuntimeSnapshot()
      await go()
      const { mapName, playTimeMs, record } = await save()
      expect([mapName, playTimeMs > 0]).toStrictEqual(['Cave', true])
      expect([ME, SECOND].map((id) => record.players[id].mapId)).toStrictEqual(['cave', 'cave'])
      expect(record.world.flags).toStrictEqual(before?.flags)
    })

    await it('leads out again like any other, for everybody on it', async () => {
      const { go, engine, scene, cave, frame } = await met()
      await go()
      await engine.loadMap('room', { keepRuntimeMode: true })
      frame(2)
      expect(scene() === cave).toBe(false)
      expect([heroesIn(scene()).map(whose).sort(), livingMaps(engine.excalibur).length]).toStrictEqual([
        [ME, SECOND].sort(),
        1,
      ])
    })

    await it('stands still when the run is paused, until it goes on', async () => {
      const { scene, engine } = await met()
      pauseRun(scene())
      await engine.loadMap('cave', { keepRuntimeMode: true })
      expect(isRunPaused(scene())).toBe(true)
    })

    await it('goes on beside the screen when it cannot be shown, stepped once and with whoever is on it', async () => {
      const { cave, engine, frame, scene } = await met()
      const { loader } = engine as unknown as { loader: ProjectLoader }
      const excalibur = engine.excalibur as unknown as { goToScene(key: string): Promise<void> }
      const { goToScene } = excalibur
      excalibur.goToScene = () => Promise.reject(new Error('no picture'))
      expect(await engine.loadMap('cave', { keepRuntimeMode: true }).catch(() => 'failed')).toBe('failed')
      excalibur.goToScene = goToScene
      expect([loader.mapElsewhere('cave') === cave, isPutAway(cave), mapEventsOf(cave)?.isShown]).toStrictEqual([
        true,
        false,
        false,
      ])
      let steps = 0
      cave.on('preupdate', () => steps++)
      frame(3)
      expect([steps, cave.isOutOfSight, heroesIn(cave).map(whose)]).toStrictEqual([3, true, [SECOND]])
      // The next try finds it as it was.
      await engine.loadMap('cave', { keepRuntimeMode: true })
      expect([scene() === cave, livingMaps(engine.excalibur).length]).toStrictEqual([true, 1])
    })
  })
}
