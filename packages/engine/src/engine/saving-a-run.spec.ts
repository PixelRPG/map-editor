/**
 * Saving a game that is played: who may, when, into which slot, and what is
 * in the file. The store is a double that keeps what it is given; the real
 * ones have specs of their own.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Entity } from 'excalibur'
import {
  ActionRunComponent,
  DialogueStateComponent,
  GameSaveStateComponent,
  SightComponent,
  TileTransformComponent,
  TitleStateComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { captureSnapshot } from '../services/save-snapshot.ts'
import { type SaveReplace, type SaveSlotId, type SaveStore, SaveWrite } from '../services/save-store.ts'
import { AUTOSAVE_GAP_MS } from '../systems/moment-save.system.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { ActionData, EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { steeringOf } from '../utils/heroes.fixture.ts'
import { DOM_AVAILABLE, hero, open, place } from './played-project.ts'

interface Written {
  slotId: SaveSlotId
  file: SaveFile
  replace?: SaveReplace
}

/** Everything a tick set going has settled. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function play(options: { store?: boolean; run?: boolean } = {}) {
  const game = await open()
  // The things that start by themselves would be in the way.
  for (const map of Object.values(game.maps)) map.objectPlacements = []
  const plain = hero('h1', 2)
  const components = [...plain.components, { type: 'stats', maxHp: 5 }]
  applyEntityUpsert(game.data, { ...plain, components } as EntityDefinition)
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: false } })
  await game.engine.loadMap('room')

  const written: Written[] = []
  const answers: string[] = []
  const store = {
    answer: SaveWrite.Written as SaveWrite,
    async write(slotId: SaveSlotId, file: SaveFile, replace?: SaveReplace) {
      written.push({ slotId, file: structuredClone(file), replace })
      return this.answer
    },
  }
  if (options.store !== false) game.engine.setSaveStore(() => store as unknown as SaveStore)
  const { events } = game.engine
  events.on(EngineEvent.SAVE_WRITTEN, ({ slotId, savedAt }) => {
    answers.push(`${slotId} ${savedAt === written.at(-1)?.file.savedAt ? 'written' : 'with another time'}`)
  })
  events.on(EngineEvent.SAVE_FAILED, ({ slotId, reason }) => void answers.push(`${slotId} ${reason}`))
  if (options.run !== false) {
    game.engine.setRuntimeMode(true)
    game.tick()
  }

  return {
    ...game,
    store,
    written,
    answers,
    request: (slotId: SaveSlotId, replace?: SaveReplace) =>
      game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId, ...(replace && { replace }) }),
    /** A thing on the map whose list begins now. */
    start(actions: Record<string, unknown>[], id = 'bed') {
      const list = actions.map((action, i) => ({ id: `${i}`, ...action })) as ActionData[]
      const definition = { id, name: id, components: [{ type: 'actions', actions: list }] }
      const scene = game.scene()
      scene.spawnPlacement({ id, layerId: 'ground', tileX: 5, tileY: 5, inline: definition } as never)
      const bed = game.entities().at(-1)
      game.engine.mapEvents?.emit(EngineEvent.TRIGGER_FIRED, { entityId: bed?.id ?? -1, by: 'action-button' })
    },
    read: () => game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_CLOSED, {} as never),
    door: (mapId: string, tileX = 3, tileY = 2) =>
      game.engine.loadMap(mapId, { keepRuntimeMode: true, spawnOverride: { tileX, tileY, facing: 'left' } }),
    hurt: (amount: number) =>
      game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.heroes()[0]), amount }),
  }
}

const TEXT = { type: 'show-text', text: 'Good night' }
const SAVE = { type: 'save-game' }
const count = (amount: number) => ({ type: 'change-counter', flag: 'count', amount })
const teleport = (targetMapId: string) => ({ type: 'teleport', targetMapId, targetTileX: 1, targetTileY: 4 })

type Rig = Awaited<ReturnType<typeof play>>

export default async () => {
  await describe('saving a run — on request', async () => {
    if (!DOM_AVAILABLE) return

    await it('writes the header and a fresh capture, and answers with the time in the file', async () => {
      const game = await play()
      game.hurt(2)
      game.request('2')
      expect(game.written).toHaveLength(0)
      await settled()
      expect(game.answers).toStrictEqual(['2 written'])
      const [{ slotId, file, replace }] = game.written
      expect([slotId, replace]).toStrictEqual(['2', undefined])
      const { record, savedAt, ...header } = file
      expect(header).toStrictEqual({
        projectId: 'p',
        projectName: 'P',
        mapName: 'Room',
        playTimeMs: 0,
        playerId: 'local',
      })
      expect(Number.isNaN(Date.parse(savedAt ?? ''))).toBe(false)
      expect(record).toStrictEqual(captureSnapshot(game.scene(), game.scene().componentRegistry, 'local'))
      expect(record.players.local.components).toStrictEqual({ stats: { hp: 3, outOf: 5, level: 1, exp: 0 } })
    })

    await it('names the map as the project does, never by its id', async () => {
      const game = await play()
      const written = async () => {
        game.request('1')
        await settled()
        return game.written.at(-1)?.file.mapName
      }
      const start = async (inProject: string | undefined, inFile: string | undefined) => {
        Object.assign(game.data.maps[0], { name: inProject })
        Object.assign(game.maps.room, { name: inFile })
        game.engine.setRuntimeMode(false)
        await game.engine.loadMap('room')
        game.engine.setRuntimeMode(true)
        game.tick()
        return written()
      }
      expect(await start('The hall', 'room')).toBe('The hall')
      expect(await start(undefined, 'Old hall')).toBe('Old hall')
      expect(await start(undefined, undefined)).toBe('')
    })

    await it('writes once for two requests in a tick, with the permission either of them had', async () => {
      const game = await play()
      game.request('1', SaveWrite.HoldsNewer)
      game.request('1')
      game.request('3')
      await settled()
      expect(game.written.map(({ slotId, replace }) => [slotId, replace])).toStrictEqual([
        ['1', SaveWrite.HoldsNewer],
        ['3', undefined],
      ])
      game.request('1')
      await settled()
      expect(game.written).toHaveLength(3)
    })

    await it('says why there is no save, and writes nothing', async () => {
      const game = await play()
      const answer = async () => {
        game.answers.length = 0
        game.request('1')
        await settled()
        return game.answers.join()
      }
      game.start([TEXT])
      expect(await answer()).toBe('1 busy')
      game.read()
      game.tick()
      expect(await answer()).toBe('1 written')
      game.hurt(9)
      expect(await answer()).toBe('1 defeated')
      game.engine.setGuest(true)
      expect(await answer()).toBe('1 guest')
      game.engine.setRuntimeMode(false)
      expect(await answer()).toBe('1 no-run')
      expect(game.written).toHaveLength(1)
    })

    await it('passes on what the store says', async () => {
      const game = await play()
      for (const answer of [SaveWrite.HoldsNewer, SaveWrite.HoldsDamaged, SaveWrite.Failed]) {
        game.store.answer = answer
        game.request('1')
        await settled()
        expect(game.answers.pop()).toBe(`1 ${answer}`)
      }
      game.store.write = async () => {
        throw new Error('a store must not do this')
      }
      game.request('1')
      await settled()
      expect(game.answers).toStrictEqual(['1 failed'])
    })

    await it('cannot save in a test run of a host that set no store', async () => {
      const game = await play({ store: false })
      expect(game.engine.saveStore).toBe(null)
      game.request('1')
      game.start([SAVE])
      await settled()
      await game.door('cave')
      await settled()
      expect(game.answers).toStrictEqual(['1 no-store', 'auto no-store', 'auto no-store'])
    })
  })

  await describe('saving a run — a rest point in a list', async () => {
    if (!DOM_AVAILABLE) return

    await it('saves when the whole list is over, with what came after the step', async () => {
      const game = await play()
      game.start([SAVE, TEXT, count(4), SAVE])
      await settled()
      expect(game.written).toHaveLength(0)
      game.read()
      game.tick()
      await settled()
      expect(game.answers).toStrictEqual(['auto written'])
      expect(game.written[0].file.record.world.flags.count).toBe(4)
    })

    await it('saves after a list that never waits, and one that stops early', async () => {
      const game = await play()
      game.start([SAVE, count(1)])
      await settled()
      game.start([SAVE, { type: 'stop' }, count(1)], 'other')
      await settled()
      expect(game.written.map(({ file }) => file.record.world.flags.count)).toStrictEqual([1, 1])
    })

    await it('saves once on the other side when the list ends in a door, also one on the same map', async () => {
      for (const [target, mapName] of [
        ['cave', 'Cave'],
        ['room', 'Room'],
      ]) {
        const game = await play()
        game.start([SAVE, count(2), teleport(target)])
        await settled()
        expect(game.written).toHaveLength(0)
        await game.engine.loadMap(target, { keepRuntimeMode: true, spawnOverride: { tileX: 1, tileY: 4 } })
        await settled()
        expect(game.answers).toStrictEqual(['auto written'])
        const [{ slotId, file }] = game.written
        const { mapId, tileX, tileY } = file.record.players.local
        expect([slotId, file.mapName, mapId, tileX, tileY]).toStrictEqual(['auto', mapName, target, 1, 4])
        expect(file.record.world.flags.count).toBe(2)
      }
    })

    await it('saves here when the door leads nowhere', async () => {
      const game = await play()
      game.start([SAVE, teleport('gone')])
      await settled()
      expect(game.written).toHaveLength(0)
      game.engine.events.emit(EngineEvent.ERROR, { message: 'Teleport to "gone" failed' })
      await settled()
      expect(game.written.map(({ file }) => file.mapName)).toStrictEqual(['Room'])
    })

    await it('is not lost when a door is entered while the list still runs', async () => {
      const game = await play()
      game.start([SAVE, TEXT])
      await game.door('cave')
      await settled()
      expect(game.written.map(({ slotId, file }) => [slotId, file.mapName])).toStrictEqual([['auto', 'Cave']])
    })

    await it('ends with the run', async () => {
      const game = await play()
      game.start([SAVE, TEXT])
      game.engine.setRuntimeMode(false)
      await settled()
      game.engine.setRuntimeMode(true)
      game.tick()
      await settled()
      game.start([SAVE, TEXT], 'other')
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.tick()
      await settled()
      expect([game.written.length, game.answers.length]).toStrictEqual([0, 0])
    })
  })

  await describe('saving a run — a calm moment', async () => {
    if (!DOM_AVAILABLE) return
    const GAP_FRAMES = Math.ceil(AUTOSAVE_GAP_MS / 16) + 20
    const got = (game: Rig) => game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1 })
    // This rig answers for the box, so it takes it away too.
    const closeText = (game: Rig) => {
      SessionState.unset(game.scene(), DialogueStateComponent)
      game.read()
    }
    const after = async (game: Rig, frames: number) => {
      game.frame(frames)
      await settled()
      return game.answers.length
    }

    await it('saves what was got, with all hearts, and not again for a while', async () => {
      const game = await play()
      game.hurt(2)
      got(game)
      expect(await after(game, 3)).toBe(1)
      const { bag, components } = game.written[0].file.record.players.local
      expect([game.answers[0], bag, components]).toStrictEqual([
        'auto written',
        { apple: 1 },
        { stats: { outOf: 5, level: 1, exp: 0 } },
      ])
      expect(await after(game, GAP_FRAMES)).toBe(1)
      got(game)
      got(game)
      expect(await after(game, 20)).toBe(2)
      got(game)
      expect(await after(game, 60)).toBe(2)
      expect(await after(game, GAP_FRAMES)).toBe(3)
    })

    await it('waits for the end of a text, and until no enemy is near', async () => {
      const game = await play()
      game.start([TEXT])
      got(game)
      expect(await after(game, 40)).toBe(0)
      const { x, y } = game.engine.getRuntimeSnapshot()?.playerTile ?? { x: 0, y: 0 }
      const foe = new Entity([new SightComponent(0), new TileTransformComponent(x, y + 3, 'ground')])
      game.scene().add(foe)
      closeText(game)
      expect(await after(game, 40)).toBe(0)
      foe.get(TileTransformComponent)!.tileY += 1
      expect(await after(game, 40)).toBe(1)
    })

    await it('is not on the title page, where nobody has played yet', async () => {
      const game = await play()
      SessionState.set(game.scene(), new TitleStateComponent())
      game.engine.saveOnLeaving()
      await settled()
      expect(game.answers).toStrictEqual([])
    })

    await it('saves at once for a player who leaves, once, also in a pause, but not in a text or after the end', async () => {
      const game = await play()
      const leave = () => game.engine.saveOnLeaving()
      game.start([TEXT])
      leave()
      expect(await after(game, 1)).toBe(0)
      closeText(game)
      game.tick()
      game.engine.pauseRun()
      leave()
      leave()
      await settled()
      expect(game.answers).toStrictEqual(['auto written'])
      game.engine.resumeRun()
      await after(game, 2)
      got(game)
      leave()
      await settled()
      expect(game.answers).toHaveLength(2)
      await after(game, GAP_FRAMES)
      game.start([{ type: 'end-game' }], 'end')
      game.tick()
      leave()
      await settled()
      expect(game.answers).toHaveLength(2)
    })
  })

  await describe('saving a run — a walk', async () => {
    if (!DOM_AVAILABLE) return
    const AUTO = (game: Rig) => game.written.filter(({ slotId }) => slotId === 'auto')
    const walk = (game: Rig, key: string | null, frames: number) => {
      const keys = game.scene().engine.input as unknown as Record<string, unknown>
      keys.keyboard = { isHeld: (held: string) => held === key, wasPressed: () => false }
      game.frame(frames)
    }
    const saved = (game: Rig) => {
      const { mapId, tileX, tileY, facing } = AUTO(game).at(-1)?.file.record.players.local ?? {}
      return { mapId, tile: { x: tileX, y: tileY }, facing }
    }

    await it('is in the save of a player who leaves right after it, also right after another save', async () => {
      const game = await play()
      game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1 })
      game.frame(3)
      await settled()
      expect(AUTO(game)).toHaveLength(1)
      const before = saved(game)
      walk(game, 'ArrowDown', 60)
      walk(game, null, 2)
      const here = { mapId: 'room', tile: game.engine.getRuntimeSnapshot()?.playerTile, facing: 'down' }
      expect(here).not.toStrictEqual(before as never)
      // A walk alone is no reason to save.
      await settled()
      expect(AUTO(game)).toHaveLength(1)
      game.engine.saveOnLeaving()
      game.engine.saveOnLeaving()
      await settled()
      expect(AUTO(game)).toHaveLength(2)
      expect(saved(game)).toStrictEqual(here as never)
      // Only a turn is something to keep too.
      walk(game, 'ArrowUp', 1)
      game.engine.saveOnLeaving()
      await settled()
      expect(AUTO(game)).toHaveLength(3)
      expect(saved(game).facing).toBe('up')
    })

    await it('changes no revision, so nobody looks at the record again for it', async () => {
      const game = await play()
      game.frame(3)
      const store = SessionState.get(game.scene(), GameSaveStateComponent)
      const revision = store?.revision
      let told = 0
      SessionState.subscribe(game.scene(), GameSaveStateComponent, () => void told++)
      told = 0
      const from = game.engine.getRuntimeSnapshot()?.playerTile
      walk(game, 'ArrowDown', 60)
      expect(game.engine.getRuntimeSnapshot()?.playerTile).not.toStrictEqual(from as never)
      expect(store?.players.local.tileY).toBe(game.engine.getRuntimeSnapshot()?.playerTile?.y)
      expect([store?.revision, told]).toStrictEqual([revision, 0])
    })
  })

  await describe('saving a run — after a door', async () => {
    if (!DOM_AVAILABLE) return

    await it('saves by itself on another map, before the hero takes a step', async () => {
      const game = await play()
      await settled()
      expect(game.written).toHaveLength(0)
      game.hurt(3)
      await game.door('cave')
      await settled()
      expect(game.answers).toStrictEqual(['auto written'])
      const { mapId, tileX, tileY, facing, components } = game.written[0].file.record.players.local
      expect([mapId, tileX, tileY, facing]).toStrictEqual(['cave', 3, 2, 'left'])
      expect(components).toStrictEqual({ stats: { hp: 2, outOf: 5, level: 1, exp: 0 } })
      expect(game.written[0].replace).toBeUndefined()
    })

    await it('does not for a door inside one map, nor for a map opened in the editor', async () => {
      const game = await play()
      await game.door('room')
      game.engine.setRuntimeMode(false)
      await game.engine.loadMap('cave')
      game.engine.setRuntimeMode(true)
      game.tick()
      await settled()
      expect([game.written.length, game.answers.length]).toStrictEqual([0, 0])
    })

    await it('waits for a list that is already running there', async () => {
      const game = await play()
      const begin = game.engine.events.on(EngineEvent.MAP_LOADED, () => game.start([TEXT, count(3)]))
      await game.door('cave')
      begin.close()
      await settled()
      expect(game.entities().some((entity) => entity.has(ActionRunComponent))).toBe(true)
      expect(game.written).toHaveLength(0)
      game.read()
      game.tick()
      await settled()
      expect(game.written.map(({ file }) => file.record.world.flags.count)).toStrictEqual([3])
    })

    await it('waits for the lists of that map to begin, and is dropped by Stop meanwhile', async () => {
      const game = await play()
      const components = [
        { type: 'trigger', on: 'auto' },
        { type: 'actions', actions: [{ id: 'c', ...count(1) }] },
      ]
      applyEntityUpsert(game.data, { id: 'intro', name: 'Intro', components } as EntityDefinition)
      game.maps.cave.objectPlacements = [place('intro', 1), place('again', 2, 'intro')]
      // A run keeps the things it began with.
      game.engine.setRuntimeMode(false)
      await game.engine.loadMap('room')
      game.engine.setRuntimeMode(true)
      game.tick()
      const arrive = async () => {
        await game.door('cave')
        await settled()
        expect(game.written).toHaveLength(0)
      }
      const run = async () => {
        for (let i = 0; i < 6; i++) game.tick()
        await settled()
      }
      await arrive()
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      await run()
      expect(game.answers).toStrictEqual([])

      await game.engine.loadMap('room', { keepRuntimeMode: true })
      await settled()
      game.written.length = 0
      await arrive()
      await run()
      const [{ file }, ...more] = game.written
      expect([more.length, file.mapName, file.record.world.wentOff?.cave]).toStrictEqual([
        0,
        'Cave',
        ['intro', 'again'],
      ])
    })

    await it('fails quietly where a newer save is, and in the game of somebody else', async () => {
      const game = await play()
      game.store.answer = SaveWrite.HoldsNewer
      await game.door('cave')
      await settled()
      game.engine.setGuest(true)
      await game.door('room')
      await settled()
      expect(game.answers).toStrictEqual(['auto holds-newer', 'auto guest'])
      expect(game.written.map(({ replace }) => replace)).toStrictEqual([undefined])
    })
  })

  await describe('saving a run — what the record knows', async () => {
    if (!DOM_AVAILABLE) return

    await it('knows where the hero stands before the first step, and which way they turned', async () => {
      const game = await play()
      const where = () => {
        const { mapId, tileX, tileY, facing } = game.engine.getRuntimeSnapshot()?.players.local ?? {}
        return { mapId, tile: { x: tileX, y: tileY }, facing }
      }
      expect(where()).toStrictEqual({
        mapId: 'room',
        tile: game.engine.getRuntimeSnapshot()?.playerTile,
        facing: 'down',
      } as never)
      const tilesEntered: unknown[] = []
      game.engine.events.on(EngineEvent.PLAYER_TILE_CHANGED, (tile) => void tilesEntered.push(tile))
      await game.door('cave')
      expect(where()).toStrictEqual({ mapId: 'cave', tile: { x: 3, y: 2 }, facing: 'left' })
      game.tick()

      const at = (game.heroes()[0] as Actor).pos.x
      const keys = game.scene().engine.input as unknown as Record<string, unknown>
      keys.keyboard = { isHeld: (key: string) => key === 'ArrowUp', wasPressed: () => false }
      game.tick()
      expect(steeringOf(game.scene())?.moveY).toBe(-1)
      expect((game.heroes()[0] as Actor).pos.x).toBe(at)
      expect(where()).toStrictEqual({ mapId: 'cave', tile: { x: 3, y: 2 }, facing: 'up' })
      // Standing there is no step: nothing on the tile may go off.
      expect(tilesEntered).toHaveLength(0)
    })

    await it('counts the time that was played: not a pause, on through a door, anew in a new run', async () => {
      const game = await play()
      const played = async () => {
        game.request('1')
        await settled()
        return game.written.at(-1)?.file.playTimeMs
      }
      game.frame(10)
      expect(await played()).toBe(160)
      game.engine.pauseRun()
      game.frame(10)
      expect(await played()).toBe(160)
      game.engine.resumeRun()
      await game.door('cave')
      game.frame(5)
      expect(await played()).toBe(240)
      game.engine.setRuntimeMode(false)
      game.frame(5)
      game.engine.setRuntimeMode(true)
      game.frame(1)
      expect(await played()).toBe(16)
    })
  })
}
