/** Whoever plays along sees the map their own hero is on, and hears nothing of the others. Whole engines, one that leads and one for each guest. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { DialogueStateComponent, HudStateComponent, type HudPipRows, MenuStateComponent } from '../components/index.ts'
import { PLACES_KIND, SCENE_KIND } from '../play-line/messages.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { heroOf } from '../services/heroes.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { playsElsewhere } from '../services/who-is-elsewhere.ts'
import { PLAYER_NEWS_SLOT } from '../systems/player-news.system.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { AT, FRAME_MS, placesOn, type Told, together } from './over-a-line-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const scenesOf = (told: readonly Told[]) => told.filter(({ kind }) => kind === SCENE_KIND).map(({ map }) => map?.id)
const numbersOf = (told: readonly Told[]) => [...new Set(told.flatMap(({ scene }) => scene ?? []))]

export default async () => {
  await describe('two who play along on two maps', async () => {
    if (!DOM_AVAILABLE) return

    await it('see each the map their hero is on, and are told of no other', async () => {
      const run = await together(2)
      const [ben, cat] = run.devices
      expect([ben.along.plays, cat.along.plays]).toStrictEqual([SECOND, THIRD])
      expect(cat.sees()).toStrictEqual(run.sees())
      ben.told()
      cat.told()
      await run.part(SECOND)
      expect([ben.along.problem, ben.along.isLooking]).toStrictEqual([null, true])
      expect(ben.sees()).toStrictEqual(run.seesCave())
      expect(run.seesCave()).toStrictEqual(['cave', [[SECOND, AT.tileX, AT.tileY]]])
      expect(cat.sees()).toStrictEqual(run.sees())
      const bens = ben.told()
      expect(scenesOf(bens)).toStrictEqual(['cave'])
      expect(bens.find(({ kind }) => kind === SCENE_KIND)?.byDoor).toBe(true)
      // Nothing has begun anew for whoever stayed.
      const heard = cat.told()
      expect([scenesOf(heard), numbersOf(heard).length]).toStrictEqual([[], 1])
      await run.pass()
      const [here, there] = [numbersOf(ben.told()), numbersOf(cat.told())]
      expect([here.length, there.length, here[0] === there[0]]).toStrictEqual([1, 1, false])
    })

    await it('know each where the others are, and hear once that somebody went', async () => {
      const run = await together(2)
      const [ben, mia] = run.devices
      const elsewhere = ({ game }: typeof ben) =>
        playsElsewhere(game.scene()).map(({ playerId, number, mapId }) => [playerId, number, mapId])
      expect(elsewhere(ben)).toStrictEqual([])
      const lines = new Set<string>()
      await run.go(SECOND)
      for (let i = 0; i < 30; i++) {
        await run.pass(100)
        const line = SessionState.get(mia.game.scene(), HudStateComponent)?.values.get(PLAYER_NEWS_SLOT)
        if (typeof line === 'object' && 'text' in line) lines.add(line.text)
      }
      expect([elsewhere(ben), elsewhere(mia)]).toStrictEqual([
        [
          [ME, 1, 'room'],
          [THIRD, 3, 'room'],
        ],
        [[SECOND, 2, 'cave']],
      ])
      expect([...lines]).toStrictEqual(['Player 2 is somewhere else now: Cave'])
      // The hearts of all are there on every device, those of whoever is elsewhere, too.
      const hearts = () =>
        (SessionState.get(mia.game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT) as HudPipRows).rows
      expect(hearts().map(({ number }) => number)).toStrictEqual([1, 2, 3])
      const { filled } = hearts()[1]
      run.cave().mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId: SECOND }, amount: 1 })
      await run.pass()
      expect(hearts()[1].filled).toBe(filled - 1)
    })

    await it('walk there by their own hands, each on their map', async () => {
      const run = await together(2)
      const [ben, cat] = run.devices
      await run.part(SECOND)
      ben.wish.moveX = 1
      cat.wish.moveY = 1
      await run.pass(500)
      ben.wish.moveX = cat.wish.moveY = 0
      await run.pass()
      expect(tileOf(heroOf(run.cave(), SECOND) as Actor)[0] > AT.tileX).toBe(true)
      expect(tileOf(heroOf(run.leader.scene(), THIRD) as Actor)[1] > 5).toBe(true)
      expect(ben.sees()).toStrictEqual(run.seesCave())
      expect(cat.sees()).toStrictEqual(run.sees())
    })

    await it('stand where they came in until they press something there', async () => {
      const run = await together(1)
      const [ben] = run.devices
      ben.wish.moveX = 1
      await run.pass(200)
      await run.go(SECOND)
      const hero = heroOf(run.cave(), SECOND) as Actor
      const { x } = hero.pos
      // What they still press is meant for the room.
      await run.pass(3 * FRAME_MS)
      expect(hero.pos.x).toBe(x)
      await run.pass(900)
      expect(hero.pos.x > x).toBe(true)
    })

    await it('do not see a glide where time was skipped on their map, and only there', async () => {
      const run = await together(2)
      await run.part(SECOND)
      const jumps = () =>
        run.devices.map((one) => one.told().findLast(({ kind }) => kind === PLACES_KIND)?.jumps ?? Number.NaN)
      const before = jumps()
      run.cave().mapEvents.emit(EngineEvent.FRAME_SKIPPED, { elapsedMs: 500 })
      await run.pass(200)
      const after = jumps()
      expect(after.map((count, i) => count - before[i])).toStrictEqual([1, 0])
    })

    await it('read a text where it is said, and go on with it there', async () => {
      const run = await together(2)
      const [ben, cat] = run.devices
      await run.part(SECOND)
      run.say(run.cave(), 'Drip.')
      await run.pass(200)
      expect([ben.texts, cat.texts]).toStrictEqual([['Drip.'], []])
      expect([ben.isTextOpen(), cat.isTextOpen()]).toStrictEqual([true, false])
      run.say(run.leader.scene(), 'Hello.')
      await run.pass(200)
      expect([ben.texts, cat.texts]).toStrictEqual([['Drip.'], ['Hello.']])
      // Two presses: one shows all of it, one closes it.
      for (let press = 0; press < 2; press++) {
        ben.wish.actionHeld = true
        await run.pass(100)
        ben.wish.actionHeld = false
        await run.pass(400)
      }
      expect([ben.isTextOpen(), SessionState.get(run.cave(), DialogueStateComponent)]).toStrictEqual([false, null])
      expect(cat.isTextOpen()).toBe(true)
    })

    await it('hear the last word that was said before one of them went', async () => {
      const run = await together(1)
      const [ben] = run.devices
      const room = run.leader.scene()
      const { elsewhere } = run.loader as unknown as { elsewhere: { add(id: string, scene: MapScene): Promise<void> } }
      const add = elsewhere.add.bind(elsewhere)
      elsewhere.add = (id, scene) => {
        run.say(room, 'See you!')
        return add(id, scene)
      }
      await run.part(SECOND)
      expect(ben.texts).toStrictEqual(['See you!'])
      expect(ben.isTextOpen()).toBe(false)
    })
  })

  await describe('whoever comes in while the run is on two maps', async () => {
    if (!DOM_AVAILABLE) return

    await it('sees the map on the screen of the leader, and only the text that is open there', async () => {
      for (const isPlaying of [true, false]) {
        const run = await together(1)
        await run.part(SECOND)
        run.say(run.cave(), 'Drip.')
        await run.pass(100)
        const late = await run.comes(undefined, isPlaying)
        expect(late.along.plays).toBe(isPlaying ? THIRD : null)
        expect([late.sees(), late.isTextOpen()]).toStrictEqual([run.sees(), false])
        run.say(run.leader.scene(), 'Hello.')
        await run.pass(200)
        expect([late.isTextOpen(), run.devices[0].texts]).toStrictEqual([true, ['Drip.']])
      }
    })

    await it('comes back to the map that waits for them, with the text that is open on it', async () => {
      const run = await together(1)
      const [ben] = run.devices
      run.engine.together.doorKeeps([{ seat: 1 } as never])
      await run.part(SECOND)
      run.say(run.cave(), 'Drip.')
      await run.pass(100)
      ben.line.hangUp()
      await run.pass(1000)
      const back = await run.comes({ place: 1, isBack: true })
      expect([back.along.plays, back.along.problem]).toStrictEqual([SECOND, null])
      expect(scenesOf(back.told()).at(-1)).toBe('cave')
      expect([back.sees(), back.isTextOpen()]).toStrictEqual([run.seesCave(), true])
    })
  })

  await describe('somebody whose line broke while others play on where they were', async () => {
    if (!DOM_AVAILABLE) return

    await it('comes back to that map, and sees no other on the way', async () => {
      const run = await together(2)
      const [ben] = run.devices
      run.engine.together.doorKeeps([{ seat: 1 } as never, { seat: 2 } as never])
      await run.part(SECOND, THIRD)
      ben.line.hangUp()
      await run.pass(1000)
      expect(heroOf(run.cave(), SECOND)).toBe(null)
      const back = await run.comes({ place: 1, isBack: true })
      expect([back.along.plays, scenesOf(back.told())]).toStrictEqual([SECOND, ['cave']])
      expect(back.sees()).toStrictEqual(run.seesCave())
    })

    await it('sees the closing words when the story ended meanwhile, on either map', async () => {
      for (const isElsewhere of [false, true]) {
        const run = await together(1)
        const [ben] = run.devices
        if (isElsewhere) await run.part(SECOND)
        ben.line.cut(true)
        // Longer than it takes until their hero waits off the map (`AWAY_MS`).
        await run.pass(4000)
        run.leader.scene().mapEvents.emit(EngineEvent.ENDING_REACHED, { text: 'They all ate cake.' })
        await run.pass(2000)
        ben.line.cut(false)
        await run.pass(3000)
        const menu = SessionState.get(ben.game.scene(), MenuStateComponent)
        expect(menu && topMenuPage(menu).id).toBe('looks-on-over')
      }
    })
  })

  await describe('what is told of a scene that is over', async () => {
    if (!DOM_AVAILABLE) return

    await it('is the last word that was said on it', async () => {
      const run = await together(1)
      run.say(run.leader.scene(), 'Bye!')
      await run.engine.loadMap('cave', { keepRuntimeMode: true })
      await run.pass()
      expect([run.devices[0].texts, run.devices[0].isTextOpen()]).toStrictEqual([['Bye!'], false])
    })

    for (const way of ['to another map', 'off the line'] as const) {
      await it(`is not kept for the next one when the last who saw the map has gone ${way}`, async () => {
        const run = await together(1)
        const [ben] = run.devices
        const room = run.leader.scene()
        run.engine.together.doorKeeps([{ seat: 1 } as never])
        if (way === 'to another map') {
          const { elsewhere } = run.loader as unknown as {
            elsewhere: { add(id: string, scene: MapScene): Promise<void> }
          }
          const add = elsewhere.add.bind(elsewhere)
          elsewhere.add = (id, scene) => {
            run.say(room, 'See you!')
            return add(id, scene)
          }
          await run.part(SECOND)
        } else {
          run.say(room, 'See you!')
          ben.line.hangUp()
          await run.pass()
        }
        expect(SessionState.get(room, DialogueStateComponent) === null).toBe(false)
        room.mapEvents.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
        await run.pass()
        expect(SessionState.get(room, DialogueStateComponent)).toBe(null)
        const next = await run.comes(way === 'off the line' ? { place: 1, isBack: true } : undefined)
        expect(next.sees()).toStrictEqual(run.sees())
        await run.pass()
        expect([next.texts, next.isTextOpen()]).toStrictEqual([[], false])
      })
    }

    await it('is not a text of the run before', async () => {
      const run = await together(0)
      run.say(run.leader.scene(), 'Hello.')
      const scene = run.leader.scene()
      run.engine.setRuntimeMode(false)
      await run.engine.newGame()
      // The map is still open, so it is the same scene, and only the run is another one.
      expect(run.leader.scene() === scene).toBe(true)
      const late = await run.comes()
      expect([late.sees(), late.isTextOpen()]).toStrictEqual([run.sees(), false])
    })
  })

  await describe('two maps of a run', async () => {
    if (!DOM_AVAILABLE) return

    await it('become one for those who play along when those at the screen come there, and nothing begins anew', async () => {
      const run = await together(2)
      const [ben, cat] = run.devices
      await run.part(SECOND)
      ben.told()
      cat.told()
      await run.engine.loadMap('cave', { keepRuntimeMode: true })
      await run.pass()
      expect([scenesOf(ben.told()), scenesOf(cat.told())]).toStrictEqual([[], ['cave']])
      for (const one of [ben, cat]) expect(one.sees()).toStrictEqual(run.sees())
      expect(run.sees()[1]?.length).toBe(3)
    })

    await it('go by a door of their own map to the others, and a new game after it is none', async () => {
      const run = await together(2)
      const [ben] = run.devices
      await run.part(SECOND)
      ben.told()
      const door = { targetMapId: 'room', targetTileX: 8, targetTileY: 8, playerId: SECOND }
      run.cave().mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, door)
      await run.pass()
      const doorsIn = (told: readonly Told[]) =>
        told.filter(({ kind }) => kind === SCENE_KIND).map(({ byDoor }) => byDoor)
      expect(doorsIn(ben.told())).toStrictEqual([true])
      expect(ben.sees()).toStrictEqual(run.sees())
      expect(run.sees()[1]?.length).toBe(3)
      await run.engine.newGame()
      await run.pass()
      expect(doorsIn(ben.told())).toStrictEqual([false])
    })

    await it('are two for whoever stays when those at the screen go, and one again when they come after them', async () => {
      const run = await together(2)
      const [ben, cat] = run.devices
      const takes = (playerId: string) =>
        run.engine.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, {
          targetMapId: 'cave',
          targetTileX: 8,
          targetTileY: 8,
          playerId,
        })
      const doorsIn = (told: readonly Told[]) =>
        told.filter(({ kind }) => kind === SCENE_KIND).map(({ byDoor }) => byDoor)
      ben.told()
      cat.told()
      takes(SECOND)
      // It is built over several frames.
      for (let i = 0; i < 100 && run.loader.isChanging; i++) await run.pass(FRAME_MS)
      await run.pass()
      expect(ben.sees()).toStrictEqual(run.seesCave())
      expect([doorsIn(ben.told()), doorsIn(cat.told())]).toStrictEqual([[true], []])
      takes(ME)
      await run.pass()
      expect([run.engine.currentMapId, run.sees()]).toStrictEqual(['cave', ben.sees()])
      expect(cat.sees()).toStrictEqual(['room', placesOn(run.loader.mapElsewhere('room') as MapScene)])
      expect([doorsIn(ben.told()), doorsIn(cat.told())]).toStrictEqual([[], []])
      // The door of those at the screen began no map, so the next one there is no door's.
      await run.engine.newGame('cave')
      await run.pass()
      for (const one of [ben, cat]) {
        expect(doorsIn(one.told())).toStrictEqual([false])
        expect(one.sees()).toStrictEqual(run.sees())
      }
    })

    await it('are both over when the run is, and the next one is seen by all', async () => {
      const run = await together(2)
      await run.part(SECOND)
      run.engine.setRuntimeMode(false)
      await run.pass()
      expect(run.devices.map(({ along }) => along.isLooking)).toStrictEqual([false, false])
      run.engine.setRuntimeMode(true)
      await run.pass()
      for (const one of run.devices) expect(one.sees()).toStrictEqual(run.sees())
    })
  })
}
