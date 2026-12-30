/**
 * The glasshouse of "Runaway Harvest" on its real files: the key, the guards,
 * the switches and gates in every order, and the end of the glittering water.
 * What holds for every map of the game is in `harvest.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'

import {
  crossTheForest,
  GAME,
  type Game,
  lightTheLamp,
  openTheGlasshouse,
  ROOMS,
  type Room,
  wakeEverybody,
  waterTo,
} from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, open, playthrough } from '../utils/shipped-game.fixture.ts'

const GUARDS = ['guard-chilli', 'guard-onion', 'guard-chilli-2', 'guard-cabbage'] as const
type Guard = (typeof GUARDS)[number]
const TASKS = ['glass-key', 'glitter-water', 'lamp-west', 'lamp-east'] as const

const glassTasks = (game: Game) => {
  const all = game.here.tasks()
  return TASKS.map((id) => all[id])
}

async function saveOf(prepare: (game: Game) => Promise<void>) {
  const game = await playthrough(GAME)
  await prepare(game)
  const { tileX: x, tileY: y } = game.here.tileOf()
  const save = { mapId: game.mapId, record: game.here.saveFile(), at: { x, y } }
  game.here.dispose()
  return save
}

export default async () => {
  if (!DOM_AVAILABLE) return
  const atOwl = await saveOf(crossTheForest)
  const atDoor = await saveOf(async (game) => {
    await crossTheForest(game)
    await openTheGlasshouse(game)
  })
  const enter = (locale = 'en') => playthrough(GAME, { ...structuredClone(atDoor), locale })

  await describe('Runaway Harvest: the key to the glasshouse', async () => {
    await it('is swapped for the nail of the beetle, whoever is asked first, also over a save', async () => {
      for (const isNailFirst of [true, false]) {
        const game = await playthrough(GAME, structuredClone(atOwl))
        expect(game.talk('p-glass-gate-1').length).toBe(2)
        if (isNailFirst) game.take('p-nail')
        game.talk('owl')
        expect(glassTasks(game)[0]).toBe('open')
        if (!isNailFirst) {
          // Nobody comes by it on the way: she says where it lies.
          expect(game.talk('owl').at(-1)).toContain('by the stone at the stream')
          await game.saveAndLoad()
          game.take('p-nail')
        }
        expect(game.here.bag()?.['shiny-nail']).toBe(1)
        expect(game.talk('owl', 'not-yet').at(-1)).toBe('I can wait. I am awake all night.')
        await game.saveAndLoad()
        expect(game.talk('owl', 'yes').at(-1)).toContain('It is the key to the glasshouse.')
        expect([game.here.bag()?.['crown-key'], game.here.bag()?.['shiny-nail'] ?? 0]).toStrictEqual([1, 0])
        await game.saveAndLoad()
        expect([game.here.isThere('p-nail'), game.talk('owl').length]).toStrictEqual([false, 1])
        const shut = await game.go('glasshouse').then(
          () => 'open',
          () => 'shut',
        )
        expect(shut).toBe('shut')
        const isOpen = () => [game.here.isOpen(33, 9), game.here.isOpen(34, 9)]
        expect(isOpen()).toStrictEqual([false, false])
        expect(game.talk('p-glass-gate-2')).toStrictEqual([
          'The key with the crown fits! Somewhere inside, somebody stops humming.',
        ])
        expect([game.here.isThere('p-glass-gate-1'), game.here.isThere('p-glass-gate-open-1-2')]).toStrictEqual([
          false,
          true,
        ])
        expect(isOpen()).toStrictEqual([true, true])
        await game.go('glasshouse')
        expect(glassTasks(game)[0]).toBe('done')
        await game.go('forest')
        expect(game.here.tileOf().tileY).toBe(10)
        await game.go('glasshouse')
        game.here.dispose()
      }
    })
  })

  await describe('Runaway Harvest: the glasshouse', async () => {
    await it('is won in the order it is told, and everybody is happy afterwards', async () => {
      const game = await enter()
      // Nothing is dangerous before there is something to splash with.
      expect(game.here.isThere('guard-chilli')).toBe(false)
      game.here.use('p-wheel')
      game.here.settle()
      expect(game.here.said.at(-1)).toContain('Somebody red in the bed holds it')
      game.take('p-watering-can')
      expect(game.here.said.at(-1)).toBe('Who is splashing in my house? Guards! Guaaards!')
      expect(glassTasks(game)).toStrictEqual(['done', 'open', 'open', 'open'])
      game.here.beat('guard-chilli')
      expect(game.here.said).toContain('Splash! You are tickled awake, dear chilli!')
      expect([game.here.isThere('guard-chilli'), game.here.isThere('chilli-home')]).toStrictEqual([false, true])
      expect(game.talk('p-iron-gate-1').at(-1)).toContain('both are dark')
      await lightTheLamp(game, 'west')
      expect(game.talk('p-iron-gate-1').at(-1)).toContain('One of the two')
      expect(glassTasks(game)).toStrictEqual(['done', 'open', 'done', 'open'])
      await lightTheLamp(game, 'east')
      expect(game.here.isThere('p-iron-gate-1')).toBe(false)
      expect(game.talk('p-valve').at(-1)).toContain('I lean on this valve.')
      expect(game.talk('p-king-door-1').at(-1)).toContain('The biggest king of all!')
      game.here.beat('guard-cabbage')
      expect(game.here.isThere('p-glitter-1')).toBe(true)
      expect(game.talk('p-valve').at(-1)).toBe('For such a big king, that is a rather small voice.')
      expect(['p-glitter-1', 'p-puddle-1', 'p-king-shadow-1-1'].filter(game.here.isThere)).toStrictEqual([])
      expect(glassTasks(game)).toStrictEqual(['done', 'done', 'done', 'done'])
      expect(game.talk('p-king-door-2', 'later').at(-1)).toContain('I live here.')
      await game.saveAndLoad()
      for (const guard of GUARDS) {
        expect(`${guard} ${game.here.isThere(guard)} ${game.here.isThere(`${guard.slice(6)}-home`)}`).toBe(
          `${guard} false true`,
        )
      }
      // They speak to whoever comes by, in their beds.
      expect(game.talk('cabbage-home').length).toBe(1)
      game.here.dispose()
    })

    await it('is won in the other order too, with a save after every step', async () => {
      const game = await enter()
      const steps: (() => unknown)[] = [
        () => game.take('p-watering-can'),
        () => void game.here.beat('guard-chilli'),
        () => waterTo(game, 'east'),
        () => void game.here.beat('guard-chilli-2'),
        () => game.here.walkTo((x, y) => x === ROOMS.east[0] && y === ROOMS.east[1]),
        () => void game.talk('p-lamp-east-off'),
        () => waterTo(game, 'west'),
        () => void game.here.beat('guard-onion'),
        () => void game.talk('p-lamp-west-off'),
        () => void game.here.beat('guard-cabbage'),
        () => void game.talk('p-valve'),
      ]
      for (const step of steps) {
        await step()
        await game.saveAndLoad()
      }
      expect(glassTasks(game)).toStrictEqual(['done', 'done', 'done', 'done'])
      await game.go('forest')
      game.here.dispose()
    })

    await it('shuts nobody in: from every state the switches can be in there is a way out and a way to win', async () => {
      const visit = await open(GAME, structuredClone(atDoor))
      visit.settle()
      type State = { room: Room; water: number; done: readonly string[] }
      const FLAGS = ['can-found', 'chilli-awake', 'onion-awake', 'chilli-2-awake', 'lamp-west', 'lamp-east']
      const LAST = ['cabbage-awake', 'water-stopped']
      const keyOf = ({ room, water, done }: State) => `${room} ${water} ${[...done].sort().join()}`
      const show = ({ water, done }: State) => {
        const flags = Object.fromEntries([...FLAGS, ...LAST].map((flag) => [flag, done.includes(flag)]))
        visit.remember({ ...flags, 'water-way': water })
      }
      /** The rooms somebody can walk to from `room`, by the floor of the real map. */
      const reached = (room: Room): Set<Room> => {
        const seen = new Set([ROOMS[room].join()])
        const todo: (readonly [number, number])[] = [ROOMS[room]]
        for (const [x, y] of todo) {
          for (const [nx, ny] of [
            [x + 1, y],
            [x - 1, y],
            [x, y + 1],
            [x, y - 1],
          ] as const) {
            if (nx < 0 || ny < 0 || nx >= visit.map.columns || ny >= visit.map.rows) continue
            if (seen.has(`${nx},${ny}`) || !visit.isOpen(nx, ny)) continue
            seen.add(`${nx},${ny}`)
            todo.push([nx, ny])
          }
        }
        return new Set((Object.keys(ROOMS) as Room[]).filter((other) => seen.has(ROOMS[other].join())))
      }
      /** What can be done in a room: what it needs, and what it sets. */
      const DEEDS: Record<Room, readonly (readonly [needs: string | null, sets: string])[]> = {
        hall: [
          [null, 'can-found'],
          ['can-found', 'chilli-awake'],
        ],
        west: [
          ['can-found', 'onion-awake'],
          ['onion-awake', 'lamp-west'],
        ],
        east: [
          ['can-found', 'chilli-2-awake'],
          ['chilli-2-awake', 'lamp-east'],
        ],
        pump: [
          ['can-found', 'cabbage-awake'],
          ['cabbage-awake', 'water-stopped'],
        ],
      }
      const next = new Map<string, string[]>()
      const won = new Set<string>()
      const first: State = { room: 'hall', water: 0, done: [] }
      const todo = [first]
      const known = new Set([keyOf(first)])
      const shutIn: string[] = []
      const wrongGate: string[] = []
      for (const state of todo) {
        const { room, water, done } = state
        show(state)
        const rooms = reached(room)
        if (!rooms.has('hall')) shutIn.push(keyOf(state))
        const isLit = done.includes('lamp-west') && done.includes('lamp-east')
        const expected = ['hall', ...(water === 1 ? ['west'] : []), ...(water === 2 ? ['east'] : [])]
        if (isLit) expected.push('pump')
        if ([...rooms].sort().join() !== expected.sort().join()) wrongGate.push(`${keyOf(state)}: ${[...rooms].join()}`)
        const after: State[] = [...rooms].map((other) => ({ room: other, water, done }))
        for (const [needs, sets] of DEEDS[room]) {
          if (!done.includes(sets) && (needs === null || done.includes(needs))) {
            after.push({ room, water, done: [...done, sets] })
          }
        }
        if (room === 'hall' && done.includes('chilli-awake')) after.push({ room, water: water === 1 ? 2 : 1, done })
        if (done.includes('water-stopped')) won.add(keyOf(state))
        next.set(keyOf(state), after.map(keyOf))
        for (const one of after) {
          if (known.has(keyOf(one))) continue
          known.add(keyOf(one))
          todo.push(one)
        }
      }
      visit.dispose()
      for (let grows = true; grows; ) {
        grows = false
        for (const [key, after] of next) {
          if (won.has(key) || !after.some((one) => won.has(one))) continue
          won.add(key)
          grows = true
        }
      }
      expect(known.size).toBeGreaterThan(50)
      expect([shutIn, wrongGate, [...known].filter((key) => !won.has(key))]).toStrictEqual([[], [], []])
    })

    await it('keeps the switches from whoever has not cheered up their guard', async () => {
      const game = await enter()
      game.take('p-watering-can')
      expect(game.talk('p-wheel')).toStrictEqual(['Hands off my wheel! Or I make you sneeze!'])
      game.here.beat('guard-chilli')
      const flags = () => game.here.save()?.world.flags ?? {}
      expect(flags()['water-way'] ?? 0).toBe(0)
      const seen: unknown[] = []
      for (const side of ['west', 'east', 'west'] as const) {
        game.talk('p-wheel')
        seen.push([side, flags()['water-way'], game.here.isOpen(9, 15), game.here.isOpen(20, 16)])
      }
      expect(seen).toStrictEqual([
        ['west', 1, true, false],
        ['east', 2, false, true],
        ['west', 1, true, false],
      ])
      expect(game.talk('p-lamp-west-off').at(-1)).toContain('First cheer up the onion')
      expect(flags()['lamp-west'] ?? false).toBe(false)
      await waterTo(game, 'east')
      expect(game.talk('p-lamp-east-off').at(-1)).toContain('That is the lamp of the King!')
      expect(flags()['lamp-east'] ?? false).toBe(false)
      game.here.dispose()
    })

    await it('has the bed beside the wheel sprout with the water and bloom with the light, for good', async () => {
      const game = await enter()
      // Where the chilli has its place, nothing grows over its head.
      const bed = ['16-10', '17-10', '18-10', '16-11', '18-11'].map((at) => `p-bed-${at}`)
      const shown = () => new Set(bed.map(game.here.pictureOf))
      const SPROUT = new Set([213])
      expect(bed.some(game.here.isThere)).toBe(false)
      game.take('p-watering-can')
      game.here.beat('guard-chilli')
      game.talk('p-wheel')
      game.talk('p-wheel')
      expect([bed.every(game.here.isThere), shown()]).toStrictEqual([true, SPROUT])
      game.here.remember({ 'lamp-west': true })
      game.here.frame(3)
      expect(shown()).toStrictEqual(SPROUT)
      game.here.remember({ 'lamp-east': true })
      game.here.frame(3)
      const blooms = shown()
      expect([blooms.size, blooms.has(213)]).toStrictEqual([3, false])
      await game.saveAndLoad()
      expect(shown()).toStrictEqual(blooms)
      game.here.dispose()
    })

    await it('has the onion blur everything, until one is out of its room or it is awake', async () => {
      const game = await enter()
      game.take('p-watering-can')
      game.here.beat('guard-chilli')
      await waterTo(game, 'west')
      const mood = () => game.here.save()?.world.mapMood?.glasshouse
      const into = (x: number, y: number) => {
        game.here.walkTo((tx, ty) => tx === x && ty === y)
        game.here.settle()
      }
      into(8, 15)
      expect([mood(), game.here.said.at(-1)?.startsWith('Sniff!')]).toStrictEqual(['fog', true])
      into(10, 15)
      expect(mood()).toBe(undefined)
      const said = game.here.said.length
      into(8, 16)
      expect([mood(), game.here.said.length]).toStrictEqual(['fog', said])
      await game.saveAndLoad()
      expect(mood()).toBe('fog')
      game.here.beat('guard-onion')
      expect(mood()).toBe(undefined)
      into(8, 15)
      expect(mood()).toBe(undefined)
      game.here.dispose()
    })

    await it('costs nothing when all hearts are gone, in the farthest corner', async () => {
      const game = await enter()
      game.take('p-watering-can')
      game.here.beat('guard-chilli')
      await lightTheLamp(game, 'west')
      await lightTheLamp(game, 'east')
      game.here.goTo('guard-cabbage')
      const before = game.here.saveFile()
      const at = game.here.tileOf()
      let fewest = game.here.hearts()
      let isUpAgain = false
      // Whoever stands there and does nothing: at most a minute.
      for (let i = 0; i < 3600 && !isUpAgain; i++) {
        const last = game.here.hearts()
        game.here.frame()
        const now = game.here.hearts()
        if (now > last) isUpAgain = true
        else fewest = Math.min(fewest, now)
      }
      expect([isUpAgain, fewest, game.here.hearts()]).toStrictEqual([true, 1, 3])
      const after = game.here.saveFile()
      expect(after.world).toStrictEqual(before.world)
      expect(after.players.me?.bag).toStrictEqual(before.players.me?.bag)
      expect(game.here.tileOf()).toStrictEqual(at)
      game.here.beat('guard-cabbage')
      game.talk('p-valve')
      expect(glassTasks(game)).toStrictEqual(['done', 'done', 'done', 'done'])
      game.here.dispose()
    })

    await it('is won by somebody who dawdles after every blow, and walks into every guard', async () => {
      // Up to three seconds between two blows: that is slow, also for the first time.
      for (const pauseMs of [1000, 2000, 3000]) {
        const game = await enter()
        const radishes = () => {
          for (let i = 1; i <= 9; i++) {
            if (game.here.hearts() === 3) return
            const id = `p-radish-${i}`
            if (!game.here.isThere(id)) continue
            const [x, y] = game.here.tileOfThing(id)
            try {
              game.here.way((tx, ty) => tx === x && ty === y)
            } catch {
              continue
            }
            game.take(id)
          }
        }
        let hurt = 0
        let fell = 0
        const fight = (guard: Guard) => {
          game.here.goTo(guard)
          game.here.frame(60)
          const seen = game.here.beat(guard, pauseMs)
          hurt += seen.hurt
          fell += seen.fell
          radishes()
        }
        game.take('p-watering-can')
        fight('guard-chilli')
        await waterTo(game, 'west')
        fight('guard-onion')
        game.talk('p-lamp-west-off')
        await waterTo(game, 'east')
        fight('guard-chilli-2')
        game.talk('p-lamp-east-off')
        fight('guard-cabbage')
        game.talk('p-valve')
        expect(glassTasks(game)).toStrictEqual(['done', 'done', 'done', 'done'])
        // They were hit, and yet never fell.
        expect([hurt > 0, fell]).toStrictEqual([true, 0])
        game.here.dispose()
      }
    })

    await it('gives a heart for a radish, once', async () => {
      const game = await enter()
      game.take('p-watering-can')
      game.here.goTo('guard-chilli')
      for (let i = 0; i < 1200 && game.here.hearts() === 3; i++) game.here.frame()
      expect(game.here.hearts()).toBe(2)
      game.here.beat('guard-chilli')
      const hearts = game.here.hearts()
      expect(hearts < 3).toBe(true)
      game.take('p-radish-1')
      expect([game.here.hearts(), game.here.isThere('p-radish-1')]).toStrictEqual([hearts + 1, false])
      await game.saveAndLoad()
      expect(game.here.isThere('p-radish-1')).toBe(false)
      game.here.dispose()
    })

    await it('hides the pot of the smallest one under the leaves, and gives its crown once', async () => {
      const game = await enter()
      game.take('p-watering-can')
      game.here.beat('guard-chilli')
      await lightTheLamp(game, 'west')
      const [x, y] = game.here.tileOfThing('p-tiny-pot')
      const over = game.here.map.layers
        .filter(({ plane }) => plane === 'overlay')
        .flatMap(({ sprites = [] }) => sprites)
      expect(over.some((tile) => tile.x === x && tile.y === y)).toBe(true)
      expect(game.talk('p-tiny-pot').length).toBe(2)
      await game.saveAndLoad()
      expect(game.talk('p-tiny-pot').length).toBe(1)
      expect(game.here.bag()?.['tiny-crown']).toBe(1)
      game.here.dispose()
    })

    await it('ends the same when the scene of the valve is skipped anywhere', async () => {
      const game = await enter()
      await wakeEverybody(game)
      const { tileX: x, tileY: y } = game.here.tileOf()
      const record = game.here.saveFile()
      game.here.dispose()
      const turn = async (skipAt?: number) => {
        const visit = await open(GAME, { mapId: 'glasshouse', record: structuredClone(record), at: { x, y } })
        visit.settle()
        visit.goTo('p-valve')
        visit.use('p-valve')
        const frames = visit.settle((frame) => {
          if (frame === skipAt) visit.skip()
        })
        visit.frame(3)
        const end = { looksAt: visit.looksAt(), world: visit.save()?.world, glitter: visit.isThere('p-glitter-1') }
        visit.dispose()
        return { frames, end }
      }
      const whole = await turn()
      expect([whole.end.looksAt, whole.end.glitter, whole.end.world?.flags['water-stopped']]).toStrictEqual([
        null,
        false,
        true,
      ])
      for (let part = 0; part < 5; part++) {
        expect((await turn(Math.floor((whole.frames * part) / 5))).end).toStrictEqual(whole.end)
      }
    })
  })

  await describe('Runaway Harvest: once the water has stopped', async () => {
    await it('makes the garden sleepy, and everybody says something about it, in both languages', async () => {
      const ASLEEP = ['plum', 'corn', 'pumpkin']
      const WHO: Record<string, string[]> = {
        forest: ['owl'],
        village: ['mayor', 'flute-boy'],
        garden: ['p-beetle', 'p-carrot-tree', 'p-carrot-tub'],
        kitchen: ['granny'],
      }
      for (const locale of ['en', 'de']) {
        const game = await enter(locale)
        const round = async () => {
          const heard: Record<string, string> = {}
          for (const map of Object.keys(WHO)) {
            await game.go(map)
            for (const who of WHO[map]) heard[who] = game.talk(who).join(' ')
            if (map !== 'garden') continue
            for (const who of ASLEEP) {
              const isAsleep = !game.here.isThere(who)
              expect(game.here.isThere(`sleepy-${who}`)).toBe(isAsleep)
              expect(game.here.isThere(`p-snoring-${who}`)).toBe(isAsleep)
              heard[who] = game.talk(isAsleep ? `sleepy-${who}` : who).join(' ')
            }
          }
          for (const map of ['garden', 'village', 'forest', 'glasshouse']) await game.go(map)
          return heard
        }
        const before = await round()
        await wakeEverybody(game)
        game.talk('p-valve')
        const after = await round()
        expect(Object.keys(after).filter((who) => after[who] === before[who])).toStrictEqual([])
        expect(Object.values(after).filter((words) => words.length < 10)).toStrictEqual([])
        game.here.dispose()
      }
    })
  })
}
