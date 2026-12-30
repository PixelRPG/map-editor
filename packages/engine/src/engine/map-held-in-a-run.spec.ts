/** Nobody on a map beside the screen is there for a moment, and their seats wait: it is held, and goes on when they are back. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import {
  DialogueStateComponent,
  GameOverStateComponent,
  InputSourceComponent,
  InvulnerableUntilComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { whose } from '../services/hero-arrival.ts'
import { steerOverLine } from '../services/line-hands.ts'
import { setLineSeatAway } from '../services/line-seats.ts'
import { waitedForOn } from '../services/map-waits.ts'
import { pauseRun } from '../services/run-pause.ts'
import { isHeld, isPutAway, livingMaps } from '../services/scene-life.ts'
import { seatPlayers } from '../services/seats.ts'
import { EngineEvent } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { later, play, SECOND, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const WHERE = [6, 5] as const
/** Hurts whoever touches it. */
const SLIME = [
  { type: 'visual', spriteSetId: 'none', spriteId: 0 },
  { type: 'stats', maxHp: 3 },
  { type: 'hurtbox' },
  { type: 'hostile', behaviour: 'chase', aggroTiles: 3, contactDamage: 1, respawn: false },
]

interface Apart {
  readonly others?: readonly string[]
  /** Who is in the room with me. */
  readonly here?: readonly string[]
  /** Where an enemy is in the cave. */
  readonly slimeAt?: readonly [number, number]
}

/** I am in the room, and `others` in the cave, each at a device of their own. */
async function apart({ others = [SECOND], here = [], slimeAt }: Apart = {}) {
  const everybody = [...others, ...here]
  const game = await play(everybody, { figures: { slime: SLIME }, getsUp: false })
  const { engine, maps } = game
  engine.setRuntimeMode(false)
  const [tileX, tileY] = slimeAt ?? []
  maps.cave.objectPlacements = slimeAt
    ? [{ id: 'slime', defId: 'slime', layerId: 'ground', tileX, tileY } as never]
    : []
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  const sit = (...playerIds: string[]) => {
    const seats = playerIds.map((playerId) => ({ playerId, source: { kind: 'line' } as const }))
    const mine = { playerId: ME, source: { kind: 'keyboard', part: 'whole' } as const }
    seatPlayers(engine.excalibur, seats.length > 0 ? [mine, ...seats] : [], ME)
  }
  for (const playerId of everybody) {
    steerOverLine(engine.excalibur, playerId, {
      begin: () => {},
      steer: (hero) => void Object.assign(hero.get(InputSourceComponent) ?? {}, { moveX: 0, moveY: 0 }),
    })
  }
  sit(...everybody)
  game.frame(2)
  const { loader } = engine as unknown as { loader: ProjectLoader }
  await loader.playElsewhere('cave', others, { tileX: WHERE[0], tileY: WHERE[1] })
  const cave = loader.mapElsewhere('cave')
  if (!cave) throw new Error('nobody plays in the cave')
  game.frame(2)
  /** Nothing comes from `playerId` any more, or `ms` = null: they are back. */
  const away = (playerId: string, ms: number | null = 0) => setLineSeatAway(engine.excalibur, playerId, ms, ME)
  return {
    ...game,
    cave,
    sit,
    away,
    back: (playerId: string) => away(playerId, null),
    there: (playerId: string) => heroOf(cave, playerId) as Actor,
    clock: () => combatSession(cave).nowMs,
    text: () => SessionState.get(cave, DialogueStateComponent),
    say: () => cave.mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Drip.', playerId: SECOND } as never),
    hurtThere: (playerId: string, amount: number) =>
      cave.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId }, amount }),
    maps: () => livingMaps(engine.excalibur).length,
    saved: async () => {
      await later()
      return game.files.splice(0)
    },
  }
}

export default async () => {
  await describe('a map whose only player is away for a moment', async () => {
    if (!DOM_AVAILABLE) return

    await it('stands still with all that is under way, and goes on when they are back', async () => {
      const { cave, away, back, there, frame, clock, say, text, maps } = await apart()
      say()
      frame(2)
      const [hero, open] = [there(SECOND), text()]
      expect(open === null).toBe(false)
      const seen = JSON.stringify(open)
      const at = tileOf(hero)
      away(SECOND)
      const before = clock()
      frame(100, 100)
      expect([isHeld(cave), clock() - before, maps()]).toStrictEqual([true, 0, 2])
      expect([text() === open, JSON.stringify(text())]).toStrictEqual([true, seen])
      back(SECOND)
      frame(1, 100)
      expect([isHeld(cave), Math.round(clock() - before)]).toStrictEqual([false, 100])
      expect([there(SECOND) === hero, text() === open, tileOf(hero)]).toStrictEqual([true, true, at])
    })

    await it('hurts nobody in the moment they come back into a fight', async () => {
      const { away, back, there, frame } = await apart({ slimeAt: WHERE })
      const hp = () => there(SECOND).get(StatsRuntimeComponent)?.hp ?? 0
      // It hits every two and a half seconds, so the next one is due in the first second.
      frame(20, 100)
      away(SECOND)
      frame()
      const before = hp()
      back(SECOND)
      frame(10, 100)
      expect(hp()).toBe(before)
      frame(20, 100)
      expect(hp() < before).toBe(true)
    })

    await it('keeps nobody from saving, but for a text that is open there', async () => {
      const { engine, cave, away, frame, put, saved, say, back, text } = await apart({ slimeAt: WHERE })
      const leave = () => engine.mapEvents?.emit(EngineEvent.PLAYER_LEAVES, {})
      put(ME, [7, 7])
      leave()
      expect((await saved()).length).toBe(0)
      away(SECOND)
      frame()
      leave()
      const [file] = await saved()
      expect([file.mapName, file.record.players[SECOND].mapId]).toStrictEqual(['Room', 'cave'])
      back(SECOND)
      say()
      frame()
      expect(text() === null).toBe(false)
      away(SECOND)
      frame()
      // Something is new.
      put(ME, [8, 7])
      leave()
      expect((await saved()).length).toBe(0)
      SessionState.unset(cave, DialogueStateComponent)
      leave()
      expect((await saved()).length).toBe(1)
    })

    await it('does not count as somebody who stands when the others are out', async () => {
      const { away, hurt, frame, scene, cave } = await apart()
      away(SECOND)
      frame()
      hurt(ME, 9)
      frame(2)
      expect(SessionState.get(scene(), GameOverStateComponent) === null).toBe(false)
      expect(isPutAway(cave)).toBe(false)
    })

    await it('ends at once when nobody waits for them any more, also in a pause and with a text open', async () => {
      for (const isPaused of [false, true]) {
        const { cave, away, sit, frame, player, engine, scene, maps, say } = await apart()
        cave.mapEvents.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1, playerId: SECOND })
        say()
        frame(2)
        away(SECOND)
        frame()
        if (isPaused) pauseRun(scene())
        sit()
        frame()
        expect([isPutAway(cave), maps()]).toStrictEqual([true, 1])
        engine.resumeRun()
        frame(2)
        expect([player(ME)?.bag, player(SECOND)?.bag]).toStrictEqual([{ apple: 1 }, {}])
      }
    })

    await it('keeps nobody waiting for the things of somebody who stops elsewhere', async () => {
      const { away, sit, frame, player, engine, say, text } = await apart({ here: [THIRD] })
      engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1, playerId: THIRD })
      say()
      frame(2)
      away(SECOND)
      frame()
      sit(SECOND)
      away(SECOND)
      frame(3)
      expect([text() === null, player(ME)?.bag, player(THIRD)?.bag]).toStrictEqual([false, { apple: 1 }, {}])
    })

    await it('is met as it is by those who come to it, and whoever comes back does so beside them', async () => {
      const { cave, engine, scene, away, back, say, text, frame, clock, maps } = await apart()
      say()
      frame()
      const open = text()
      away(SECOND)
      frame()
      const before = clock()
      await engine.loadMap('cave', { keepRuntimeMode: true })
      expect([scene() === cave, isHeld(cave), text() === open, maps()]).toStrictEqual([true, false, true, 1])
      frame(2, 100)
      expect([clock() > before, heroesIn(cave).map(whose)]).toStrictEqual([true, [ME]])
      back(SECOND)
      frame(2)
      expect(heroesIn(cave).map(whose)).toStrictEqual([ME, SECOND])
    })
  })

  await describe('two on a map beside the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('play on when one is away, who comes back there where they were', async () => {
      const { cave, away, back, there, frame, clock, scene } = await apart({ others: [SECOND, THIRD] })
      const at = tileOf(there(THIRD))
      away(THIRD)
      const before = clock()
      frame(3, 100)
      expect([isHeld(cave), clock() > before, heroesIn(cave).map(whose)]).toStrictEqual([false, true, [SECOND]])
      back(THIRD)
      frame(2)
      expect([heroesIn(scene()).map(whose), tileOf(there(THIRD))]).toStrictEqual([[ME], at])
      expect(waitedForOn(cave)).toStrictEqual([])
    })

    await it('go on fighting, and nothing hurts whoever comes back into that at once', async () => {
      const { away, back, there, frame } = await apart({ others: [SECOND, THIRD], slimeAt: WHERE })
      away(THIRD)
      frame()
      back(THIRD)
      frame()
      expect([SECOND, THIRD].map((id) => there(id).get(InvulnerableUntilComponent)?.isShown)).toStrictEqual([
        undefined,
        true,
      ])
    })

    await it('are not joined there by whoever gets the seat of somebody who gave up', async () => {
      const { cave, away, sit, frame, scene } = await apart({ others: [SECOND, THIRD] })
      away(THIRD)
      frame()
      sit(SECOND)
      frame()
      sit(SECOND, THIRD)
      frame(2)
      expect([scene(), cave].map((map) => heroesIn(map).map(whose))).toStrictEqual([[ME, THIRD], [SECOND]])
    })

    await it('come back to the nearest free tile when somebody put a thing on theirs', async () => {
      const { cave, away, back, there, frame } = await apart({ others: [SECOND, THIRD] })
      const [tileX, tileY] = tileOf(there(THIRD))
      away(THIRD)
      frame()
      const tile = cave.mapResource.getTileMapForPlane('ground')?.getTile(tileX, tileY)
      if (tile) tile.isSolid = true
      back(THIRD)
      frame(2)
      const [x, y] = tileOf(there(THIRD))
      expect(Math.abs(x - tileX) + Math.abs(y - tileY)).toBe(1)
    })

    await it('hold it until the last of them gives up', async () => {
      const { cave, away, back, sit, frame, player, maps, hurtThere } = await apart({ others: [SECOND, THIRD] })
      away(THIRD)
      frame(2)
      away(SECOND)
      frame(2)
      expect(isHeld(cave)).toBe(true)
      hurtThere(SECOND, 2)
      sit(THIRD)
      away(THIRD)
      frame(3)
      expect([isHeld(cave), isPutAway(cave), heroesIn(cave).length]).toStrictEqual([true, false, 0])
      expect((player(SECOND)?.components.stats as { hp?: number }).hp).toBe(3)
      back(THIRD)
      frame(2)
      expect([isHeld(cave), heroesIn(cave).map(whose)]).toStrictEqual([false, [THIRD]])
      away(THIRD)
      frame(2)
      sit()
      frame()
      expect([isPutAway(cave), maps()]).toStrictEqual([true, 1])
    })
  })
}
