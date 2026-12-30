/**
 * A map nobody at this device sees is played all the same: without the systems
 * that are there for eyes, ears and hands the whole story of a shipped game goes
 * on, its player at another device, and what is remembered of it is the same.
 */

import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter, Keys } from 'excalibur'
import { DialogueStateComponent, type GameSaveRecord } from '../components/index.ts'
import { BUILT_IN_GAME_SYSTEMS } from '../game-systems/registry.ts'
import { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { GAME, playToTheKing } from '../utils/harvest-game.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, playthrough, read } from '../utils/shipped-game.fixture.ts'

/** The systems of a scene, by what they say they are there for; those of the editor say nothing. */
function systemsIn(isOutOfSight: boolean): { name: string; kind: string | undefined }[] {
  const mapResource = new MapResource('kitchen.json', { headless: true })
  const _mapData = read<MapData>(`${GAME}/maps/kitchen.json`)
  Object.assign(mapResource as unknown as Record<string, unknown>, { _mapData, spriteSetResources: new Map() })
  const gameSystems = Object.values(BUILT_IN_GAME_SYSTEMS)
  const scene = new MapScene(mapResource, new EventEmitter<EngineEventMap>(), { gameSystems, isOutOfSight })
  return scene.world.systemManager.systems.map((system) => ({
    name: system.constructor.name,
    kind: (system as { kind?: string }).kind,
  }))
}

/** What the story has come to. Where somebody stands and how often they were hit is chance. */
function storyOf(record: GameSaveRecord | undefined) {
  const { flags, mapMood, mapMusic } = record?.world ?? {}
  const { bag, gold, equipped } = record?.players.me ?? {}
  return { flags, mapMood, mapMusic, bag, gold, equipped }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a map nobody here sees', async () => {
    await it('has every system the run needs, and none for eyes, ears and hands', async () => {
      const seen = systemsIn(false)
      const unseen = systemsIn(true)
      expect(seen.some(({ kind }) => kind === 'senses')).toBe(true)
      expect(unseen.filter(({ kind }) => kind)).toStrictEqual(
        seen.filter(({ kind }) => kind === 'shows' || kind === 'decides'),
      )
      expect(unseen.map(({ name }) => name)).not.toContain('PointerGestureSystem')
      expect(unseen.map(({ name }) => name)).toContain('ObjectSpawnSystem')
    })

    await it('has each class once, and none that hears or says anything before it begins', async () => {
      // A map that comes into sight is given what it lacks by class, and what it has is built and dropped.
      const names = systemsIn(false).map(({ name }) => name)
      expect(names.filter((name, i) => names.indexOf(name) !== i)).toStrictEqual([])
      const touched: string[] = []
      const events = new Proxy(new EventEmitter<EngineEventMap>(), {
        get(bus, key) {
          touched.push(String(key))
          return Reflect.get(bus, key)
        },
      })
      const mapResource = new MapResource('kitchen.json', { headless: true })
      const ctx = { events, mapResource, entityLibrary: [], config: {}, localPlayerId: 'me', componentRegistry: {} }
      const built = Object.values(BUILT_IN_GAME_SYSTEMS).flatMap((spec) => spec.runtime(ctx))
      expect(built.length > 40).toBe(true)
      expect(touched).toStrictEqual([])
    })

    await it('hears no key of this device', async () => {
      /** Whether a text is still open after somebody here has pressed the key for it again and again. */
      const press = async (isOutOfSight: boolean) => {
        const { scene, events, frame, held } = await open(GAME, { mapId: 'inn', isOutOfSight })
        frame(3)
        events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hm.' } as never)
        for (let i = 0; i < 40; i++) {
          held.clear()
          if (i % 2) held.add(Keys.Enter)
          frame()
        }
        return SessionState.get(scene, DialogueStateComponent) !== null
      }
      expect([await press(false), await press(true)]).toStrictEqual([false, true])
    })

    await it('plays the whole story with its lists, fights and shops, and remembers the same', async () => {
      const play = async (isOutOfSight: boolean) => {
        const game = await playthrough(GAME, { isOutOfSight })
        await playToTheKing(game)
        return { story: storyOf(game.here.save()), mapId: game.mapId, tasks: game.here.tasks() }
      }
      const seen = await play(false)
      expect(await play(true)).toStrictEqual(seen)
    })
  })
}
