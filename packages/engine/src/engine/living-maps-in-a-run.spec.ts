/** Which maps are played, and what asks all of them: somebody who has no hero on this one may have one on another. */

import { describe, expect, it } from '@gjsify/unit'
import { Entity, Scene } from 'excalibur'
import { emptyPlayerRecord, GameSaveStateComponent, PlayerComponent } from '../components/index.ts'
import type { Engine } from '../engine.ts'
import { friendsOf } from '../format/save-record.ts'
import { MapScene, type MapSceneOptions } from '../scenes/map.scene.ts'
import { bringToLife, livingMaps, mapsOfRun, putAway } from '../services/scene-life.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import type { EngineBus } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open } from './played-project.ts'
import { play, SECOND } from './seated-rig.ts'
import { ME } from './two-heroes-rig.ts'

const FRIEND = { mapId: 'room', placementId: 'ann', entityId: 'ann' }

/** Another map of the run, with the hero of `playerId` on it and nothing else. */
function elsewhere({ excalibur }: Engine, playerId: string) {
  const scene = new Scene()
  scene.engine = excalibur
  scene.world.add(new Entity([new PlayerComponent(playerId)]))
  bringToLife(excalibur, scene)
  return { end: () => putAway(excalibur, scene) }
}

export default async () => {
  await describe('the maps that are played', async () => {
    if (!DOM_AVAILABLE) return

    await it('are the one a door leads to, and no more the one it leads out of', async () => {
      const { engine, scene } = await open()
      const { excalibur } = engine
      const room = scene()
      expect(livingMaps(excalibur)).toStrictEqual([room])
      const goTo = excalibur.goToScene.bind(excalibur)
      let during: readonly Scene[] = []
      excalibur.goToScene = async (key: string) => {
        during = livingMaps(excalibur)
        await goTo(key)
      }
      await engine.loadMap('cave')
      const cave = scene()
      expect(cave === room).toBe(false)
      // The heroes of the new one stand up inside the switch, and must not find themselves on the old one.
      expect([during.length, during[0] === cave]).toStrictEqual([1, true])
      expect([livingMaps(excalibur).length, livingMaps(excalibur)[0] === cave]).toStrictEqual([1, true])
      await engine.loadMap('cave')
      expect([livingMaps(excalibur).length, livingMaps(excalibur)[0] === scene()]).toStrictEqual([1, true])
      expect(scene() === cave).toBe(false)
    })

    await it('do not count one that could not be shown', async () => {
      const { engine, scene } = await open()
      const { excalibur } = engine
      const room = scene()
      excalibur.goToScene = async () => {
        throw new Error('no picture')
      }
      expect(await engine.loadMap('cave').catch(() => 'failed')).toBe('failed')
      expect([livingMaps(excalibur).length, livingMaps(excalibur)[0] === room]).toStrictEqual([1, true])
    })

    await it('are of one engine, and a scene without any is a run of its own', async () => {
      const [one, other] = [new Scene(), new Scene()]
      const [here, there] = [{}, {}]
      bringToLife(here, one)
      bringToLife(here, one)
      bringToLife(there, other)
      expect([livingMaps(here).length, livingMaps(there).length]).toStrictEqual([1, 1])
      expect(mapsOfRun(one)[0] === one).toBe(true)
    })
  })

  await describe('somebody whose hero stands on another map', async () => {
    if (!DOM_AVAILABLE) return

    await it('gets no second one here, and one as soon as that map is not played any more', async () => {
      const { engine, find, sit, frame } = await play([])
      const other = elsewhere(engine, SECOND)
      sit(SECOND)
      frame(3)
      expect(find(SECOND)).toBe(undefined)
      other.end()
      frame(3)
      expect(find(SECOND)).toBeDefined()
    })

    await it('keeps their friends', async () => {
      const { engine, scene, sit, frame, player } = await play([])
      const other = elsewhere(engine, SECOND)
      sit(SECOND)
      SessionState.get(scene(), GameSaveStateComponent)?.commit(({ players }) => {
        players[SECOND] = { ...emptyPlayerRecord(), friend: FRIEND }
      })
      const friends = () => [ME, SECOND].map((id) => friendsOf(player(id) ?? emptyPlayerRecord()).length)
      frame(3)
      expect(friends()).toStrictEqual([0, 1])
      sit()
      other.end()
      frame(3)
      expect(friends()).toStrictEqual([1, 0])
    })
  })

  await describe('a copy of the game that is taken while two maps are played', async () => {
    if (!DOM_AVAILABLE) return

    await it('leaves both their tiles, so walls stay walls, and forgets those of a map nobody is on', async () => {
      const { engine } = await open(({ cave }) => {
        cave.layers[0].sprites = [
          { x: 1, y: 1, spriteSetId: 'terrain', spriteId: 0, solid: true },
          { x: 2, y: 1, spriteSetId: 'terrain', spriteId: 0, solid: false },
        ]
      })
      const cave = await engine.gameProjectResource?.loadMap('cave')
      if (!cave) throw new Error('no cave')
      const { loader } = engine as unknown as { loader: { sceneOptions(): MapSceneOptions } }
      const second = new MapScene(cave, (engine.events as EngineBus).forMap(), loader.sceneOptions())
      cave.addToScene(second)
      bringToLife(engine.excalibur, second)
      const ground = cave.getTileMapForPlane('ground')
      const giveAway = () => {
        for (const { id } of engine.gameProjectResource?.data.maps ?? []) engine.releaseMap(id)
      }
      const walls = () => [1, 2].map((tileX) => isTileOpen(cave, tileX, 1))
      expect(walls()).toStrictEqual([false, true])
      giveAway()
      expect(ground !== undefined && cave.getTileMapForPlane('ground') === ground).toBe(true)
      expect(ground?.scene === second).toBe(true)
      expect(walls()).toStrictEqual([false, true])
      putAway(engine.excalibur, second)
      giveAway()
      expect(cave.getTileMapForPlane('ground')).toBe(undefined)
    })
  })
}
