/**
 * What somebody at a device of their own lifts, throws and puts down is seen there at once, and
 * goes back when the leader has it otherwise. Whole engines and a line between them.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  CarriesComponent,
  ControlLockComponent,
  DialogueStateComponent,
  FigureLayersComponent,
  GameSaveStateComponent,
} from '../components/index.ts'
import type { Weather } from '../play-line/made-up-line.fixture.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { builtinSoundBank } from '../services/builtin-sounds.ts'
import { carriedBy, moveAside } from '../services/carrying.ts'
import { figurePoints } from '../services/figure-points.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { middleOf } from '../services/placed-picture.ts'
import { AudioSystem } from '../systems/audio.system.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { note, stone, thingsOf } from './carry-rig.ts'
import { carriedOverLine, IDLE, watchThings } from './carry-over-a-line-rig.ts'
import { leftBehindOn } from './left-behind-rig.ts'
import { FRAME_MS } from './over-a-line-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND, THIRD } from './seated-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

/** From the press to the picture: what was pressed in one frame is there in the next. */
const AT_ONCE_MS = 2 * FRAME_MS
const FAR: Weather = { delayMs: 150 }

/** How far the stone is seen to go in one frame at most, in px: more than a throw, and it jumps. */
const MOST_PX = 8

/** Looks after every frame how far the stone was seen to go since the one before. */
function watchTheWay(scene: MapScene) {
  let most = 0
  let before: readonly number[] | null = null
  scene.on('postupdate', () => {
    const thing = thingsOf(scene).thing('stone')
    if (!thing) return
    const hero = heroesIn(scene).find((one) => carriedBy(one) === thing)
    const over = hero?.get(FigureLayersComponent)?.layers.carried
    const head = hero && figurePoints(hero).head
    const move = thing.get(FigureLayersComponent)?.move
    const { x, y } = middleOf(thing)
    const now =
      hero && head && over
        ? [hero.pos.x + head.x + over.x, hero.pos.y + head.y + over.y]
        : [x + (move?.x ?? 0), y + (move?.y ?? 0)]
    if (before) most = Math.max(most, Math.hypot(now[0] - before[0], now[1] - before[1]))
    before = now
  })
  return () => most
}

/** Everybody beside a stone on (6, 5), over a line of 300 ms there and back: THIRD on its other side. */
async function beside(guests = 1, weather = FAR, thing = stone('stone', [6, 5])) {
  const run = await carriedOverLine(guests, { start: [9, 8], things: [thing] }, weather)
  await run.stand(SECOND, [5, 5], 'right', 1000)
  if (guests > 1) await run.stand(THIRD, [7, 5], 'left', 1000)
  const scenes = [run.leader.scene(), ...run.devices.map(({ game }) => game.scene())]
  const [leader, ...others] = scenes.map(watchThings)
  const mine = thingsOf(scenes[1])
  const wentPx = watchTheWay(scenes[1])
  const heard = scenes.map((scene) => {
    const played: string[] = []
    const player = { play: ({ id }: SoundEntry) => void played.push(id) }
    const config = { lift: 'chest', throw: 'open', step: '' }
    scene.world.add(new AudioSystem(scene.mapEvents, builtinSoundBank(), player, { config: () => config }))
    return played
  })
  return {
    ...run,
    mine,
    wentPx,
    /** What each device heard, the leader's first. */
    heard,
    been: () => [leader, ...others].map(({ been }) => been('stone')),
    faults: () => [leader, ...others].flatMap(({ faults }) => faults),
    async press(button: 'actionHeld' | 'attackHeld' = 'actionHeld', ms = AT_ONCE_MS) {
      const { wish } = run.devices[0]
      Object.assign(wish, { [button]: true })
      await run.pass(ms)
      Object.assign(wish, IDLE)
    },
  }
}

export default async () => {
  await describe('what somebody carries at a device of their own', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine', async () => {})
      return
    }
    await it('is lifted, thrown and put down as they press, and the leader says the same later', async () => {
      const run = await beside()
      const led = thingsOf(run.leader.scene())
      await run.press()
      expect([run.mine.carried(SECOND), led.carried(SECOND), run.mine.word()]).toStrictEqual(['stone', null, 'Throw'])
      await run.pass(1500)
      await run.press()
      expect([run.mine.tileOfThing('stone'), led.carried(SECOND)]).toStrictEqual([[8, 5], 'stone'])
      await run.pass(1500)
      await run.stand(SECOND, [7, 5], 'right', 1000)
      await run.press()
      await run.pass(1500)
      await run.press('attackHeld')
      expect([run.mine.tileOfThing('stone'), led.carried(SECOND)]).toStrictEqual([[8, 5], 'stone'])
      await run.pass(1500)
      // Each step once at both, and nothing in between.
      const way = ['6,5', SECOND, '8,5', SECOND, '8,5']
      expect(run.been()).toStrictEqual([way, way])
      const sounds = ['chest', 'open', 'chest']
      expect(run.heard).toStrictEqual([sounds, sounds])
      expect([run.faults(), run.differences()]).toStrictEqual([[], []])
    })

    await it('is read or lifted, whichever button they press, and the hole is there with the lift', async () => {
      const run = await beside(1, FAR, note('stone', [6, 5]))
      const [led, seen] = [run.leader.scene(), run.devices[0].game.scene()]
      await run.press('attackHeld')
      expect([run.mine.carried(SECOND), thingsOf(led).carried(SECOND)]).toStrictEqual(['stone', null])
      expect([leftBehindOn(seen), leftBehindOn(led)]).toStrictEqual([['stone 6,5'], []])
      await run.pass(1500)
      expect(run.differences()).toStrictEqual([])
      await run.press('attackHeld')
      expect([run.mine.tileOfThing('stone'), leftBehindOn(seen), leftBehindOn(led)]).toStrictEqual([
        [6, 5],
        [],
        ['stone 6,5'],
      ])
      await run.pass(1500)
      expect([run.faults(), run.differences()]).toStrictEqual([[], []])
      await run.press()
      await run.pass(1500)
      expect(run.mine.carried(SECOND)).toBe(null)
      for (const scene of [led, seen]) expect(SessionState.get(scene, DialogueStateComponent) !== null).toBe(true)
    })

    await it('follows one press after the other, before an answer to the first', async () => {
      const run = await beside()
      await run.press()
      await run.pass(64)
      await run.press()
      await run.pass(64)
      expect([run.mine.tileOfThing('stone'), thingsOf(run.leader.scene()).tileOfThing('stone')]).toStrictEqual([
        [8, 5],
        [6, 5],
      ])
      await run.pass(1500)
      expect(run.been()).toStrictEqual([
        ['6,5', SECOND, '8,5'],
        ['6,5', SECOND, '8,5'],
      ])
      expect(run.heard).toStrictEqual([
        ['chest', 'open'],
        ['chest', 'open'],
      ])
      expect([run.faults(), run.differences()]).toStrictEqual([[], []])
    })

    await it('goes over the head of whoever was first, and never is at two places', async () => {
      const run = await beside()
      await run.stand(ME, [6, 6], 'up', 1000)
      run.use(ME)
      await run.press()
      expect(run.mine.carried(SECOND)).toBe('stone')
      await run.pass(1500)
      expect(run.been()).toStrictEqual([
        ['6,5', ME],
        ['6,5', SECOND, ME],
      ])
      expect(run.wentPx() < MOST_PX).toBe(true)
      expect([run.faults(), run.differences()]).toStrictEqual([[], []])
    })

    await it('is for one of two who grab in the same moment, on every screen', async () => {
      const run = await beside(2)
      for (const { wish } of run.devices) Object.assign(wish, { actionHeld: true })
      await run.pass(AT_ONCE_MS)
      for (const { wish } of run.devices) Object.assign(wish, IDLE)
      expect([run.mine.carried(SECOND), thingsOf(run.devices[1].game.scene()).carried(THIRD)]).toStrictEqual([
        'stone',
        'stone',
      ])
      await run.pass(1500)
      const [first, ...others] = run.heads()
      expect(first).toHaveLength(1)
      for (const other of others) expect(other).toStrictEqual(first)
      expect([run.faults(), run.differences()]).toStrictEqual([[], []])
    })

    await it('is back where the leader has it when there was nothing to lift any more', async () => {
      const run = await beside()
      const scene = run.leader.scene()
      const onTheWay: Tile = [6, 5]
      moveAside(scene, scene.mapResource, { tileX: onTheWay[0], tileY: onTheWay[1] })
      const now = thingsOf(scene).tileOfThing('stone')
      expect(now).not.toStrictEqual(onTheWay)
      await run.press()
      expect(run.mine.carried(SECOND)).toBe('stone')
      await run.pass(1500)
      expect(run.been()[1]).toStrictEqual(['6,5', SECOND, now?.join()])
      expect(run.wentPx() < MOST_PX).toBe(true)
      expect([run.faults(), run.differences()]).toStrictEqual([[], []])
    })

    await it('is over the head again when the leader did not let it go', async () => {
      const run = await beside()
      await run.press()
      await run.pass(1500)
      // Somebody says something to them where the run is led, and they press before they hear of it.
      SessionState.set(run.leader.scene(), new ControlLockComponent())
      await run.press()
      expect(run.mine.tileOfThing('stone')).toStrictEqual([8, 5])
      await run.pass(1500)
      expect(run.been()).toStrictEqual([
        ['6,5', SECOND],
        ['6,5', SECOND, '8,5', SECOND],
      ])
      const given = heroOf(run.devices[0].game.scene(), SECOND)?.get(CarriesComponent)
      expect([given?.isGivenBack, run.faults()]).toStrictEqual([true, []])
      expect(run.heard).toStrictEqual([['chest'], ['chest', 'open']])
      expect(run.wentPx() < MOST_PX).toBe(true)
    })

    await it('ends as at the leader when they are hit in the moment they throw', async () => {
      for (const beforeMs of [0, 100, 200, 400]) {
        const run = await beside()
        await run.press()
        await run.pass(1500)
        await run.press()
        await run.pass(beforeMs)
        run.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId: SECOND }, amount: 1 })
        await run.pass(2000)
        expect([beforeMs, run.faults(), run.differences()]).toStrictEqual([beforeMs, [], []])
      }
    })

    await it('writes nothing into the save', async () => {
      const run = await beside()
      const saved = () => JSON.stringify(SessionState.get(run.devices[0].game.scene(), GameSaveStateComponent)?.world)
      const before = saved()
      await run.press()
      await run.pass(64)
      await run.press()
      await run.pass(64)
      expect(run.mine.tileOfThing('stone')).toStrictEqual([8, 5])
      expect(saved()).toBe(before)
      await run.pass(1500)
      expect(saved()).toBe(JSON.stringify(SessionState.get(run.leader.scene(), GameSaveStateComponent)?.world))
    })
  })
}
