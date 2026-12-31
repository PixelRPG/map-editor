/**
 * Going on from a save, and beginning anew: a project that is really played,
 * with its saves in memory.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Scene } from 'excalibur'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import {
  ActionRunComponent,
  CollisionComponent,
  GameSaveStateComponent,
  PlacementIdComponent,
  SpawnOverrideComponent,
} from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SaveFile } from '../format/save-file.ts'
import { SAVE_RECORD_VERSION } from '../format/save-record.ts'
import type { MapBounds } from '../services/map-bounds.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { SaveLoadFailure, savedRunOf } from '../services/save-load.ts'
import type { SaveSlotId } from '../services/save-store.ts'
import { applyEntityUpsert, applyFlagUpsert, applyGameSystemsSet, applyItemUpsert } from '../sync/project-operations.ts'
import type { ActionData, EntityDefinition, FlagData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, hero, open, place } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }
const autoThing = (id: string, actions: Record<string, unknown>[], trigger: Record<string, unknown> = {}) =>
  ({
    id,
    name: id,
    components: [
      { type: 'trigger', on: 'auto', ...trigger },
      { type: 'actions', actions: actions.map((action, i) => ({ id: `${i}`, ...action })) as ActionData[] },
    ],
  }) as EntityDefinition
const count = (amount: number) => ({ type: 'change-counter', flag: 'count', amount })

/** Two maps with their spawn point at (2, 0), a hero with five hearts, saves in memory and a run that is on. */
async function play(things: { id: string; tileX: number; def: EntityDefinition }[] = []) {
  const game = await open()
  const { engine } = game
  applyEntityUpsert(game.data, spawnPoint as unknown as EntityDefinition)
  for (const { def } of things) applyEntityUpsert(game.data, def)
  for (const map of Object.values(game.maps)) map.objectPlacements = [place('spawn', 2)]
  game.maps.cave.name = 'Cave'
  game.maps.room.objectPlacements?.push(...things.map(({ id, tileX, def }) => place(id, tileX, def.id)))
  const plain = hero('h1', 2)
  const components = [...plain.components, { type: 'stats', maxHp: 5, expToNext: 10 }]
  applyEntityUpsert(game.data, { ...plain, components } as EntityDefinition)
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: false } })
  await engine.loadMap('room')
  engine.setSaveStore(memorySaves())
  const answers: string[] = []
  engine.events.on(EngineEvent.SAVE_WRITTEN, ({ slotId }) => void answers.push(`${slotId} written`))
  engine.events.on(EngineEvent.SAVE_FAILED, ({ slotId, reason }) => void answers.push(`${slotId} ${reason}`))
  engine.events.on(EngineEvent.SAVE_LOADED, ({ mapId, place }) => void answers.push(`loaded ${mapId} ${place}`))
  engine.events.on(EngineEvent.SAVE_LOAD_FAILED, ({ reason }) => void answers.push(`not loaded ${reason}`))
  engine.setRuntimeMode(true)
  game.frame(8)

  const read = async (slotId: SaveSlotId): Promise<SaveFile> => {
    const content = await engine.saveStore?.read(slotId)
    if (!content || !('file' in content)) throw new Error(`nothing in slot ${slotId}`)
    return content.file
  }
  return {
    ...game,
    answers,
    read,
    async save(slotId: SaveSlotId = '1'): Promise<SaveFile> {
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId })
      await settled()
      return read(slotId)
    },
    door: (mapId: string, tileX = 4, tileY = 3) =>
      engine.loadMap(mapId, { keepRuntimeMode: true, spawnOverride: { tileX, tileY, facing: 'left' } }),
    hurt: (amount: number) =>
      engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.heroes()[0]), amount }),
    counted: () => engine.getRuntimeSnapshot()?.flags.count,
    stands() {
      const { mapId, tileX, tileY, facing } = engine.getRuntimeSnapshot()?.players.local ?? {}
      return [mapId, tileX, tileY, facing]
    },
  }
}

export default async () => {
  await describe('going on from a save', async () => {
    if (!DOM_AVAILABLE) return

    await it('has all hearts after a save of a calm moment, those of levels and gear too', async () => {
      const game = await play()
      const { engine } = game
      const armour = { id: 'armour', name: 'Armour', kind: 'gear', slot: 'body', modifiers: { maxHp: 3 } }
      applyItemUpsert(game.data, armour as never)
      const grown = game.data.entityLibrary?.find(({ id }) => id === 'h1')
      // One who begins hurt, as an author may want it.
      const components = grown?.components.map((one) => (one.type === 'stats' ? { ...one, hp: 2 } : one))
      applyEntityUpsert(game.data, { ...grown, components } as EntityDefinition)
      engine.setRuntimeMode(false)
      await engine.loadMap('room')
      engine.setRuntimeMode(true)
      game.frame(3)
      engine.setBagItem('local', 'armour', 1)
      engine.mapEvents?.emit(EngineEvent.EQUIP_REQUESTED, { itemId: 'armour' })
      // Ten for the second level, fifteen more for the third.
      engine.mapEvents?.emit(EngineEvent.EXPERIENCE_GAINED, { playerId: 'local', amount: 25 })
      game.frame(2)
      const hearts = () => {
        const live = engine.getRuntimeSnapshot()?.hp
        return [live?.hp, live?.maxHp]
      }
      game.hurt(1)
      game.frame(2)
      // Five of their own, three of the armour, two of the levels.
      expect(hearts()[1]).toBe(10)
      expect((hearts()[0] ?? 0) < 10).toBe(true)
      engine.saveOnLeaving()
      await settled()
      expect(await engine.loadSave(await game.read('auto'), 'auto')).toBe(null)
      game.frame(2)
      expect(hearts()).toStrictEqual([10, 10])
    })

    await it('has everything back: place, hearts, level, flags, bag, purse, gear, what is gone and the time', async () => {
      const game = await play([{ id: 'stone', tileX: 5, def: { id: 'rock', name: 'Rock', components: [] } }])
      const { engine } = game
      applyItemUpsert(game.data, { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand' } as never)
      engine.setRuntimeMode(false)
      engine.setRuntimeMode(true)
      game.frame(8)
      await game.door('cave')
      await game.door('room')
      game.frame(3)
      game.hurt(3)
      engine.mapEvents?.emit(EngineEvent.EXPERIENCE_GAINED, { playerId: 'local', amount: 4 })
      engine.setFlag('count', 7)
      engine.setBagItem('local', 'sword', 1)
      engine.setBagItem('local', 'apple', 2)
      engine.setGold('local', 30)
      engine.setEquipped('local', 'hand' as never, 'sword')
      engine.mapEvents?.emit(EngineEvent.THING_REMOVED, { placementId: 'stone' } as never)
      game.frame(2)
      const file = await game.save()
      const saved = engine.getRuntimeSnapshot()
      expect(saved?.removedThings).toStrictEqual(['stone'])
      expect(saved?.hp?.hp).toBe(2)
      expect(game.stands()).toStrictEqual(['room', 4, 3, 'left'])

      // Walk on, and leave nothing as it was.
      await game.door('cave', 1, 1)
      game.frame(20)
      engine.setFlag('count', 0)
      engine.setBagItem('local', 'apple', 0)
      engine.setGold('local', 0)
      await settled()
      game.answers.length = 0
      expect(await engine.loadSave(file, '1')).toBe(null)
      await settled()
      // No door was taken, so nothing was saved.
      expect(game.answers).toStrictEqual(['loaded room saved'])
      game.frame(5)
      // The slots belong to the device and not to a run.
      const { playerTile, saves: _, ...now } = engine.getRuntimeSnapshot() ?? {}
      const { playerTile: tile, saves: __, ...before } = saved ?? {}
      expect(playerTile).toStrictEqual(tile)
      expect(now).toStrictEqual(before)
      const things = game.entities().map((entity) => entity.get(PlacementIdComponent)?.id)
      expect([things.includes('spawn'), things.includes('stone')]).toStrictEqual([true, false])
      expect((await game.save('2')).playTimeMs).toBe(file.playTimeMs + 5 * 16)
      expect(game.heroes()).toHaveLength(1)
    })

    await it('works from the editor and from a run that stands still, and is no pause', async () => {
      const game = await play()
      game.hurt(2)
      const file = await game.save()
      game.engine.setRuntimeMode(false)
      await game.engine.loadMap('cave')
      expect(await game.engine.loadSave(file)).toBe(null)
      expect([game.engine.isRuntimeMode(), game.engine.currentMapId]).toStrictEqual([true, 'room'])
      game.frame(3)
      expect(game.engine.getRuntimeSnapshot()?.hp?.hp).toBe(3)

      game.engine.pauseRun()
      expect(await game.engine.loadSave(file)).toBe(null)
      game.frame(3)
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(false)
      expect(game.engine.getRuntimeSnapshot()?.hp?.hp).toBe(3)
    })

    await it('tells a scene marked "only the first time" once in the whole game, on any visit and after a save', async () => {
      const game = await play([
        { id: 'a', tileX: 4, def: autoThing('intro', [count(1)], { once: true }) },
        { id: 'b', tileX: 5, def: autoThing('weather', [count(10)]) },
        { id: 'c', tileX: 3, def: autoThing('silent', [], { once: true }) },
      ])
      expect(game.counted()).toBe(11)
      await game.door('cave')
      await game.door('room')
      game.frame(8)
      expect(game.counted()).toBe(21)
      const file = await game.save()
      // What had nothing to tell can still get something.
      expect(file.record.world.doneOnce).toStrictEqual(['a'])
      await game.engine.loadSave(file)
      await game.door('cave')
      await game.door('room')
      game.frame(8)
      expect(game.counted()).toBe(31)
    })

    await it('starts no list again that began by itself on this visit, and those that had not', async () => {
      const story = autoThing('story', [count(1), { type: 'show-text', text: 'Once' }])
      const late = autoThing('late', [count(10)])
      const game = await play([
        { id: 'a', tileX: 4, def: story },
        { id: 'b', tileX: 5, def: late },
      ])
      const run = () => game.entities().find((entity) => entity.has(ActionRunComponent))
      expect([game.counted(), run() !== undefined]).toStrictEqual([1, true])
      game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      game.frame(5)
      expect(game.counted()).toBe(11)
      const after = await game.save()
      expect(after.record.world.wentOff?.room).toStrictEqual(['a', 'b'])
      await game.engine.loadSave(after)
      game.frame(10)
      expect([game.counted(), run()]).toStrictEqual([11, undefined])
      // Saved again and loaded again it still knows.
      await game.engine.loadSave(await game.save())
      game.frame(10)
      expect(game.counted()).toBe(11)

      // The save after a door comes when the lists of that map are over.
      await game.door('cave')
      await game.door('room')
      game.frame(5)
      await settled()
      expect((await game.read('auto')).mapName).toBe('Cave')
      game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      game.frame(5)
      await settled()
      const arrived = await game.read('auto')
      expect([arrived.mapName.toLowerCase(), arrived.record.world.wentOff?.room]).toStrictEqual(['room', ['a', 'b']])
      await game.engine.loadSave(arrived)
      game.frame(10)
      expect([game.counted(), run()]).toStrictEqual([22, undefined])

      // Stop and Play is a new visit, also right after a load.
      await game.engine.loadSave(after)
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.frame(5)
      expect(game.counted()).toBe(12)
    })

    await it('leaves a trigger that fires once spent', async () => {
      const chest = autoThing('chest', [count(1)], { on: 'action-button', once: true })
      const game = await play([{ id: 'c', tileX: 2, def: chest }])
      const open = () => {
        // The hero stands on (2, 1) and looks up at it.
        game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
          playerId: 'local',
          tileX: 2,
          tileY: 1,
          facing: 'up',
        })
        game.frame(2)
        return game.counted()
      }
      expect([open(), open()]).toStrictEqual([1, 1])
      await game.engine.loadSave(await game.save())
      game.frame(3)
      expect(open()).toBe(1)
      await game.door('room')
      game.frame(3)
      expect(open()).toBe(2)
    })

    await it('puts the hero on the spawn point when the tile is a wall, taken or gone', async () => {
      const block = { id: 'block', name: 'Block', components: [{ type: 'collision', blocking: true }] }
      const game = await play()
      await game.door('room', 4, 0)
      game.hurt(1)
      const file = await game.save()
      const load = async (change: (file: SaveFile) => unknown) => {
        const changed = structuredClone(file)
        change(changed)
        game.answers.length = 0
        expect(await game.engine.loadSave(changed)).toBe(null)
        game.frame(3)
        return [game.answers.join(), ...game.stands().slice(1, 3), game.engine.getRuntimeSnapshot()?.hp?.hp]
      }
      const me = (saved: SaveFile) => saved.record.players.local
      expect(await load(() => {})).toStrictEqual(['loaded room saved', 4, 0, 4])
      const atSpawn = ['loaded room spawn-point', 2, 0, 4]
      expect(await load((saved) => Object.assign(me(saved), { tileX: 99 }))).toStrictEqual(atSpawn)
      expect(await load((saved) => Object.assign(me(saved), { tileY: null }))).toStrictEqual(atSpawn)

      applyEntityUpsert(game.data, block as EntityDefinition)
      game.maps.room.objectPlacements?.push(place('block', 4))
      expect(await load(() => {})).toStrictEqual(atSpawn)
      expect(game.entities().some((entity) => entity.has(CollisionComponent))).toBe(true)
      game.maps.room.objectPlacements?.pop()
      expect(await load(() => {})).toStrictEqual(['loaded room saved', 4, 0, 4])

      const wall = game.scene().mapResource.getTileMapForPlane('ground')?.getTile(4, 0)
      if (wall) wall.isSolid = true
      expect(await load(() => {})).toStrictEqual(atSpawn)
    })

    await it('comes out inside when the ground of the save was cut off, also with "Continue" after a defeat', async () => {
      const game = await play([{ id: 'stone', tileX: 5, def: { id: 'rock', name: 'Rock', components: [] } }])
      const { engine } = game
      await game.door('room', 5, 4)
      game.frame(3)
      engine.mapEvents?.emit(EngineEvent.THING_REMOVED, { placementId: 'stone' } as never)
      game.frame(2)
      const file = await game.save()
      expect(game.stands().slice(1, 3)).toStrictEqual([5, 4])

      const cutTo = async (bounds: MapBounds) => {
        engine.setRuntimeMode(false)
        await engine.executeCommand(ResizeMapCommand.of(game.scene().mapResource as MapResource, bounds))
        engine.setRuntimeMode(true)
        game.frame(3)
      }
      /** Lose every heart, and then what the row "Continue" asks for. */
      const goOn = async () => {
        game.hurt(9)
        game.frame(3)
        game.answers.length = 0
        engine.events.emit(EngineEvent.LOAD_REQUESTED, { slotId: '1' })
        await settled()
        await settled()
        game.frame(3)
        return [game.answers.join(), ...game.stands().slice(1, 3), engine.getRuntimeSnapshot()?.hp?.hp]
      }
      await cutTo({ columns: 4, rows: 3 })
      expect(await goOn()).toStrictEqual(['loaded room spawn-point', 2, 0, 5])
      // What the save says of a thing that went with the ground does no harm, and stays for an undo.
      expect(engine.getRuntimeSnapshot()?.removedThings).toStrictEqual(['stone'])

      // The spawn point goes as well: the free tile nearest to the middle of what is left.
      await cutTo({ columns: 2, rows: 3 })
      expect(await goOn()).toStrictEqual(['loaded room spawn-point', 1, 1, 5])

      engine.setRuntimeMode(false)
      engine.undo()
      engine.undo()
      expect(await engine.loadSave(file)).toBe(null)
      game.frame(3)
      expect(game.stands().slice(1, 3)).toStrictEqual([5, 4])
    })

    await it('begins on the start map when the project has lost the other, and says so', async () => {
      const game = await play()
      await game.door('cave')
      game.hurt(2)
      const file = await game.save()
      game.data.maps = game.data.maps.filter(({ id }) => id !== 'cave')
      game.answers.length = 0
      expect(await game.engine.loadSave(file)).toBe(null)
      game.frame(3)
      expect(game.answers).toStrictEqual(['loaded room start-map'])
      expect(game.stands().slice(0, 3)).toStrictEqual(['room', 2, 0])
      expect(game.engine.getRuntimeSnapshot()?.hp?.hp).toBe(3)
    })

    await it('leaves the run alone when it cannot load', async () => {
      const game = await play()
      const file = await game.save()
      game.engine.setFlag('count', 5)
      game.frame(2)
      const scene = game.scene()
      const tries = async (changed: SaveFile, reason: SaveLoadFailure) => {
        game.answers.length = 0
        expect(await game.engine.loadSave(changed)).toBe(reason)
        expect(game.answers).toStrictEqual([`not loaded ${reason}`])
        expect([game.scene() === scene, game.engine.isRuntimeMode(), game.counted()]).toStrictEqual([true, true, 5])
      }
      await tries({ ...file, projectId: 'another' }, SaveLoadFailure.OtherGame)
      game.engine.setGuest(true)
      await tries(file, SaveLoadFailure.Guest)
      game.engine.setGuest(false)
      const { gameProjectResource } = game.engine
      if (gameProjectResource) {
        gameProjectResource.loadMap = async () => {
          throw new Error('the file of the map is broken')
        }
      }
      await tries(file, SaveLoadFailure.Failed)
    })

    await it('keeps what this build or this project does not know, through the next save', async () => {
      const game = await play()
      const file = structuredClone(await game.save()) as SaveFile & { record: { season?: string } }
      const me = file.record.players.local as unknown as Record<string, unknown>
      Object.assign(file, { weather: { rain: true }, mapName: 'old name' })
      Object.assign(file.record, { season: 'autumn', schemaVersion: SAVE_RECORD_VERSION + 1 })
      Object.assign(me, { mood: 'calm', bag: { gone: 3 }, equipped: { feet: 'boots' } })
      Object.assign(file.record.world.flags, { forgotten: true })
      Object.assign(me.components as object, { magic: { mana: 4 } })
      expect(await game.engine.loadSave(file)).toBe(null)
      game.frame(5)
      await game.door('cave')
      await settled()
      const next = (await game.read('auto')) as unknown as Record<string, unknown> & SaveFile
      expect([next.weather, next.mapName]).toStrictEqual([{ rain: true }, 'Cave'])
      expect(next.record).toMatchObject({ season: 'autumn', schemaVersion: SAVE_RECORD_VERSION + 1 } as never)
      const mine = next.record.players.local as unknown as Record<string, unknown>
      expect([mine.mood, mine.bag, mine.equipped]).toStrictEqual(['calm', { gone: 3 }, { feet: 'boots' }])
      expect((mine.components as Record<string, unknown>).magic).toStrictEqual({ mana: 4 })
      expect(next.record.world.flags.forgotten).toBe(true)
    })

    await it('begins every flag the game got after the save, that of a thing and a counter as well', async () => {
      const onlyWhile = (id: string, when: Record<string, unknown>) =>
        ({ id, name: id, components: [{ type: 'presence', when }] }) as unknown as EntityDefinition
      const gift = onlyWhile('gift', { type: 'flag-is', flag: 'gift-taken', equals: false })
      const cup = onlyWhile('cup', { type: 'counter', flag: 'visits', op: '=', value: 2 })
      const box = onlyWhile('box', { type: 'flag-is', flag: 'is-open', equals: false })
      const flag = (id: string, initial: boolean | number, scope = 'game') =>
        ({ id, name: id, kind: typeof initial === 'number' ? 'number' : 'yes-no', initial, scope }) as FlagData
      // From a run that is on, which a title page is as well, and from the editor.
      for (const isRunOn of [true, false]) {
        const game = await play([
          { id: 'gift', tileX: 3, def: gift },
          { id: 'cup', tileX: 4, def: cup },
          { id: 'box-1', tileX: 5, def: box },
          { id: 'box-2', tileX: 0, def: box },
        ])
        const { engine } = game
        const there = () => {
          const ids = game.entities().map((entity) => entity.get(PlacementIdComponent)?.id)
          return ['gift', 'cup', 'box-1', 'box-2'].filter((id) => ids.includes(id))
        }
        applyFlagUpsert(game.data, flag('is-full', false, 'thing'))
        engine.setFlag('count', 3)
        engine.setFlag('is-full', true, 'box-1')
        game.frame(2)
        const { world } = (await game.save()).record
        const news = [flag('gift-taken', false), flag('visits', 2), flag('is-open', false, 'thing')]
        expect(news.filter(({ id }) => id in world.flags)).toStrictEqual([])
        for (const one of news) expect(applyFlagUpsert(game.data, one)).toStrictEqual(one)

        if (!isRunOn) engine.setRuntimeMode(false)
        expect(await engine.loadSlot('1')).toBe(null)
        game.frame(3)
        expect(there()).toStrictEqual(['gift', 'cup', 'box-1', 'box-2'])
        expect(engine.getRuntimeSnapshot()?.flags).toMatchObject({ count: 3, 'gift-taken': false, visits: 2 })

        engine.mapEvents?.emit(EngineEvent.COUNTER_CHANGED, { flag: 'visits', amount: 1 })
        engine.setFlag('is-open', true, 'box-1')
        game.frame(3)
        expect(there()).toStrictEqual(['gift', 'box-2'])
        expect(engine.getRuntimeSnapshot()?.flags.visits).toBe(3)
      }
    })

    await it('seats the person who saved, whatever the installation is called', async () => {
      const project = { maps: [{ id: 'room' }], startup: { initialMapId: 'room' } }
      const at = (tileX: number) => ({ mapId: 'room', tileX, tileY: 1, facing: 'sideways' })
      const file = {
        playerId: 'ana',
        record: { schemaVersion: 2, world: {}, players: { ana: at(1), local: at(2), ben: at(3) } },
      } as unknown as SaveFile
      const untouched = structuredClone(file)
      const { record, at: spot } = savedRunOf(file, 'local', project)
      const tiles = Object.entries(record.players).map(([id, { tileX }]) => `${id} ${tileX}`)
      expect(tiles.sort()).toStrictEqual(['ana 2', 'ben 3', 'local 1'])
      expect(spot).toStrictEqual({ tileX: 1, tileY: 1, facing: undefined })
      expect(file).toStrictEqual(untouched)
      expect(savedRunOf({ ...file, playerId: null }, 'local', project).record.players.local.tileX).toBe(2)
    })

    await it('knows who was with the first player, who was on another map, and whose map is gone', async () => {
      const project = { maps: [{ id: 'room' }, { id: 'cave' }], startup: { initialMapId: 'room' } }
      const on = (mapId: string, tileX: number) => ({ mapId, tileX, tileY: 1 })
      const players = { local: on('room', 1), ana: on('room', 2), ben: on('cave', 3), cleo: on('gone', 4), dan: {} }
      const file = { playerId: 'local', record: { schemaVersion: 2, world: {}, players } } as unknown as SaveFile
      const { others, apart } = savedRunOf(file, 'local', project)
      expect([[...others.keys()], [...apart.keys()]]).toStrictEqual([['ana'], ['ben']])
      expect([others.get('ana')?.tileX, apart.get('ben')?.mapId, apart.get('ben')?.at.tileX]).toStrictEqual([
        2,
        'cave',
        3,
      ])
    })

    await it('takes its turn: a door on its way is over first, and one of the old run leads nowhere', async () => {
      const game = await play()
      const file = await game.save()
      const door = game.door('cave')
      const load = game.engine.loadSave(file)
      // Asked for by the run that is about to be left.
      ;(game.engine as unknown as { loader: ProjectLoader }).loader.teleport({
        targetMapId: 'cave',
        targetTileX: 1,
        targetTileY: 1,
      })
      await Promise.all([door, load])
      await settled()
      expect(game.stands()[0]).toBe('room')
      expect(game.engine.currentMapId).toBe('room')
    })

    await it('does not begin after Stop', async () => {
      const game = await play()
      const file = await game.save()
      const load = game.engine.loadSave(file)
      const anew = game.engine.newGame()
      game.engine.setRuntimeMode(false)
      expect([await load, await anew]).toStrictEqual([SaveLoadFailure.Stopped, false])
      expect(game.engine.isRuntimeMode()).toBe(false)
    })
  })

  await describe('a save by itself after a load', async () => {
    if (!DOM_AVAILABLE) return

    /** A save of a newer build in `slotId`, of this playthrough or another one. */
    const putNewer = async (game: Awaited<ReturnType<typeof play>>, slotId: SaveSlotId, mapName: string) => {
      const file = structuredClone(await game.save('3'))
      file.record.schemaVersion = SAVE_RECORD_VERSION + 1
      file.mapName = mapName
      expect(await game.engine.saveStore?.write(slotId, file)).toBe('written')
      return file
    }

    await it('goes over the newer save the run came from, again and again', async () => {
      const game = await play()
      await putNewer(game, 'auto', 'mine')
      await game.engine.loadSave(await game.read('auto'), 'auto')
      for (const map of ['cave', 'room']) {
        await game.door(map)
        await settled()
        expect((await game.read('auto')).mapName.toLowerCase()).toBe(map)
      }
    })

    await it('leaves a newer save of another playthrough alone', async () => {
      const game = await play()
      const file = await putNewer(game, '1', 'mine')
      await putNewer(game, 'auto', 'theirs')
      await game.engine.loadSave(file, '1')
      await game.door('cave')
      await settled()
      expect((await game.read('auto')).mapName).toBe('theirs')
      expect(game.answers.at(-1)).toBe('auto holds-newer')
      // An empty slot it wrote itself is its own from then on.
      await game.engine.saveStore?.remove('auto')
      await game.door('room')
      await settled()
      await game.door('cave')
      await settled()
      expect((await game.read('auto')).mapName).toBe('Cave')

      // A new game came from nowhere.
      await game.engine.newGame()
      game.frame(3)
      await game.door('cave')
      await settled()
      expect(game.answers.at(-1)).toBe('auto holds-newer')
    })
  })

  await describe('a new game', async () => {
    if (!DOM_AVAILABLE) return

    await it('has nothing of the last run left, after a door too', async () => {
      const game = await play([{ id: 'stone', tileX: 5, def: { id: 'rock', name: 'Rock', components: [] } }])
      const { engine } = game
      const fresh = () => {
        const { playerTile, saves: _, ...rest } = engine.getRuntimeSnapshot() ?? {}
        return rest
      }
      const first = fresh()
      await game.door('cave')
      await game.door('room')
      game.frame(3)
      game.hurt(2)
      engine.setFlag('count', 9)
      engine.setBagItem('local', 'apple', 1)
      engine.setGold('local', 5)
      engine.mapEvents?.emit(EngineEvent.THING_REMOVED, { placementId: 'stone' } as never)
      const stone = game.entities().find((entity) => entity.get(PlacementIdComponent)?.id === 'stone') as Actor
      stone.pos.x += 40
      // Something only the run knows, like what an enemy dropped.
      game
        .scene()
        .spawnPlacement({ ...place('drop', 1), inline: { id: 'drop', name: 'Drop', components: [] } } as never)
      await settled()
      game.answers.length = 0

      expect(await engine.newGame('room')).toBe(true)
      game.frame(8)
      expect(game.stands()).toStrictEqual(['room', 2, 0, 'down'])
      expect(fresh()).toStrictEqual(first)
      const ids = game.entities().flatMap((entity) => entity.get(PlacementIdComponent)?.id ?? [])
      expect(ids).toStrictEqual(['spawn', 'stone'])
      const again = game.entities().find((entity) => entity.get(PlacementIdComponent)?.id === 'stone') as Actor
      expect(Math.floor(again.pos.x / 16)).toBe(5)
      expect((await game.save('2')).playTimeMs).toBe(8 * 16)
      expect(game.heroes()).toHaveLength(1)
      expect(SessionState.get(game.scene(), SpawnOverrideComponent)).toBe(null)
    })

    await it('begins on the start map, and on the spawn point before the first frame after a door too', async () => {
      const game = await play()
      await game.door('cave')
      expect(await game.engine.newGame()).toBe(true)
      game.frame(3)
      expect(game.stands().slice(0, 3)).toStrictEqual(['room', 2, 0])
      expect(game.engine.isRuntimeMode()).toBe(true)
      await game.door('cave')
      await game.engine.newGame('cave')
      game.frame(3)
      expect(game.stands().slice(0, 3)).toStrictEqual(['cave', 2, 0])
    })

    await it('comes back to the spawn point with Stop and Play as well', async () => {
      const game = await play()
      await game.door('cave')
      game.frame(3)
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.frame(3)
      expect(game.stands().slice(0, 3)).toStrictEqual(['cave', 2, 0])
    })

    await it('begins from the editor, and not without a project', async () => {
      const game = await play()
      game.engine.setRuntimeMode(false)
      expect(await game.engine.newGame('cave')).toBe(true)
      expect([game.engine.isRuntimeMode(), game.engine.currentMapId]).toStrictEqual([true, 'cave'])
      expect(SessionState.get(new Scene(), GameSaveStateComponent)).toBe(null)
    })
  })
}
