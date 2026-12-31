/**
 * What the camera shows as a run stops: the same as in its last moment, on the
 * map the hero was on, whatever led there.
 */

import { describe, expect, it } from '@gjsify/unit'
import { PaintCellsCommand } from '../commands/index.ts'
import { CameraFocusComponent, PlayCameraComponent, PlayZoomLeftComponent } from '../components/index.ts'
import { heroesIn } from '../services/heroes.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { apart } from './apart-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { play, SECOND } from './seated-rig.ts'
import { type Field, ME, type Screen, showOn, type Tile, tileOf } from './two-heroes-rig.ts'

const DESKTOP: Screen = { width: 1280, height: 800 }
const PHONE: Screen = { width: 360, height: 640, pixelRatio: 3 }
const SCREENS = [DESKTOP, PHONE]
type Game = Awaited<ReturnType<typeof play>>

/** Which map is on the screen, from where, and how near. */
function shown({ engine, scene }: Pick<Game, 'engine' | 'scene'>) {
  const { pos, zoom } = scene().camera
  return [engine.currentMapId, pos.x, pos.y, zoom] as const
}

/** Stops the run: its last moment, the first one after it, and a while later. */
function stop(game: Pick<Game, 'engine' | 'scene' | 'frame'>) {
  const last = shown(game)
  game.engine.setRuntimeMode(false)
  const first = shown(game)
  game.frame(1)
  const next = shown(game)
  game.frame(30)
  return { last, after: [first, next, shown(game)] }
}

const expectStill = ({ last, after }: ReturnType<typeof stop>) => expect(after).toStrictEqual([last, last, last])

/** A run on a field larger than any screen here, with a small room behind the door. */
async function run(others: string[] = [], ground: Partial<Field> & { screen?: Screen } = {}) {
  const game = await play(others, { size: [70, 50], start: [35, 25], screen: DESKTOP, ...ground })
  const { cave } = game.maps
  Object.assign(cave, { columns: 10, rows: 8 })
  cave.layers[0].sprites = cave.layers[0].sprites?.filter(({ x, y }) => x < 10 && y < 8)
  return {
    ...game,
    async door(targetMapId: string, [targetTileX, targetTileY]: Tile) {
      game.scene().mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId, targetTileX, targetTileY } as never)
      await game.arrived()
      game.frame(20)
    },
  }
}

export default async () => {
  await describe('stop keeps the place', async () => {
    if (!DOM_AVAILABLE) return

    await it('on the map the run began on, wherever the hero went', async () => {
      for (const screen of SCREENS) {
        const game = await run([], { screen })
        const [, x] = shown(game)
        game.walk(ME, [1, 0], 60)
        const seen = stop(game)
        expect(seen.last[1] > x + 16).toBe(true)
        expectStill(seen)
      }
    })

    await it('behind one door, in a room smaller than the window, and behind two', async () => {
      for (const screen of SCREENS) {
        const game = await run([], { screen })
        // In a corner, where a phone shows a little of what is beside the map.
        await game.door('cave', [9, 7])
        const room = stop(game)
        expect(room.last[0]).toBe('cave')
        expectStill(room)

        const other = await run([], { screen })
        await other.door('cave', [5, 5])
        await other.door('room', [60, 5])
        const back = stop(other)
        expect([back.last[0], back.last[1] > 800]).toStrictEqual(['room', true])
        expectStill(back)
      }
    })

    await it('in the middle of a zoom, and the zoom ends there', async () => {
      const game = await run()
      const [, , , before] = shown(game)
      game.engine.stepPlayZoom(1)
      game.frame(4)
      const seen = stop(game)
      expect(seen.last[3] > before && seen.last[3] < before + 1).toBe(true)
      expectStill(seen)
    })

    await it('where a scene led the camera', async () => {
      const game = await run()
      SessionState.set(game.scene(), new CameraFocusComponent('room', 50, 40, 400))
      game.frame(10)
      const seen = stop(game)
      expect(seen.last[1] > 35.5 * 16 && seen.last[1] < 50.5 * 16).toBe(true)
      expectStill(seen)
      expect(SessionState.get(game.scene(), CameraFocusComponent)).toBeNull()
    })

    await it('in a fixed picture, on the first map and behind a door', async () => {
      for (const screen of SCREENS) {
        for (const isBehindADoor of [false, true]) {
          const game = await run([], { screen })
          game.data.ui = { screen: { zoom: 'fixed', resolution: '240x160' } } as never
          game.engine.projectChanged()
          game.frame(2)
          if (isBehindADoor) await game.door('cave', [2, 2])
          expect(SessionState.get(game.scene(), PlayCameraComponent)?.picture === null).toBe(false)
          expectStill(stop(game))
        }
      }
    })

    await it('for several heroes in one picture', async () => {
      const game = await run([SECOND])
      const [, , , near] = shown(game)
      game.put(ME, [20, 25])
      game.put(SECOND, [44, 25])
      game.frame(90)
      const seen = stop(game)
      expect(seen.last[3] < near).toBe(true)
      expectStill(seen)
    })

    await it('on the map of this screen while somebody else plays on another one', async () => {
      const game = await apart()
      showOn(game.scene().engine, { width: 200, height: 120 })
      game.frame(5)
      expect(game.maps()).toBe(2)
      const seen = stop(game)
      expect(seen.last[0]).toBe('room')
      expectStill(seen)
      expect(game.maps()).toBe(1)
    })

    await it('at the end of the game, and of a run that is lost', async () => {
      for (const isLost of [false, true]) {
        const game = await run([], { getsUp: false })
        await game.door('cave', [5, 5])
        if (isLost) game.hurt(ME, 99)
        else game.scene().mapEvents.emit(EngineEvent.ENDING_REACHED, { text: 'The end' } as never)
        game.frame(120)
        expect(isRunPaused(game.scene())).toBe(true)
        expectStill(stop(game))
      }
    })
  })

  await describe('after a stop', async () => {
    if (!DOM_AVAILABLE) return

    await it('the next run goes on with the zoom the player chose, and a new game begins on the resting one', async () => {
      const game = await run()
      const [, , , rest] = shown(game)
      game.engine.stepPlayZoom(1)
      game.frame(30)
      stop(game)
      game.engine.setRuntimeMode(true)
      expect(shown(game)[3]).toBe(rest + 1)
      stop(game)
      await game.engine.newGame('room')
      expect(shown(game)[3]).toBe(rest)
      expect(SessionState.get(game.scene(), PlayZoomLeftComponent)).toBeNull()
    })

    await it('the next run begins on that map, where every Play on it does, and not where the hero stood', async () => {
      const game = await run()
      await game.door('cave', [1, 6])
      game.give(ME, 'apple', 3)
      stop(game)
      game.engine.setRuntimeMode(true)
      game.frame()
      const [hero] = heroesIn(game.scene())
      // Without a start point or a door that leads there it is the middle.
      expect([game.engine.currentMapId, tileOf(hero)]).toStrictEqual(['cave', [5, 4]])
      // With what the run before remembers, until a restart.
      expect(game.player(ME)?.gold).toBe(3)
    })

    await it('an edit on the map before is undone there, and not on the map behind the door', async () => {
      const game = await run()
      const { engine } = game
      stop(game)
      const cell = { tileX: 1, tileY: 0, previousSprites: [] }
      const cells = [{ ...cell, sprites: [{ spriteSetId: 'tiles', spriteId: 1 }] }]
      engine.executeCommand(new PaintCellsCommand({ layerId: 'ground', cells }))
      engine.setRuntimeMode(true)
      await game.door('cave', [5, 5])
      stop(game)
      expect([engine.currentMapId, engine.canUndo(), engine.undo()]).toStrictEqual(['cave', false, false])
      await engine.loadMap('room')
      expect([engine.canUndo(), engine.undo(), engine.canUndo()]).toStrictEqual([true, true, false])
    })
  })
}
