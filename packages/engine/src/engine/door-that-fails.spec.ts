/** The other side of a door cannot be shown: everybody stays where they are, and the run goes on. */

import { describe, expect, it } from '@gjsify/unit'
import type { Scene } from 'excalibur'
import { DoorTakenComponent, GameSaveStateComponent, SaveSessionComponent } from '../components/index.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroesIn } from '../services/heroes.ts'
import { isPutAway, livingMaps } from '../services/scene-life.ts'
import { MapEvents, mapEventsOf } from '../utils/engine-bus.ts'
import type { RunRecord } from '../utils/run-record.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { door, play, SECOND } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

type Game = Awaited<ReturnType<typeof run>>

/** Two of us are in the room, and what is shown next fails, after Excalibur has turned to it. */
async function run() {
  const game = await play([SECOND], {
    things: [door('way', [5, 3], 'cave'), { id: 'crate', at: [2, 2], components: [{ type: 'collision' }] }],
  })
  const excalibur = game.engine.excalibur as unknown as {
    currentScene: Scene
    currentSceneName: string
    scenes: Record<string, Scene>
    goToScene(key: string): Promise<void>
  }
  const { goToScene } = excalibur
  const room = game.scene()
  const { loader } = game.engine as unknown as { loader: ProjectLoader }
  const cave = await game.engine.gameProjectResource?.loadMap('cave')
  if (cave) cave.mapData.backgroundColor = '#112233'
  const colour = () => [loader.activeMapBackgroundColor, String(game.engine.excalibur.backgroundColor)]
  const colourBefore = colour()
  return {
    ...game,
    room,
    loader: loader as unknown as { memory: RunRecord; sounds: { service: unknown } },
    /** Excalibur draws on while it goes from one scene to the next. */
    async withFrameBetween(change: () => Promise<unknown>) {
      excalibur.goToScene = async (key) => {
        await goToScene.call(excalibur, key)
        if (key !== 'root') game.frame()
      }
      await change()
      excalibur.goToScene = goToScene
    },
    async failing(change: () => Promise<unknown>) {
      excalibur.goToScene = async (key) => {
        if (key === 'root' || excalibur.scenes[key] === room) return goToScene.call(excalibur, key)
        Object.assign(excalibur, { currentScene: excalibur.scenes[key], currentSceneName: key })
        throw new Error('no picture')
      }
      await change()
      excalibur.goToScene = goToScene
      await game.arrived()
      expect(colour()).toStrictEqual(colourBefore)
    },
  }
}

/** What a run changes on the map itself: the crate is in the way, and the water open. */
const ofTheRun = ({ mapResource }: Game['room']) => [
  mapResource.getTileMapForPlane('ground')?.getTile(2, 2)?.isSolid,
  mapResource.isSwimming,
]

/** Nothing of what the run is made of got lost. */
async function goesOn({ room, scene, engine, loader, frame, walk, heroOf, save, places, hp }: Game): Promise<void> {
  expect([scene() === room, isPutAway(room), livingMaps(engine.excalibur).length]).toStrictEqual([true, false, 1])
  expect([engine.currentMapId, heroesIn(room).map(whose)]).toStrictEqual(['room', [ME, SECOND]])
  expect(room.mapEvents instanceof MapEvents && room.mapEvents.holds(ME)).toBe(true)
  expect(SessionState.get(room, GameSaveStateComponent)?.run === loader.memory).toBe(true)
  const time = () => SessionState.get(room, SaveSessionComponent)?.playTimeMs ?? 0
  const before = time()
  frame(1, 100)
  expect(Math.round(time() - before)).toBe(100)
  const [x] = tileOf(heroOf(ME))
  walk(ME, [1, 0], 20)
  expect(tileOf(heroOf(ME))[0] > x).toBe(true)
  const { mapName, record } = await save()
  expect([mapName, record.players[ME].tileX]).toStrictEqual(['Room', places()[0][0]])
  expect([hp(ME), hp(SECOND)]).toStrictEqual([4, 5])
  expect(ofTheRun(room)).toStrictEqual([true, true])
}

export default async () => {
  await describe('a door whose other side cannot be shown', async () => {
    if (!DOM_AVAILABLE) return

    await it('leaves everybody where they are, and works the next time', async () => {
      const game = await run()
      const { failing, hurt, put, walk, scene, room, engine, arrived } = game
      hurt(ME, 1)
      put(ME, [5, 4])
      await failing(async () => {
        walk(ME, [0, -1], 16)
        await arrived()
      })
      expect(SessionState.get(room, DoorTakenComponent)).toBe(null)
      await goesOn(game)
      put(ME, [5, 4])
      walk(ME, [0, -1], 16)
      await arrived()
      expect([engine.currentMapId, isPutAway(room), heroesIn(scene()).map(whose)]).toStrictEqual([
        'cave',
        true,
        [ME, SECOND],
      ])
    })

    await it('does so when it leads back into the same map', async () => {
      const game = await run()
      const { failing, withFrameBetween, hurt, engine, scene, room, frame } = game
      hurt(ME, 1)
      await failing(() => engine.loadMap('room', { keepRuntimeMode: true }).catch(() => {}))
      await goesOn(game)
      expect(game.entities().filter(({ name }) => name.startsWith('room:')).length > 0).toBe(true)
      await withFrameBetween(() => engine.loadMap('room', { keepRuntimeMode: true }))
      frame()
      expect(scene() === room).toBe(false)
      expect(mapEventsOf(room)?.isClosed).toBe(true)
      expect(ofTheRun(scene())).toStrictEqual([true, true])
      // The new one took the crate's tile as it is without a run.
      engine.setRuntimeMode(false)
      frame()
      expect(ofTheRun(scene())).toStrictEqual([false, false])
    })

    await it('is like a save that cannot be shown', async () => {
      const game = await run()
      const { failing, hurt, save, engine, loader } = game
      const file = await save()
      hurt(ME, 1)
      let ended = 0
      const sound = { isReady: false, dispose: () => ended++ }
      loader.sounds.service = sound
      const project = engine.gameProjectResource
      if (project) project.data.name = 'Edited meanwhile'
      await failing(() => engine.loadSave(file))
      expect([loader.sounds.service === sound, ended]).toStrictEqual([true, 0])
      expect((await save()).projectName).toBe(file.projectName)
      await goesOn(game)
      await engine.loadSave(file)
      expect([loader.sounds.service, ended]).toStrictEqual([null, 1])
    })
  })
}
