/**
 * The project belongs to the host; the engine reads the host's object. A run
 * takes it as it is when it starts. While it goes on it has the people, things and words
 * as they are edited, and its rules as soon as nobody is in the middle of anything.
 *
 * The real engine façade, loader, scene and game systems; only Excalibur's
 * own engine (canvas, GL, clock) is stood in for.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import type { Actor, System } from 'excalibur'
import { PlaceObjectCommand } from '../commands/index.ts'
import { HudStateComponent, PlacementIdComponent, SelectedPlacementsComponent } from '../components/index.ts'
import type { GameSystemSpec } from '../game-systems/game-system-spec.ts'
import { coreGameSystem } from '../game-systems/specs/core.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { captureProjectSnapshot } from '../sync/snapshot-capture.ts'
import {
  applyEntityUpsert,
  applyFlagUpsert,
  applyGameSystemsSet,
  applyPlayerSet,
  applyRoutineUpsert,
  applyUiSet,
} from '../sync/project-operations.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import { CameraControlSystem } from '../systems/camera-control.system.ts'
import { GOLD_SLOT } from '../systems/economy.system.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { steeringOf } from '../utils/heroes.fixture.ts'
import { DOM_AVAILABLE, counter, hero, routine, place, open } from './played-project.ts'

const isCameraControl = (system: System) => system instanceof CameraControlSystem
const OLD = { text: 'old', count: 1, fresh: undefined, speed: 32, pear: false, combat: false }
/** How fast the hero is waits until they stand still, and the rules until no text is open. */
const MEANWHILE = { ...OLD, text: 'new', count: 5, fresh: true, pear: true }
const NEW = { text: 'new', count: 5, fresh: true, speed: 64, pear: true, combat: true }

export default async () => {
  await describe('one project, read when a run starts', async () => {
    if (!DOM_AVAILABLE) return

    await it('plays the project as it was opened', async () => {
      const game = await open()
      game.engine.setRuntimeMode(true)
      expect(game.observe()).toStrictEqual(OLD)
    })

    await it('does not open when the map it starts on cannot be read', async () => {
      const failure = await open((maps) => void delete maps.room).catch((error: Error) => error.name)
      expect(failure).toBe('ProjectFileError')
    })

    await it('opens for a host that goes on to another map, whatever the start map is like', async () => {
      const game = await open((maps) => void delete maps.room, { startMapMayFail: true })
      expect(game.engine.currentMapId).toBeNull()
      await game.engine.loadMap('cave')
      expect(game.engine.currentMapId).toBe('cave')
    })

    await it('opens the map a host asks for first, and not the start map before it', async () => {
      const game = await open((maps) => void delete maps.room, { initialMapId: 'cave' })
      expect(game.engine.currentMapId).toBe('cave')
    })

    await it('has every kind of edit in the next run, with the map left open', async () => {
      const game = await open()
      game.editAll()
      game.engine.setRuntimeMode(true)
      expect(game.observe()).toStrictEqual(NEW)
      expect(game.heroes()).toHaveLength(1)
    })

    await it('needs no notice from the host for that', async () => {
      const game = await open()
      applyRoutineUpsert(game.data, routine('new'))
      applyEntityUpsert(game.data, counter(5))
      game.engine.setRuntimeMode(true)
      const { text, count } = game.observe()
      expect([text, count]).toStrictEqual(['new', 5])
    })

    await it('has people, things and lists in a run at once, through a door too, and the rules not while a text is open', async () => {
      const game = await open()
      game.engine.setRuntimeMode(true)
      game.editAll()
      expect(game.observe()).toStrictEqual(MEANWHILE)
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      // The count is one memory across maps: 5 from the room, 5 from here.
      expect(game.observe()).toStrictEqual({ ...MEANWHILE, count: 10 })

      // Restart: both within one tick.
      await game.engine.newGame('cave')
      expect(game.observe()).toStrictEqual(NEW)
    })

    await it('stays paused through a door, and lets go with Stop and with Restart', async () => {
      const game = await open()
      game.engine.setRuntimeMode(true)
      expect(game.engine.pauseRun()).toBe(true)
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(true)
      expect(game.heroes()).toHaveLength(1)
      expect(game.engine.resumeRun()).toBe(true)
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(false)

      game.engine.pauseRun()
      game.engine.setRuntimeMode(false)
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(false)
      expect(game.engine.pauseRun()).toBe(false)

      game.engine.setRuntimeMode(true)
      game.engine.pauseRun()
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(false)
    })

    await it('lets a host change nothing about a paused run', async () => {
      const game = await open()
      const asked: string[] = []
      game.engine.events.on(EngineEvent.SKIP_REQUESTED, () => void asked.push('skip'))
      game.engine.events.on(EngineEvent.ASK_LEAVE_REQUESTED, () => void asked.push('leave'))
      game.engine.setRuntimeMode(true)
      game.engine.pauseRun()
      const { zoom } = game.scene().camera
      game.engine.skipScene()
      game.engine.leaveQuestion()
      expect(game.engine.stepPlayZoom(1)).toBe(true)
      game.engine.resumeRun()
      for (let i = 0; i < 30; i++) game.scene().world.systemManager.systems.find(isCameraControl)?.onUpdate(16)
      expect([asked.length, game.scene().camera.zoom]).toStrictEqual([0, zoom])
      expect(game.engine.ownsFingers([{ x: 1, y: 1 }])).toBe(false)
      game.engine.pauseRun()
      expect(game.engine.ownsFingers([{ x: 1, y: 1 }])).toBe(true)
    })

    await it('restarts with one hero, back on the spawn point', async () => {
      const game = await open()
      const spawn = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }
      applyEntityUpsert(game.data, spawn as unknown as EntityDefinition)
      game.engine.projectChanged()
      game.engine.executeCommand(new PlaceObjectCommand({ placement: place('spawn', 2) }))
      game.engine.setRuntimeMode(true)
      game.observe()
      const x = () => (game.heroes()[0] as Actor).pos.x
      const start = x()
      ;(game.heroes()[0] as Actor).pos.x += 32
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(game.heroes()).toHaveLength(1)
      expect(x()).toBe(start)
      expect(Math.floor(start / 16)).toBe(2)
    })

    await it('keeps undo and selection, and the zoom of the run, over "edit the project, play, stop"', async () => {
      const game = await open()
      const scene = game.scene()
      game.engine.executeCommand(new PlaceObjectCommand({ placement: place('second', 3, 'counter') }))
      SessionState.set(scene, new SelectedPlacementsComponent(['second']))
      game.editAll()
      game.engine.setRuntimeMode(true)
      game.observe()
      const { zoom } = scene.camera
      game.engine.setRuntimeMode(false)

      expect(game.scene()).toBe(scene)
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual(['second'])
      expect(scene.camera.zoom).toBe(zoom)
      expect(game.engine.undo()).toBe(true)
      expect(game.maps.room.objectPlacements?.map((p) => p.id)).toStrictEqual(['counter', 'caller'])
      expect(game.engine.redo()).toBe(true)
      expect(game.maps.room.objectPlacements).toHaveLength(3)
    })

    await it('builds a changed thing again on the open map, and only that one', async () => {
      const game = await open()
      const named = (id: string) => game.entities().filter((e) => e.get(PlacementIdComponent)?.id === id)
      const [counterBefore, callerBefore] = [named('counter')[0], named('caller')[0]]
      applyEntityUpsert(game.data, counter(6))
      game.engine.projectChanged()
      expect(named('counter')).toHaveLength(1)
      expect(named('counter')[0] === counterBefore).toBe(false)
      expect(named('caller')[0] === callerBefore).toBe(true)
    })

    await it('shows a thing placed during a run from a definition made during it, and after the run', async () => {
      const game = await open()
      game.engine.setRuntimeMode(true)
      applyEntityUpsert(game.data, { ...counter(2), id: 'late' })
      game.engine.projectChanged()
      game.engine.applyRemote({ command: new PlaceObjectCommand({ placement: place('late', 4) }), direction: 'apply' })
      const shown = () => game.entities().some((e) => e.get(PlacementIdComponent)?.id === 'late')
      expect(shown()).toBe(true)
      game.engine.setRuntimeMode(false)
      expect(shown()).toBe(true)
    })

    await it('starts an unwritten flag from its new initial and leaves a written one', async () => {
      const game = await open()
      const start = (initial: number) => {
        applyFlagUpsert(game.data, { id: 'count', name: 'count', kind: 'number', initial, scope: 'game' })
        game.engine.projectChanged()
        return game.engine.getRuntimeSnapshot()?.flags.count
      }
      expect(start(7)).toBe(7)
      game.engine.setRuntimeMode(true)
      game.engine.setFlag('count', 3)
      game.engine.setRuntimeMode(false)
      expect(start(9)).toBe(3)
    })

    await it('hands a late joiner the edited project and writes nothing into it itself', async () => {
      const game = await open()
      game.editAll()
      const text = JSON.stringify(game.data)
      game.engine.setRuntimeMode(true)
      game.observe()
      game.engine.setRuntimeMode(false)
      expect(JSON.stringify(game.data)).toBe(text)
      const snapshot = await captureProjectSnapshot(game.engine.gameProjectResource!)
      expect(JSON.stringify(snapshot.project)).toBe(text)
      // What is edited while the files are read travels as an edit of its own.
      applyEntityUpsert(game.data, hero('h1', 9))
      expect(JSON.stringify(snapshot.project)).toBe(text)
    })

    await it('shows the hearts of the hero in play, over a door, a restart and a swap', async () => {
      const game = await open()
      const withHearts = (id: string, maxHp: number) => {
        const plain = hero(id, 2)
        return { ...plain, components: [...plain.components, { type: 'stats', maxHp }] } as EntityDefinition
      }
      const hearts = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
      const drawn = () => game.entities().filter((e) => e.name === `hud-${HEALTH_SLOT}` && e.isActive).length
      const hurt = () =>
        game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.heroes()[0]), amount: 1 })
      const restart = () => {
        game.engine.setRuntimeMode(false)
        game.engine.setRuntimeMode(true)
        game.observe()
      }

      applyEntityUpsert(game.data, withHearts('h1', 5))
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
      expect(drawn()).toBe(1)

      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
      expect(drawn()).toBe(1)

      hurt()
      expect(hearts()).toStrictEqual({ filled: 4, total: 5 })
      restart()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
      expect(drawn()).toBe(1)

      applyEntityUpsert(game.data, withHearts('h2', 7))
      applyPlayerSet(game.data, 'h2')
      restart()
      expect(hearts()).toStrictEqual({ filled: 7, total: 7 })

      applyEntityUpsert(game.data, hero('h3', 2))
      applyPlayerSet(game.data, 'h3')
      restart()
      expect(hearts()).toBeUndefined()
      expect(drawn()).toBe(0)
    })

    await it('takes an edit of `ui.hud` during a run, and keeps it through a door', async () => {
      const game = await open()
      await loadPixelFont()
      applyGameSystemsSet(game.data, { inventory: { enabled: true }, economy: { enabled: true } })
      const gold = () => game.entities().find((e) => e.name === `hud-${GOLD_SLOT}` && e.isActive) as Actor | undefined
      game.engine.setRuntimeMode(true)
      game.observe()
      const { x } = (gold() as Actor).pos
      applyUiSet(game.data, { section: 'hud', value: { [GOLD_SLOT]: { anchor: 'top-left' } } })
      game.engine.projectChanged()
      game.tick()
      expect((gold() as Actor).pos.x < x).toBe(true)
      applyUiSet(game.data, { section: 'hud', value: { [GOLD_SLOT]: { hidden: true } } })
      game.engine.projectChanged()
      game.tick()
      expect(gold()).toBeUndefined()
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.observe()
      expect(gold()).toBeUndefined()

      applyUiSet(game.data, { section: 'hud', value: null })
      applyGameSystemsSet(game.data, { economy: { enabled: false } })
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(gold()).toBeUndefined()
    })

    await it('names the sign beside the hero, also once they turn to it, in the language of the run', async () => {
      const game = await open()
      const sign = {
        id: 'sign',
        name: 'sign',
        components: [
          { type: 'trigger', on: 'action-button' },
          { type: 'dialogue', lines: ['Hello'] },
        ],
      } as unknown as EntityDefinition
      const spawn = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }
      applyEntityUpsert(game.data, sign)
      applyEntityUpsert(game.data, spawn as unknown as EntityDefinition)
      game.engine.projectChanged()
      for (const [id, tileX] of [
        ['spawn', 3],
        ['sign', 4],
      ] as const) {
        game.engine.executeCommand(new PlaceObjectCommand({ placement: place(id, tileX) }))
      }
      const prompt = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(ACTION_PROMPT_SLOT)
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(prompt()).toBe('Read')

      const at = (game.heroes()[0] as Actor).pos.x
      const input = steeringOf(game.scene())!
      const keys = game.scene().engine.input as unknown as Record<string, unknown>
      keys.keyboard = { isHeld: (key: string) => key === 'ArrowRight', wasPressed: () => false }
      game.tick()
      expect(input.moveX).toBe(1)
      expect((game.heroes()[0] as Actor).pos.x).toBe(at)
      expect(prompt()).toBe('Read')
      game.data.languages = { default: 'en', others: ['de'] }
      game.engine.setPlayLocale('de')
      game.tick()
      expect(prompt()).toBe('Lesen')
      game.engine.setRuntimeMode(false)
      game.tick()
      expect(prompt()).toBeUndefined()
    })

    await it('walks through a door with 2 of 5 hearts and still has 2', async () => {
      const game = await open()
      const hearts = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
      const hurt = (amount: number) =>
        game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.heroes()[0]), amount })
      const door = (map: string) => game.engine.loadMap(map, { keepRuntimeMode: true })
      const restart = async () => {
        await game.engine.newGame(game.engine.currentMapId ?? undefined)
        game.observe()
      }
      const plain = hero('h1', 2)
      const components = [...plain.components, { type: 'stats', maxHp: 5, expToNext: 10 }]
      applyEntityUpsert(game.data, { ...plain, components } as EntityDefinition)
      applyGameSystemsSet(game.data, { 'combat-action': { enabled: true, config: { heroGetsUp: true } } })
      game.engine.setRuntimeMode(true)
      game.observe()
      hurt(3)

      await door('cave')
      // Before the first frame of the new map, and after some.
      expect(hearts()).toStrictEqual({ filled: 2, total: 5 })
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 2, total: 5 })
      expect(game.engine.getRuntimeSnapshot()?.players.local.components).toStrictEqual({
        stats: { hp: 2, outOf: 5, level: 1, exp: 0 },
      })
      await door('room')
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 2, total: 5 })

      // Growing comes along too, with what follows from it.
      game.engine.mapEvents?.emit(EngineEvent.EXPERIENCE_GAINED, { playerId: 'local', amount: 13 })
      hurt(1)
      await door('cave')
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 6 })

      // A hero who gets up again after a defeat does so with full hearts, and those are carried.
      hurt(9)
      expect(hearts()).toStrictEqual({ filled: 6, total: 6 })
      await door('room')
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 6, total: 6 })

      hurt(3)
      await restart()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
      await door('cave')
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })

      // Stop, open another map, play: a new run, whatever the last one ended with.
      hurt(3)
      game.engine.setRuntimeMode(false)
      await game.engine.loadMap('room')
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
    })

    await it('carries a pause and 2 of 5 hearts through one door', async () => {
      const game = await open()
      const hearts = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
      const hurt = (amount: number) =>
        game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.heroes()[0]), amount })
      const paused = () => game.engine.getRuntimeSnapshot()?.paused
      const plain = hero('h1', 2)
      const components = [...plain.components, { type: 'stats', maxHp: 5 }]
      applyEntityUpsert(game.data, { ...plain, components } as EntityDefinition)
      game.engine.setRuntimeMode(true)
      game.observe()
      hurt(3)
      game.engine.pauseRun()

      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      expect([paused(), hearts()]).toStrictEqual([true, { filled: 2, total: 5 }])
      // The one step without time a map entered in a pause gets, then paused frames.
      for (const times of [1, 3]) {
        game.frame(times)
        expect([paused(), hearts()]).toStrictEqual([true, { filled: 2, total: 5 }])
      }
      game.engine.resumeRun()
      game.frame(2)
      expect([paused(), hearts()]).toStrictEqual([false, { filled: 2, total: 5 }])
      hurt(1)
      expect(hearts()).toStrictEqual({ filled: 1, total: 5 })
    })

    await it('has no slot of a game system that is off', async () => {
      const game = await open()
      const gold: GameSystemSpec = {
        id: 'gold',
        editor: { label: 'Gold', kidLabel: 'Gold', icon: 'x' },
        components: [],
        reads: {},
        hud: [{ id: 'gold', kind: 'counter', icon: 'coin', anchor: 'top-right', order: 0 }],
        runtime: () => [],
      }
      await loadPixelFont()
      const shown = (...gameSystems: GameSystemSpec[]) => {
        game.scene().takeProject({ gameSystems })
        game.scene().renewGameSystems()
        setHudSlot(game.scene(), 'gold', 3)
        for (let i = 0; i < 2; i++) game.tick()
        return game.entities().some((e) => e.name === 'hud-gold' && e.isActive)
      }
      game.engine.setRuntimeMode(true)
      expect(shown(coreGameSystem, gold)).toBe(true)
      expect(shown(coreGameSystem)).toBe(false)
      expect(shown(coreGameSystem, gold)).toBe(true)
    })
  })
}
