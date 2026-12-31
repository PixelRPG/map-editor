/**
 * Things are carried about by people at devices of their own: each sees what is over whose head
 * and where things stand, and lifts with their own keys. Whole engines and a line between them.
 *
 * `carryOverALine` is people who do whatever comes to their mind over a line that is late and
 * loses messages; `PIXELRPG_SEEDS=100-106` takes other seeds (`scripts/random-games.mjs`).
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor, Scene } from 'excalibur'
import {
  CarriesComponent,
  FigureLayersComponent,
  GameSaveStateComponent,
  LedBodyComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { dice, type Weather } from '../play-line/made-up-line.fixture.ts'
import { sceneInWords } from '../play-line/two-devices.fixture.ts'
import { builtinSoundBank } from '../services/builtin-sounds.ts'
import { moveAside } from '../services/carrying.ts'
import { cellOf, figureSheet, roleOf } from '../services/figure-sheet.fixture.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { heroOf } from '../services/heroes.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { AudioSystem } from '../systems/audio.system.ts'
import type { Facing } from '../types/data/index.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { InputIntent } from '../utils/player-input.ts'
import { pot, stone, thingsOf } from './carry-rig.ts'
import { together } from './over-a-line-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND, THIRD } from './seated-rig.ts'
import { type Field, ME, type Tile } from './two-heroes-rig.ts'

/** By the name `PIXELRPG_AT_RANDOM` and the nightly run have for them; `scripts/random-games.mjs` reads the names here. */
const CASES = {
  carryOverALine: 2,
} as const
type Case = keyof typeof CASES
const TURNS = 15
const TILE = 16
const WEATHER: Weather = { delayMs: 80, jitterMs: 60, loss: 0.1, losesSure: true }
const IDLE: InputIntent = { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false }
const WAYS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

async function carriedOverLine(guests: number, ground: Partial<Field>, weather?: Weather) {
  const run = await together(guests, { ...ground, canCarry: true }, weather)
  const led = () => run.leader.scene()
  const heroThere = (playerId: string): Actor => {
    const hero = heroOf(led(), playerId)
    if (!hero) throw new Error(`${playerId} has no hero`)
    return hero
  }
  const device = (playerId: string) => run.devices[playerId === SECOND ? 0 : 1]
  return {
    ...run,
    device,
    /** `playerId` stands there and looks that way, and everybody sees it. */
    async stand(playerId: string, at: Tile, facing: Facing, ms?: number) {
      const scene = led()
      arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, heroThere(playerId), {
        tileX: at[0],
        tileY: at[1],
      })
      run.leader.frame()
      heroThere(playerId).get(PlayerActorComponent).facing = facing
      await run.pass(ms)
    },
    /** The one who leads presses the action button. */
    use(playerId: string): void {
      const { lastTileX, lastTileY, facing } = heroThere(playerId).get(PlayerActorComponent)
      const press = { playerId, tileX: lastTileX ?? 0, tileY: lastTileY ?? 0, facing }
      run.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, press)
    },
    /** A guest presses a button at their own device. */
    async press(playerId: string, button: 'actionHeld' | 'attackHeld' = 'actionHeld') {
      const { wish } = device(playerId)
      Object.assign(wish, { [button]: true })
      await run.pass(64)
      Object.assign(wish, IDLE)
      await run.pass()
    },
    /** The one who leads presses the other button. */
    async putDown() {
      Object.assign(run.mine, { attackHeld: true })
      await run.pass(64)
      Object.assign(run.mine, IDLE)
      await run.pass()
    },
    /** What is over whose head, by each device; the one that leads is the first. */
    heads: () => [led(), ...run.devices.map(({ game }) => game.scene())].map(overHeads),
    /** What a device shows otherwise than the one that leads. */
    differences(): string[] {
      const here = inWords(led())
      return run.devices.flatMap(({ game, along }, i) => {
        const there = inWords(game.scene())
        return [
          ...(along.problem ? [`${i}: ${along.problem}`] : []),
          ...here.filter((words) => !there.includes(words)).map((words) => `${i}, only led: ${words}`),
          ...there.filter((words) => !here.includes(words)).map((words) => `${i}, only shown: ${words}`),
        ]
      })
    },
  }
}

const overHeads = (scene: Scene): string[] =>
  [ME, SECOND, THIRD].flatMap((playerId) => {
    const id = heroOf(scene, playerId)?.get(CarriesComponent)?.thing.get(PlacementIdComponent)?.id
    return id ? [`${playerId} ${id}`] : []
  })

/** With the tiles that stop somebody, which nobody sees in a body. */
const inWords = (scene: MapScene): string[] => {
  const { columns, rows } = scene.mapResource.mapData
  const ground = scene.mapResource.getTileMapForPlane('ground')
  const solid = Array.from({ length: columns * rows }, (_, i) => [i % columns, Math.floor(i / columns)]).filter(
    ([x, y]) => ground?.getTile(x, y)?.isSolid,
  )
  return [...sceneInWords(scene), `solid ${solid.join(' ')}`]
}

async function playAtRandom(seed: number, guests: number) {
  const roll = dice(seed)
  const one = <T>(all: readonly T[]): T => all[Math.floor(roll() * all.length)]
  const STONES: Tile[] = [
    [2, 2],
    [6, 2],
    [3, 6],
    [7, 7],
  ]
  const walls: Tile[] = [
    [4, 4],
    [4, 3],
    [8, 2],
  ]
  // Nobody ever gets into a wall, and each device would push them out of it another way.
  const isOpen = ([x, y]: readonly number[]) => x >= 0 && !walls.some((wall) => wall[0] === x && wall[1] === y)
  const run = await carriedOverLine(
    guests,
    {
      things: STONES.map((at, i) => (i > 1 ? pot : stone)(`stone-${i}`, at)),
      walls,
    },
    { ...WEATHER, seed },
  )
  const everybody = [ME, SECOND, THIRD].slice(0, guests + 1)
  const log: string[] = []
  const faults: string[] = []
  let carried = 0
  const deeds: Record<string, (playerId: string) => unknown> = {
    fetch: async (playerId) => {
      const at = thingsOf(run.leader.scene()).tileOfThing(`stone-${Math.floor(roll() * STONES.length)}`)
      if (at && isOpen([at[0] - 1, at[1]])) await run.stand(playerId, [at[0] - 1, at[1]], 'right')
      await deeds.use(playerId)
    },
    use: (playerId) => (playerId === ME ? run.use(ME) : run.press(playerId)),
    strike: (playerId) => (playerId === ME ? run.putDown() : run.press(playerId, 'attackHeld')),
    walk: async (playerId) => {
      const [moveX, moveY] = one(WAYS)
      const wish = playerId === ME ? run.mine : run.device(playerId).wish
      Object.assign(wish, { moveX, moveY })
      await run.pass(300)
      Object.assign(wish, IDLE)
    },
    // Everybody at once, and nobody waits for an answer.
    both: async () => {
      for (const { wish } of run.devices) Object.assign(wish, { actionHeld: true, moveX: one([-1, 0, 1]) })
      await run.pass(200)
      for (const { wish } of run.devices) Object.assign(wish, IDLE)
    },
    hurt: (playerId) => run.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId }, amount: 1 }),
  }
  for (let turn = 0; turn < TURNS && faults.length === 0; turn++) {
    // The first one always lifts something, or a game may go by in which nobody does.
    const next = turn === 0 ? 'fetch' : one(['fetch', 'fetch', 'use', 'strike', 'walk', 'walk', 'both', 'hurt'])
    const [who, what] = [one(everybody), next]
    log.push(`${turn}: ${who} ${what}`)
    await deeds[what](who)
    await run.pass(1500)
    carried += overHeads(run.leader.scene()).length
    faults.push(...run.differences())
  }
  return { faults, log, carried }
}

declare const process: { env: Record<string, string | undefined> }
const [FROM, TO] = (process.env.PIXELRPG_SEEDS ?? '1-1').split('-').map(Number)
const asked = process.env.PIXELRPG_AT_RANDOM ?? ''
const isCase = (name: string): name is Case => Object.hasOwn(CASES, name)

export default async () => {
  await describe('things that are carried, over a line', async () => {
    if (asked !== '') return
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine', async () => {})
      return
    }

    await it('raise the arms of whoever carries at every device, from the sheet each of them has', async () => {
      const sheet = figureSheet([4, 4, 4], roleOf('idle-right', 0), roleOf('carry-left', 1), roleOf('idle-down', 2))
      const run = await carriedOverLine(1, { things: [stone('stone', [6, 5])], sheets: { none: sheet } })
      const seen = (playerId: string) =>
        [run.leader.scene(), run.devices[0].game.scene()].map((scene) => {
          const hero = heroOf(scene, playerId)
          return hero && cellOf(hero)
        })
      for (const [playerId, use] of [
        [ME, async () => run.use(ME)],
        [SECOND, () => run.press(SECOND)],
      ] as const) {
        const at = thingsOf(run.leader.scene()).tileOfThing('stone') ?? [0, 0]
        await run.stand(playerId, [at[0] - 1, at[1]], 'right')
        expect(seen(playerId)).toStrictEqual(['0', '0'])
        await use()
        await run.pass(600)
        expect(seen(playerId)).toStrictEqual(['1m', '1m'])
        await use()
        await run.pass(600)
        expect(seen(playerId)).toStrictEqual(['0', '0'])
      }
    })

    await it('are over the head at every device, and on the same tile again after', async () => {
      const run = await carriedOverLine(1, { things: [stone('stone', [6, 5])] })
      await run.stand(ME, [5, 5], 'right')
      expect(run.differences()).toStrictEqual([])
      run.use(ME)
      await run.pass()
      expect(run.heads()).toStrictEqual([[`${ME} stone`], [`${ME} stone`]])
      expect(run.differences()).toStrictEqual([])
      const guest = thingsOf(run.devices[0].game.scene())
      expect([guest.tileOfThing('stone'), guest.isSolid([6, 5])]).toStrictEqual([null, false])
      await run.stand(ME, [3, 3], 'down')
      await run.putDown()
      expect(run.heads()).toStrictEqual([[], []])
      expect([guest.tileOfThing('stone'), guest.isSolid([3, 4])]).toStrictEqual([[3, 4], true])
      expect(run.differences()).toStrictEqual([])
    })

    await it('are lifted and put down by the key of whoever plays along, and their button says so', async () => {
      const run = await carriedOverLine(1, { things: [stone('stone', [6, 5])] })
      await run.stand(SECOND, [5, 5], 'right')
      const mine = thingsOf(run.devices[0].game.scene())
      expect(mine.word()).toBe('Lift')
      await run.press(SECOND)
      expect([run.heads(), mine.word()]).toStrictEqual([[[`${SECOND} stone`], [`${SECOND} stone`]], 'Throw'])
      await run.press(SECOND, 'attackHeld')
      expect([mine.tileOfThing('stone'), mine.word()]).toStrictEqual([[6, 5], 'Lift'])
      await run.press(SECOND)
      await run.press(SECOND, 'attackHeld')
      expect([run.heads(), mine.tileOfThing('stone')]).toStrictEqual([
        [[], []],
        [6, 5],
      ])
      expect(run.differences()).toStrictEqual([])
    })

    await it('are lifted by a tap of whoever plays along, whichever way they look', async () => {
      const run = await carriedOverLine(1, { start: [9, 8], things: [stone('stone', [6, 5])] })
      const { game } = run.device(SECOND)
      Object.assign(game.engine.excalibur.screen, { screenToWorldCoordinates: (at: { x: number; y: number }) => at })
      for (const [at, facing] of [
        [[5, 5], 'left'],
        [[6, 4], 'right'],
        [[7, 5], 'down'],
        [[6, 6], 'down'],
      ] as [Tile, Facing][]) {
        await run.stand(SECOND, at, facing, 1000)
        game.engine.mapEvents?.emit(EngineEvent.POINTER_TAP, { screenPos: { x: 6.5 * TILE, y: 5.5 * TILE } })
        await run.pass(1000)
        expect([facing, run.heads()]).toStrictEqual([facing, [[`${SECOND} stone`], [`${SECOND} stone`]]])
        await run.press(SECOND, 'attackHeld')
        expect(run.heads()).toStrictEqual([[], []])
      }
    })

    await it('have no word where there is no room', async () => {
      const walls: Tile[] = [
        [4, 4],
        [5, 4],
        [6, 4],
        [4, 5],
        [6, 5],
        [4, 6],
        [5, 6],
        [6, 6],
      ]
      const run = await carriedOverLine(1, { start: [5, 8], things: [stone('stone', [2, 8])], walls })
      await run.stand(SECOND, [1, 8], 'right')
      await run.press(SECOND)
      await run.stand(SECOND, [5, 5], 'right')
      const mine = thingsOf(run.devices[0].game.scene())
      expect([mine.carried(SECOND), mine.word()]).toStrictEqual(['stone', null])
      await run.press(SECOND)
      expect(mine.carried(SECOND)).toBe('stone')
      await run.stand(SECOND, [1, 8], 'right')
      expect(mine.word()).toBe('Throw')
      // At the edge there is only room beside them.
      await run.stand(SECOND, [1, 8], 'left')
      expect(mine.word()).toBe('Throw')
      await run.stand(SECOND, [0, 8], 'left')
      expect(mine.word()).toBe('Put down')
    })

    await it('fly at every device when somebody throws them, and lie on the same tile', async () => {
      for (const who of [ME, SECOND]) {
        const run = await carriedOverLine(1, { things: [stone('stone', [2, 5])] })
        await run.stand(who, [1, 5], 'right')
        if (who === ME) run.use(ME)
        else await run.press(SECOND)
        await run.pass(600)
        const there = thingsOf(run.devices[0].game.scene())
        let isSeenBetween = false
        let hadShadow = false
        const look = async () => {
          for (let i = 0; i < 40; i++) {
            await run.pass(16)
            const seen = there.thing('stone')?.get(FigureLayersComponent)
            if (seen?.layers.shadow) hadShadow = true
            const away = seen?.move?.x ?? 0
            if (away > -40 && away < -8) isSeenBetween = true
          }
        }
        if (who === ME) run.use(ME)
        else Object.assign(run.devices[0].wish, { actionHeld: true })
        await look()
        Object.assign(run.devices[0].wish, IDLE)
        await run.pass(600)
        expect([who, hadShadow, isSeenBetween]).toStrictEqual([who, true, true])
        expect(there.tileOfThing('stone')).toStrictEqual([4, 5])
        expect(run.differences()).toStrictEqual([])
      }
    })

    await it('go to pieces at every device, and a guest takes what was in it', async () => {
      const run = await carriedOverLine(1, { start: [9, 8], things: [pot('pot', [2, 5])] })
      const heard: string[] = []
      run.devices[0].game.engine.events.on(EngineEvent.THING_BROKE, ({ placementId }) => void heard.push(placementId))
      await run.stand(SECOND, [1, 5], 'right')
      await run.press(SECOND)
      await run.press(SECOND)
      await run.pass(600)
      const there = thingsOf(run.devices[0].game.scene())
      expect([heard, there.thing('pot'), there.tileOfThing('drop:pot')]).toStrictEqual([['pot'], null, [4, 5]])
      expect(run.differences()).toStrictEqual([])
      Object.assign(run.devices[0].wish, { moveX: 1 })
      await run.pass(900)
      Object.assign(run.devices[0].wish, IDLE)
      await run.pass(600)
      const record = SessionState.get(run.leader.scene(), GameSaveStateComponent)
      expect([record?.players[SECOND]?.bag.apple, there.thing('drop:pot')]).toStrictEqual([1, null])
      expect(run.differences()).toStrictEqual([])
    })

    await it('are heard at every device: the lift, the throw and the pieces, each once', async () => {
      const run = await carriedOverLine(2, { start: [9, 8], things: [pot('pot', [2, 5])] })
      const heard = [run.leader.scene(), ...run.devices.map(({ game }) => game.scene())].map((scene) => {
        const played: string[] = []
        const player = { play: ({ id }: SoundEntry) => void played.push(id) }
        const config = { lift: 'chest', throw: 'open', break: 'bump' }
        scene.world.add(new AudioSystem(scene.mapEvents, builtinSoundBank(), player, { config }))
        return played
      })
      await run.stand(SECOND, [1, 5], 'right')
      await run.press(SECOND)
      // The word at the button changes, and with it what each device knows of the hero.
      await run.stand(SECOND, [1, 5], 'left')
      await run.stand(SECOND, [1, 5], 'right')
      await run.press(SECOND)
      await run.pass(600)
      const carried = heard.map((played) => played.filter((id) => id !== 'step'))
      expect(carried).toStrictEqual([0, 1, 2].map(() => ['chest', 'open', 'bump']))
    })

    await it('hit an enemy at every device: the stars, the heart and where the thing falls', async () => {
      const wolf = {
        id: 'wolf',
        at: [5, 5] as Tile,
        components: [
          { type: 'movement', tilesPerSec: 2 },
          { type: 'collision' },
          { type: 'stats', maxHp: 3 },
          { type: 'hurtbox' },
          { type: 'hostile', behaviour: 'stationary', aggroTiles: 3, contactDamage: 0, respawn: false },
        ],
      }
      for (const isPot of [false, true]) {
        const id = isPot ? 'pot' : 'stone'
        const run = await carriedOverLine(1, { start: [9, 8], things: [(isPot ? pot : stone)(id, [2, 5]), wolf] })
        const there = thingsOf(run.devices[0].game.scene())
        const seen = () => there.thing('wolf')
        await run.stand(SECOND, [1, 5], 'right')
        await run.press(SECOND)
        await run.stand(SECOND, [2, 5], 'right')
        await run.press(SECOND)
        await run.pass(600)
        expect(seen()?.get(FigureLayersComponent)?.layers.stars !== undefined).toBe(true)
        expect(seen()?.get(StatsRuntimeComponent)?.hp).toBe(2)
        expect(there.tileOfThing(isPot ? 'drop:pot' : 'stone')).toStrictEqual([4, 5])
        expect(run.differences()).toStrictEqual([])
        await run.pass(2000)
        expect(seen()?.get(FigureLayersComponent)).toBeUndefined()
        expect(run.differences()).toStrictEqual([])
      }
    })

    await it('are for one of two who grab at once, and everybody sees which', async () => {
      const run = await carriedOverLine(2, { things: [stone('stone', [6, 5])] })
      await run.stand(SECOND, [5, 5], 'right')
      await run.stand(THIRD, [7, 5], 'left')
      for (const { wish } of run.devices) Object.assign(wish, { actionHeld: true })
      await run.pass(64)
      for (const { wish } of run.devices) Object.assign(wish, IDLE)
      await run.pass()
      const [first, ...others] = run.heads()
      expect(first).toHaveLength(1)
      for (const other of others) expect(other).toStrictEqual(first)
    })

    await it('are where they are for somebody who comes later', async () => {
      const run = await carriedOverLine(1, { things: [stone('one', [6, 5]), stone('two', [3, 3])] })
      await run.stand(SECOND, [5, 5], 'right')
      await run.press(SECOND)
      await run.stand(ME, [2, 3], 'right')
      run.use(ME)
      await run.stand(ME, [2, 7], 'right')
      await run.putDown()
      await run.comes({ place: 2 })
      expect(run.heads()[2]).toStrictEqual([`${SECOND} one`])
      expect(thingsOf(run.devices[1].game.scene()).tileOfThing('two')).toStrictEqual([3, 7])
      expect(run.differences()).toStrictEqual([])
    })

    await it('are seen by whoever only looks on', async () => {
      const run = await carriedOverLine(0, { things: [stone('stone', [6, 5])] })
      await run.comes({}, false)
      await run.stand(ME, [5, 5], 'right')
      run.use(ME)
      await run.pass()
      expect(run.heads()).toStrictEqual([[`${ME} stone`], [`${ME} stone`]])
      expect(run.differences()).toStrictEqual([])
    })

    await it('may walk about by themselves when nobody has them', async () => {
      const hen = stone('hen', [6, 5], { type: 'movement', tilesPerSec: 4 }, { type: 'npc-route', behavior: 'wander' })
      const run = await carriedOverLine(1, { things: [hen] })
      const [here, there] = [run.leader.scene(), run.devices[0].game.scene()].map(thingsOf)
      const tiles = new Set<string>()
      let isSeenWalking = false
      const walk = async () => {
        tiles.clear()
        for (let i = 0; i < 20; i++) {
          await run.pass(400)
          tiles.add(String(there.tileOfThing('hen')))
          isSeenWalking ||= there.thing('hen')?.get(LedBodyComponent)?.walks === true
          // The picture is late, by a step at most.
          const [led, shown] = [here, there].map(({ thing }) => thing('hen')?.pos)
          expect(Math.hypot((led?.x ?? 0) - (shown?.x ?? 99), (led?.y ?? 0) - (shown?.y ?? 99)) <= 20).toBe(true)
        }
      }
      await walk()
      expect([tiles.size > 1, isSeenWalking]).toStrictEqual([true, true])
      for (let tries = 0; tries < 20 && !here.carried(ME); tries++) {
        const [x, y] = here.tileOfThing('hen') ?? [1, 1]
        const [side, facing] = x > 1 ? ([x - 1, 'right'] as const) : ([x + 1, 'left'] as const)
        await run.stand(ME, [side, y], facing, 16)
        run.use(ME)
      }
      await run.pass()
      expect(run.heads()).toStrictEqual([[`${ME} hen`], [`${ME} hen`]])
      expect(there.tileOfThing('hen')).toBe(null)
      run.use(ME)
      await walk()
      expect([run.heads(), tiles.size > 1]).toStrictEqual([[[], []], true])
    })

    await it('stay when their hero leaves the game or the map', async () => {
      for (const way of ['game', 'map']) {
        const run = await carriedOverLine(2, { things: [stone('stone', [6, 5])] })
        await run.stand(SECOND, [5, 5], 'right')
        await run.press(SECOND)
        expect(run.heads()[2]).toStrictEqual([`${SECOND} stone`])
        if (way === 'game') run.devices[0].leave()
        else await run.go(SECOND)
        await run.pass(1500)
        const other = thingsOf(run.devices[1].game.scene())
        expect([way, other.tileOfThing('stone'), other.isSolid([6, 5])]).toStrictEqual([way, [6, 5], true])
      }
    })

    await it('give way at every device', async () => {
      const run = await carriedOverLine(1, { things: [stone('stone', [6, 5])], areSorted: true })
      const behind = thingsOf(run.devices[0].game.scene()).thing('stone')?.z ?? 0
      moveAside(run.leader.scene(), run.leader.scene().mapResource, { tileX: 6, tileY: 5 }, [
        { tileX: 7, tileY: 5 },
        { tileX: 5, tileY: 5 },
      ])
      await run.pass()
      const [here, there] = [thingsOf(run.leader.scene()), thingsOf(run.devices[0].game.scene())]
      expect(there.tileOfThing('stone')).not.toStrictEqual([6, 5])
      expect(there.tileOfThing('stone')).toStrictEqual(here.tileOfThing('stone'))
      // Before or behind whoever stands there.
      expect(there.thing('stone')?.z).toBe(here.thing('stone')?.z)
      expect(there.thing('stone')?.z).not.toBe(behind)
      expect(run.differences()).toStrictEqual([])
    })
  })

  await describe('things that are carried over a bad line by people who do whatever comes to their mind', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine', async () => {})
      return
    }
    for (const name of asked === '' ? (Object.keys(CASES) as Case[]) : isCase(asked) ? [asked] : [])
      for (let seed = FROM; seed <= (TO ?? FROM); seed++) {
        await it(
          `${name} (seed ${seed})`,
          async () => {
            const { faults, log, carried } = await playAtRandom(seed, CASES[name])
            if (faults.length > 0 || process.env.TELL) console.log(`${name} ${seed}:\n${log.join('\n')}`)
            expect(faults).toStrictEqual([])
            // Or it proves nothing.
            expect(carried > 0).toBe(true)
          },
          { timeout: 120_000 },
        )
      }
  })
}
