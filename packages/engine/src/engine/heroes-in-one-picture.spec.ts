/**
 * Several who play on one screen, in a run: one picture shows them all, its edge
 * holds whoever wants to go further, and somebody who has put their gamepad away
 * is brought along. The arithmetic has its own spec (`utils/group-camera.spec.ts`).
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, vec } from 'excalibur'
import {
  GameSaveStateComponent,
  GroupStepComponent,
  HudStateComponent,
  LedBodyComponent,
  LooksOnComponent,
  MoveRouteComponent,
  PlayCameraComponent,
  PlayerActorComponent,
  TapWalkComponent,
} from '../components/index.ts'
import { noteTouch } from '../services/scene-touch.ts'
import { setPictureSize } from '../services/game-picture.ts'
import { GATHER_SLOT } from '../services/gather-words.ts'
import { groupMembers } from '../services/group-film.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { readPlayView } from '../services/play-camera.ts'
import { GATHER_HOLDING_MS, GATHER_IDLE_MS, GATHER_PUSHED_MS } from '../systems/gather-heroes.system.ts'
import { EngineEvent } from '../types/index.ts'
import { mixStep } from '../utils/npc-walk.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, FOURTH, plate, play, SECOND, THIRD } from './seated-rig.ts'
import { type Field, ME, type Screen, showOn, type Tile } from './two-heroes-rig.ts'

const TILE = 16
const FRAME = 16
const DESKTOP: Screen = { width: 1280, height: 720 }
const PHONE: Screen = { width: 360, height: 640, pixelRatio: 3 }
const LEFT: [number, number] = [-1, 0]
const RIGHT: [number, number] = [1, 0]

const framesOf = (ms: number) => Math.ceil(ms / FRAME)

/** A run on a large field, seen on `screen`, and what one sees of it. */
async function run(others: string[], ground: Partial<Field> & { screen?: Screen } = {}) {
  const game = await play(others, { size: [70, 50], start: [35, 25], screen: DESKTOP, ...ground })
  const scene = () => game.scene()
  const camera = () => SessionState.get(scene(), PlayCameraComponent) as PlayCameraComponent
  const view = () => {
    const { engine, camera } = scene()
    const { width, height, offsetX, offsetY } = readPlayView(scene(), engine, {
      ...{ width: 0, height: 0, offsetX: 0, offsetY: 0 },
    })
    const [x, y] = [camera.pos.x - offsetX, camera.pos.y - offsetY]
    return { x, y, left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 }
  }
  /** Who is not whole in the picture. */
  const cutOff = () => {
    const seen = view()
    const near = 0.51 / camera().group.scale
    return groupMembers(scene())
      .filter(
        ({ left, right, top, bottom }) =>
          left < seen.left - near || right > seen.right + near || top < seen.top - near || bottom > seen.bottom + near,
      )
      .map(({ id }) => id)
  }
  const said = () => {
    const line = SessionState.get(scene(), HudStateComponent)?.values.get(GATHER_SLOT)
    return line && typeof line === 'object' && 'text' in line ? line.text : null
  }
  const column = (playerId: string) => (game.heroOf(playerId).pos.x / TILE) | 0
  return {
    ...game,
    camera,
    view,
    cutOff,
    said,
    column,
    show: (screen: Screen) => showOn(scene().engine, screen),
    /** Go on for so long, and say who was cut off on the way. */
    wait(ms: number) {
      const cut = new Set<string>()
      for (let i = 0; i < framesOf(ms); i++) {
        game.frame()
        for (const id of cutOff()) cut.add(id)
      }
      return [...cut]
    },
    /** A scene walks them so many tiles to the right. */
    lead(playerId: string, tiles: number) {
      const steps = Array.from({ length: Math.ceil(tiles / 10) }, (_, i) => Math.min(10, tiles - i * 10))
      startMoveRoute(
        scene(),
        game.heroOf(playerId),
        steps.map((count) => ({ kind: 'walk', dir: 'right', tiles: count })),
      )
    },
  }
}

type Run = Awaited<ReturnType<typeof run>>

/** The second player goes as far as they get, while I do nothing. Says who was cut off on the way. */
function untilHeld(game: Run, way = RIGHT) {
  const cut = new Set<string>()
  game.hold(SECOND, way)
  for (let i = 0; i < 2000; i++) {
    for (const id of game.wait(FRAME)) cut.add(id)
    if (game.heroOf(SECOND).get(GroupStepComponent)?.isHeld) return [...cut]
  }
  throw new Error('nothing held them')
}

const enemy = (at: Tile) => ({
  id: 'slime',
  at,
  components: [
    { type: 'hostile', behaviour: 'chase', aggroTiles: 1, contactDamage: 0 },
    { type: 'stats', maxHp: 3 },
  ],
})

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('one picture for several heroes', async () => {
    await it('looks at the middle of them from the first frame on, as near as one alone is seen', async () => {
      const [alone, both] = [await run([]), await run([SECOND])]
      expect(alone.camera().group.scale).toBe(4)
      expect(both.camera().group.scale).toBe(4)
      const [me, second] = [both.heroOf(ME).pos.x, both.heroOf(SECOND).pos.x]
      expect(both.view().x).toBe((me + second) / 2)
      expect(alone.view().x).toBe(alone.heroOf(ME).pos.x)
    })

    await it('shows more as they part and less once they are together again, and is no zoom of theirs', async () => {
      const game = await run([SECOND])
      const cut = game.camera().cut
      game.hold(ME, LEFT)
      game.hold(SECOND, RIGHT)
      expect(game.wait(2000)).toStrictEqual([])
      expect([game.camera().group.step, game.camera().wishK]).toStrictEqual([2, 4])
      // The maker tells a zoom that somebody asked for, and this one nobody did.
      expect(game.camera().cut === cut).toBe(false)
      game.hold(ME, RIGHT)
      game.hold(SECOND, LEFT)
      expect(game.wait(1900)).toStrictEqual([])
      game.hold(ME)
      game.hold(SECOND)
      expect(game.wait(1500)).toStrictEqual([])
      expect(game.camera().group.step).toBe(4)
    })

    await it('goes on through a door with everybody in it', async () => {
      const game = await run([SECOND, THIRD], { things: [door('out', [37, 25])] })
      game.walk(ME, RIGHT, 40)
      await game.arrived()
      expect(game.scene().mapResource.mapData.id).toBe('cave')
      expect(game.cutOff()).toStrictEqual([])
      expect(game.camera().group.ids.length).toBe(3)
    })

    await it('gives way to a button over the corner one is in, and never so far that somebody else is cut off', async () => {
      const game = await run([SECOND], { start: [66, 48] })
      noteTouch(game.scene().engine)
      game.wait(200)
      // Together there is room for it: the ground I stand on is clear of the buttons.
      const edge = 70 * TILE
      expect(game.view().right > edge + 1).toBe(true)
      expect(untilHeld(game, LEFT)).toStrictEqual([])
      expect(game.wait(400)).toStrictEqual([])
      expect(game.view().right < edge + 1).toBe(true)
    })

    await it('is left by nobody, whatever two to four of them do', async () => {
      const wrong: string[] = []
      let held = 0
      for (const [at, others] of [[SECOND], [SECOND, THIRD], [SECOND, THIRD, FOURTH]].entries()) {
        const game = await run(others, { screen: at === 1 ? PHONE : DESKTOP })
        let step = at * 1000
        const roll = (sides: number) => mixStep(7, step++) % sides
        const everybody = [ME, ...others]
        for (let i = 0; i < 1200; i++) {
          if (i % 40 === 0) for (const one of everybody) game.hold(one, [roll(3) - 1, roll(3) - 1])
          // Whoever goes one way for long gets to the edge.
          if (i % 400 === 0) for (const [n, one] of everybody.entries()) game.hold(one, n % 2 ? LEFT : RIGHT)
          if (i % 400 < 200) continue
          game.frame()
          const cut = game.cutOff()
          if (cut.length > 0) wrong.push(`${everybody.length} heroes, frame ${i}: ${cut}`)
          if (game.camera().group.step === game.camera().widestK) held++
        }
      }
      expect([wrong.length, wrong[0]]).toStrictEqual([0, undefined])
      expect(held > 100).toBe(true)
    })
  })

  await describe('the edge of the picture for several heroes', async () => {
    await it('holds whoever wants to go on, and nobody else', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      untilHeld(game)
      const { x, y } = game.heroOf(SECOND).pos
      const mine = game.heroOf(ME).pos.x
      game.wait(320)
      expect([game.heroOf(SECOND).pos.x, game.heroOf(ME).pos.x]).toStrictEqual([x, mine])
      expect(game.cutOff()).toStrictEqual([])
      // Along the edge they still go, and back, and on as soon as I come nearer.
      game.hold(SECOND, [1, 1])
      game.wait(320)
      expect(game.heroOf(SECOND).pos.y > y + TILE).toBe(true)
      game.hold(SECOND, LEFT)
      game.wait(320)
      expect(game.heroOf(SECOND).pos.x < x - TILE).toBe(true)
      game.hold(SECOND, RIGHT)
      game.hold(ME, RIGHT)
      game.wait(800)
      expect(game.heroOf(SECOND).pos.x > x + TILE).toBe(true)
    })

    await it('holds one who is thrown', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      untilHeld(game)
      game.hold(SECOND)
      const hero = game.heroOf(SECOND)
      const { x } = hero.pos
      for (let i = 0; i < 10; i++) {
        hero.vel.x = 400
        game.frame()
      }
      expect(hero.pos.x).toBe(x)
    })

    await it('is not there for one who plays alone', async () => {
      const game = await run([], { start: [12, 25] })
      game.hold(ME, RIGHT)
      game.wait(9000)
      expect(game.column(ME) > 60).toBe(true)
      expect(game.said()).toBe(null)
    })

    await it('is nowhere on a map that is whole in the picture', async () => {
      const game = await run([SECOND], { size: [24, 14], start: [2, 7] })
      game.hold(SECOND, RIGHT)
      expect(game.wait(5000)).toStrictEqual([])
      expect(game.column(SECOND)).toBe(23)
      expect(game.said()).toBe(null)
    })

    await it('comes sooner in a fixed picture, which shows the same on every screen', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      setPictureSize(game.scene().engine, { width: 320, height: 180 })
      game.frame(3)
      const { step } = game.camera().group
      untilHeld(game)
      expect(game.camera().group.step).toBe(step)
      expect(game.cutOff()).toStrictEqual([])
      expect(game.column(SECOND) - game.column(ME) <= 20).toBe(true)
    })

    await it('lets a tapped way wait there and then ends it, without looking for one round it', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      // I am the one with the finger, so the second one is who stays behind.
      const { screen } = game.scene().engine
      Object.assign(screen, { screenToWorldCoordinates: (at: { x: number; y: number }) => vec(at.x, at.y) })
      game.walk(ME, RIGHT, framesOf(4500))
      const at = vec(60.5 * TILE, 25.5 * TILE)
      game.engine.mapEvents?.emit(EngineEvent.POINTER_TAP, { screenPos: at, worldPos: at } as never)
      const walk = () => game.heroOf(ME).get(TapWalkComponent)
      let detours = 0
      let waited = 0
      // The second one asks for something now and then, so nobody brings them.
      for (let i = 0; i < 1200 && walk(); i++) {
        if (i % 60 === 0) game.walk(SECOND, [0, i % 120 === 0 ? 1 : -1], 1)
        const { x } = game.heroOf(ME).pos
        game.frame()
        detours = Math.max(detours, walk()?.detours ?? 0)
        if (game.heroOf(ME).pos.x === x) waited++
      }
      expect(walk() ?? null).toBe(null)
      expect(detours).toBe(0)
      expect(Math.abs(waited * FRAME - 6000) < 400).toBe(true)
      expect(game.cutOff()).toStrictEqual([])
    })
  })

  await describe('somebody who stays behind', async () => {
    await it('is brought when they ask nothing and somebody pushes on, and the camera glides there', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      untilHeld(game)
      expect(game.column(ME)).toBe(12)
      let largest = 0
      let { x } = game.view()
      for (let i = 0; i < framesOf(GATHER_PUSHED_MS + 400); i++) {
        game.frame()
        largest = Math.max(largest, Math.abs(game.view().x - x))
        x = game.view().x
      }
      expect(Math.abs(game.column(ME) - game.column(SECOND)) <= 3).toBe(true)
      expect(game.said()).toBe('Player 1 comes along')
      expect(largest < 3 * TILE).toBe(true)
      expect(game.cutOff()).toStrictEqual([])
      game.hold(SECOND)
      game.wait(3200)
      expect(game.said()).toBe(null)
    })

    await it('is not brought before they have asked nothing for a while', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      game.hold(ME, [0, 1])
      untilHeld(game)
      game.hold(ME)
      game.wait(GATHER_IDLE_MS - 200)
      expect(game.column(ME)).toBe(12)
      expect(game.said()).toBe('Stay together!')
      game.wait(400)
      expect(game.column(ME) > 20).toBe(true)
    })

    await it('is not brought while they play', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      untilHeld(game)
      for (let i = 0; i < 12; i++) game.walk(ME, [0, i % 2 ? 1 : -1], 60)
      expect(game.column(ME)).toBe(12)
      expect(game.said()).toBe('Stay together!')
    })

    await it('is left on what works only under them, and who pushes reads why', async () => {
      const game = await run([SECOND], { start: [12, 25], things: plate([12, 26]) })
      const isDown = () => SessionState.get(game.scene(), GameSaveStateComponent)?.world.flags['plate-down']
      game.walk(ME, [0, 1], 10)
      expect(isDown()).toBe(true)
      untilHeld(game)
      game.wait(8000)
      expect([game.column(ME), game.said(), isDown()]).toStrictEqual([12, 'Player 1 is holding something down', true])
      // A gamepad put away for good must not lock the others in.
      game.wait(GATHER_HOLDING_MS - 8000)
      expect(game.column(ME) > 20).toBe(true)
      expect(isDown()).toBe(false)
    })

    await it('is not taken out of a fight at once', async () => {
      const game = await run([SECOND], { start: [12, 25], things: [enemy([14, 26])] })
      untilHeld(game)
      game.wait(8000)
      expect(game.column(ME)).toBe(12)
    })

    await it('is not brought in the middle of a text', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      untilHeld(game)
      game.engine.mapEvents?.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello', entityId: 0 } as never)
      game.wait(6000)
      expect([game.column(ME), game.said()]).toStrictEqual([12, null])
    })

    await it('is the one who holds the others, and not who stands with them', async () => {
      const game = await run([SECOND, THIRD], { start: [12, 25] })
      game.hold(THIRD, RIGHT)
      game.wait(800)
      game.hold(THIRD)
      untilHeld(game)
      const third = game.column(THIRD)
      game.wait(GATHER_PUSHED_MS + 100)
      expect(game.column(THIRD)).toBe(third)
      expect(game.column(ME) > 20).toBe(true)
    })

    await it('stands beside whoever pushed and not in a wall', async () => {
      const walls = [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53].flatMap((x): Tile[] => [
        [x, 24],
        [x, 26],
      ])
      const game = await run([SECOND], { start: [12, 25], walls })
      untilHeld(game)
      while (game.said() !== 'Player 1 comes along') game.frame()
      const [[mine, row], [second]] = game.places()
      expect([Math.abs(mine - second), row]).toStrictEqual([1, 25])
    })
  })

  await describe('somebody who is out of the picture', async () => {
    await it('is brought once a scene that led them away is over, and not before', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      game.lead(SECOND, 45)
      const led = () => game.heroOf(SECOND).has(MoveRouteComponent)
      while (led()) game.frame()
      expect(game.column(SECOND) > 55).toBe(true)
      game.wait(700)
      expect(game.column(SECOND) < 17).toBe(true)
      expect(game.cutOff()).toStrictEqual([])
      expect(game.said()).toBe('Player 2 comes along')
    })

    await it('is brought when the window gets too small for both', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      untilHeld(game)
      game.hold(SECOND)
      game.show(PHONE)
      game.wait(700)
      expect(game.cutOff()).toStrictEqual([])
      expect(game.column(SECOND) < 17).toBe(true)
    })

    await it('stays when the window is tiny for a moment', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      untilHeld(game)
      game.hold(SECOND)
      const at = game.column(SECOND)
      game.show({ width: 40, height: 30 })
      game.wait(100)
      game.show(DESKTOP)
      game.wait(700)
      expect(game.column(SECOND)).toBe(at)
    })
  })

  await describe('a hero of another device', async () => {
    await it('is not in the picture of this one, holds nobody and is not brought', async () => {
      const game = await run([SECOND], { start: [12, 25] })
      game.heroOf(SECOND).addComponent(new LedBodyComponent())
      const theirs = game.column(SECOND)
      game.frame()
      game.hold(ME, RIGHT)
      game.wait(9000)
      expect([game.column(ME) > 60, game.column(SECOND), game.said()]).toStrictEqual([true, theirs, null])
      expect([game.camera().group.step, game.camera().group.ids]).toStrictEqual([4, [ME]])
      game.hold(ME, LEFT)
      game.wait(3000)
      expect(game.view().x).toBe(Math.round(game.heroOf(ME).pos.x * 4) / 4)
    })

    await it('is the one a device that only looks on sees, whoever it watches, and all may go where they like', async () => {
      const game = await run([SECOND], { start: [35, 25] })
      const [mine, second] = [game.heroOf(ME), game.heroOf(SECOND)]
      for (const hero of [mine, second]) hero.addComponent(new LedBodyComponent())
      const looking = new LooksOnComponent(null, SECOND)
      SessionState.set(game.scene(), looking)
      mine.pos.x = 15.5 * TILE
      second.pos.x = 55.5 * TILE
      game.frame()
      expect([game.view().x, mine.pos.x]).toStrictEqual([second.pos.x, 15.5 * TILE])
      // Further apart than any picture is wide, and nobody comes along.
      game.wait(3000)
      expect([mine.pos.x, second.pos.x, game.said()]).toStrictEqual([15.5 * TILE, 55.5 * TILE, null])
      looking.watches = ME
      game.frame()
      expect(game.view().x).toBe(mine.pos.x)
    })
  })

  await describe('where a save says they were', async () => {
    const placed = (hero: Actor) => {
      const { lastTileX, lastTileY } = hero.get(PlayerActorComponent) as PlayerActorComponent
      return [lastTileX, lastTileY]
    }

    await it('is kept as far as one picture shows them all, counted together', async () => {
      const game = await run([SECOND, THIRD], { start: [35, 25] })
      const file = await game.save()
      const at = (playerId: string, tileX: number) => Object.assign(file.record.players[playerId], { tileX, tileY: 25 })
      at(ME, 35)
      at(SECOND, 15)
      // As far from me as the second, but the two are further apart than a picture is wide.
      at(THIRD, 60)
      await game.load(file)
      expect([placed(game.heroOf(ME)), placed(game.heroOf(SECOND))]).toStrictEqual([
        [35, 25],
        [15, 25],
      ])
      // Beside me, as whoever joins, and not on the same tile.
      const [x, y] = placed(game.heroOf(THIRD))
      expect([Math.abs((x ?? 0) - 35) <= 3, x === 35 && y === 25]).toStrictEqual([true, false])
      game.frame(2)
      expect(game.cutOff()).toStrictEqual([])
    })

    await it('is where they stand at once, however far from where the map begins, and all of them are seen', async () => {
      const game = await run([SECOND], { start: [4, 25] })
      const file = await game.save()
      const at = (playerId: string, tileX: number) => Object.assign(file.record.players[playerId], { tileX, tileY: 25 })
      at(ME, 62)
      at(SECOND, 36)
      await game.load(file)
      expect([game.column(ME), game.column(SECOND)]).toStrictEqual([62, 36])
      const { scale, step } = game.camera().group
      expect([scale, step < 4]).toStrictEqual([step, true])
      expect(game.cutOff()).toStrictEqual([])
    })
  })
}
