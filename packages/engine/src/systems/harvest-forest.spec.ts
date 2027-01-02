/**
 * The forest of "Runaway Harvest" on its real files: the gate, the way through
 * with the beetle, and the secrets. What holds for every map of the game is in
 * `harvest.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Scene } from 'excalibur'

import { EntityStatesComponent, type GameSaveRecord, PlacementIdComponent } from '../components/index.ts'
import { twoDevices } from '../play-line/two-devices.fixture.ts'
import { bakeTheCake, GAME, type Game, mendTheBridge, PLANKS, seekAndFind } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, open, playthrough, read } from '../utils/shipped-game.fixture.ts'

const PLANK_TASKS = { 'plank-log': 'open', 'plank-hollow': 'open', 'plank-islet': 'open' }
const FOREST_OPEN = { 'forest-way': 'open', ...PLANK_TASKS, 'mend-bridge': 'open' }
const FOREST_DONE = Object.fromEntries(Object.keys(FOREST_OPEN).map((id) => [id, 'done']))
const GAPS = [
  [20, 14],
  [21, 14],
  [20, 15],
  [21, 15],
] as const
const TOO_HEAVY = 'A long plank. Phew, much too heavy! Who here is really strong?'

/** The tasks of the forest alone, whatever else is done. */
const forestTasks = (game: Game) =>
  Object.fromEntries(Object.entries(game.here.tasks()).filter(([id]) => id in FOREST_OPEN))

/** How many planks the beetle has on his back in the picture he wears; `null` where he is not. */
function planksSeen(scene: Scene): number | null {
  const beetle = scene.world.entities.find((one) => one.get(PlacementIdComponent)?.id === 'p-forest-beetle')
  const wears = beetle?.get(EntityStatesComponent)
  if (!wears) return null
  const { components } = wears.states.find(({ id }) => id === wears.activeStateId) ?? {
    components: wears.baseComponents,
  }
  const sheet = components.find(({ type }) => type === 'visual')?.spriteSetId
  return ['beetle', 'beetle-one-plank', 'beetle-two-planks', 'beetle-three-planks'].indexOf(String(sheet))
}

/** The numbers of the lamps on the way that burn in the picture. */
const burning = (scene?: Scene) =>
  (scene?.world.entities ?? [])
    .flatMap((one) => {
      const number = /^p-lamp-(\d)$/.exec(one.get(PlacementIdComponent)?.id ?? '')?.[1]
      return number && one.get(EntityStatesComponent)?.activeStateId === 'burns' ? [number] : []
    })
    .sort()
    .join('')

/** Everything the gate asks for, and through it: a save to begin a test of the forest with. */
async function wayIn() {
  const game = await playthrough(GAME)
  await bakeTheCake(game)
  await seekAndFind(game)
  game.talk('stall-merchant', 'shop-buy-candle')
  game.talk('p-gate')
  await game.go('forest')
  const { tileX: x, tileY: y } = game.here.tileOf()
  const save = { mapId: 'forest', record: game.here.saveFile(), at: { x, y } }
  game.here.dispose()
  return save
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('Runaway Harvest: the gate to the forest', async () => {
    await it('says what is missing: both, the candle, or the lantern; and opens with both, for good', async () => {
      const missing = async (prepare: (game: Game) => Promise<void> | void) => {
        const game = await playthrough(GAME)
        await prepare(game)
        if (game.mapId !== 'village') await game.go('village')
        const said = game.talk('p-gate')
        expect(said.length).toBe(2)
        expect([game.here.isThere('p-gate'), game.here.isThere('p-open-gate-1-2')]).toStrictEqual([true, false])
        expect(
          await game.go('forest').then(
            () => 'open',
            () => 'shut',
          ),
        ).toBe('shut')
        game.here.dispose()
        return said[1]
      }
      const none = await missing(() => {})
      const noCandle = await missing(bakeTheCake)
      const noLantern = await missing(async (game) => {
        await game.saveAndLoad((record) => {
          record.players.me.bag = { candle: 1 }
        })
      })
      expect(none).toBe('It is dark in there. You need a lantern, and a candle for it. Granny has an old lantern.')
      expect(noCandle).toBe(
        'It is dark in there. Your lantern still needs a candle. The merchant at the stall has some.',
      )
      expect(noLantern).toBe('It is dark in there. You have a candle, but no lantern for it. Ask Granny!')

      const game = await playthrough(GAME)
      await bakeTheCake(game)
      await seekAndFind(game)
      game.talk('stall-merchant', 'shop-buy-candle')
      expect(game.talk('p-gate').at(-1)).toBe('The gate swings open. It is dark behind it, but not for you.')
      expect([game.here.isThere('p-gate'), game.here.isThere('p-open-gate-1-2')]).toStrictEqual([false, true])
      expect(game.here.bag()).toStrictEqual({ lantern: 1, candle: 1 })
      await game.saveAndLoad()
      expect(game.here.isThere('p-gate')).toBe(false)
      await game.go('forest')
      expect(game.here.tileOf()).toStrictEqual({ tileX: 5, tileY: 26 })
      await game.go('village')
      expect(game.here.tileOf()).toStrictEqual({ tileX: 29, tileY: 14 })
      game.here.dispose()
    })
  })

  await describe('Runaway Harvest: the way through the forest', async () => {
    const start = await wayIn()
    const enter = (locale = 'en') => playthrough(GAME, { ...structuredClone(start), locale })

    await it('can be done as the beetle asks: he carries the planks, mends the bridge and goes home', async () => {
      const game = await enter()
      // Nobody else can lift them.
      expect(game.talk('p-plank-log')).toStrictEqual([TOO_HEAVY])
      expect(game.talk('p-mend-1')).toStrictEqual(['Here the planks are missing. The water is too fast to swim.'])
      expect(game.talk('forest-beetle', 'not-yet').at(-1)).toBe('I will wait here. I am not afraid. Only a little.')
      expect([game.here.friends(), forestTasks(game)]).toStrictEqual([[], {}])
      expect(game.talk('forest-beetle', 'yes').length).toBe(5)
      expect([game.here.friends(), forestTasks(game)]).toStrictEqual([['forest-beetle'], FOREST_OPEN])

      expect(game.talk('p-plank-log').at(-1)).toBe('The beetle carries one plank. Two are still missing.')
      expect(game.here.isThere('p-plank-log')).toBe(false)
      // He tells where the others are, and the bridge waits for all three.
      expect(game.talk('forest-beetle').length).toBe(2)
      expect(game.talk('p-mend-1').length).toBe(3)
      expect(game.here.isThere('p-gap-1')).toBe(true)
      expect(game.talk('p-plank-hollow').at(-1)).toBe('The beetle carries two planks. Only one is still missing.')
      expect(game.talk('p-plank-islet').at(-1)).toBe('The beetle carries all three planks. Now to the bridge!')
      expect(forestTasks(game)).toStrictEqual({ ...FOREST_DONE, 'forest-way': 'open', 'mend-bridge': 'open' })
      game.talk('p-mend-1')
      expect(forestTasks(game)).toStrictEqual({ ...FOREST_DONE, 'forest-way': 'open' })

      expect(game.talk('owl').length).toBe(5)
      expect([game.here.friends(), forestTasks(game)]).toStrictEqual([[], FOREST_DONE])
      expect(game.talk('owl').length).toBe(2)
      await game.go('village')
      expect(game.here.friends()).toStrictEqual([])
      await game.go('garden')
      expect(game.here.isThere('beetle')).toBe(true)
      await game.go('village')
      await game.go('forest')
      expect(game.here.isThere('forest-beetle')).toBe(false)
      game.here.dispose()
    })

    await it('can be done in the other order, with a save between two planks and one on the bridge', async () => {
      const game = await enter()
      game.talk('forest-beetle', 'yes')
      game.talk('p-plank-islet')
      game.talk('p-plank-hollow')
      await game.saveAndLoad()
      expect(game.here.friends()).toStrictEqual(['forest-beetle'])
      expect(PLANKS.filter((plank) => game.here.isThere(`p-plank-${plank}`))).toStrictEqual(['log'])
      expect(forestTasks(game)).toStrictEqual({
        ...FOREST_DONE,
        ...{ 'forest-way': 'open', 'plank-log': 'open', 'mend-bridge': 'open' },
      })
      game.talk('p-plank-log')
      game.talk('p-mend-2')
      game.here.walkTo((x, y) => x === 20 && y === 15)
      await game.saveAndLoad()
      expect(['p-gap-1', 'p-gap-2', 'p-gap-3', 'p-gap-4'].filter(game.here.isThere)).toStrictEqual([])
      expect([game.here.tileOf(), game.here.swims()]).toStrictEqual([{ tileX: 20, tileY: 15 }, false])
      game.talk('owl')
      expect(forestTasks(game)).toStrictEqual(FOREST_DONE)
      game.here.dispose()
    })

    await it('shows the planks on the back of the beetle: one more each time, on every map, after a load and a skip', async () => {
      const game = await enter()
      const seen = () => planksSeen(game.here.scene)
      expect(seen()).toBe(0)
      game.talk('forest-beetle', 'yes')
      expect(seen()).toBe(0)
      game.talk('p-plank-islet')
      expect(seen()).toBe(1)
      await game.saveAndLoad()
      expect(seen()).toBe(1)
      await game.go('village')
      expect(seen()).toBe(1)
      await game.go('forest')
      // The words about it are put away at once.
      game.here.goTo('p-plank-log')
      game.here.use('p-plank-log')
      game.here.settle(() => game.here.skip())
      game.here.frame(3)
      expect(seen()).toBe(2)
      // He has it before anybody says so.
      const whileSaid = new Set<number | null>()
      game.here.goTo('p-plank-hollow')
      game.here.use('p-plank-hollow')
      game.here.settle(() => {
        if (game.here.said.at(-1)?.startsWith('The beetle carries all three')) whileSaid.add(seen())
      })
      expect([...whileSaid].at(-1)).toBe(3)
      await game.saveAndLoad()
      expect(seen()).toBe(3)
      game.talk('p-mend-1')
      expect(seen()).toBe(0)
      await game.saveAndLoad()
      expect(seen()).toBe(0)
      game.here.dispose()
    })

    await it('has the bridge grow and the load shrink by one plank with each knock', async () => {
      const game = await enter()
      game.talk('forest-beetle', 'yes')
      for (const plank of PLANKS) game.talk(`p-plank-${plank}`)
      const laid = () =>
        [1, 2].filter((n) => game.here.isThere(`p-new-plank-${n}-1-1`)).length + (game.here.isThere('p-gap-1') ? 0 : 3)
      const mended: string[] = []
      const look = () => {
        const now = `${planksSeen(game.here.scene)} on his back, ${laid()} in the bridge`
        if (mended.at(-1) !== now) mended.push(now)
      }
      game.here.goTo('p-mend-1')
      game.here.use('p-mend-1')
      let halfway: ReturnType<typeof game.here.saveFile> | null = null
      game.here.settle(() => {
        look()
        if (game.flag('bridge-planks') === 2) halfway ??= game.here.saveFile()
      })
      expect([mended[0], mended.at(-1)]).toStrictEqual([
        '3 on his back, 0 in the bridge',
        '0 on his back, 3 in the bridge',
      ])
      expect(mended).toContain('2 on his back, 1 in the bridge')
      expect(mended).toContain('1 on his back, 2 in the bridge')
      // Whoever goes on from the middle of it has the third plank nailed down, not three more.
      if (!halfway) throw new Error('no save from the middle')
      const again = await playthrough(GAME, { mapId: 'forest', record: halfway, at: { x: 17, y: 14 } })
      expect([planksSeen(again.here.scene), again.here.isOpen(20, 14)]).toStrictEqual([1, false])
      again.talk('p-mend-1')
      expect([planksSeen(again.here.scene), again.here.isThere('p-gap-1')]).toStrictEqual([0, false])
      expect([again.flag('bridge-planks'), again.here.isThere('p-new-plank-1-1-1')]).toStrictEqual([3, false])
      for (const one of [game, again]) one.here.dispose()
    })

    await it('has him put the planks down when the mending is skipped', async () => {
      const game = await enter()
      game.talk('forest-beetle', 'yes')
      for (const plank of PLANKS) game.talk(`p-plank-${plank}`)
      game.here.goTo('p-mend-1')
      game.here.use('p-mend-1')
      game.here.settle(() => game.here.skip())
      game.here.frame(3)
      expect([planksSeen(game.here.scene), game.here.isThere('p-gap-1')]).toStrictEqual([0, false])
      game.here.dispose()
    })

    await it('shows a guest the same planks, also one who comes later', async () => {
      const rig = await twoDevices(GAME, structuredClone(start))
      const early = rig.device()
      early.join()
      const everywhere = (...devices: (typeof early)[]) => {
        rig.rest()
        return [rig.scene, ...devices.map(({ stage }) => stage?.scene)].map((scene) => scene && planksSeen(scene))
      }
      expect(everywhere(early)).toStrictEqual([0, 0])
      rig.played.talk('forest-beetle', 'yes')
      rig.played.talk('p-plank-log')
      expect(everywhere(early)).toStrictEqual([1, 1])
      rig.played.talk('p-plank-hollow')
      const late = rig.device()
      late.join()
      expect(everywhere(early, late)).toStrictEqual([2, 2, 2])
      rig.played.talk('p-plank-islet')
      expect(everywhere(early, late)).toStrictEqual([3, 3, 3])
      rig.played.talk('p-mend-1')
      expect(everywhere(early, late)).toStrictEqual([0, 0, 0])
      for (const one of [early, late]) rig.drop(one)
      rig.played.here.dispose()
    })

    await it('lights the lamps one after the other as one walks by, for good and also for a guest', async () => {
      const rig = await twoDevices(GAME, structuredClone(start))
      const early = rig.device()
      early.join()
      const { played } = rig
      rig.rest()
      expect([burning(rig.scene), burning(early.stage?.scene)]).toStrictEqual(['', ''])
      await played.walkOnto(5, 20)
      rig.rest()
      expect([burning(rig.scene), burning(early.stage?.scene)]).toStrictEqual(['1', '1'])
      await played.walkOnto(6, 15)
      expect(burning(rig.scene)).toBe('12')
      await played.walkOnto(11, 15)
      const late = rig.device()
      late.join()
      rig.rest()
      expect([rig.scene, early.stage?.scene, late.stage?.scene].map(burning)).toStrictEqual(['123', '123', '123'])
      // Back again: what burns goes on burning.
      await played.walkOnto(6, 20)
      expect(burning(rig.scene)).toBe('123')
      for (const one of [early, late]) rig.drop(one)
      played.here.dispose()
    })

    await it('has every lamp of the way burn at the end of it, whichever half of it one walks on', async () => {
      const game = await enter()
      await mendTheBridge(game)
      const lit = () => burning(game.here.scene).length
      game.here.remember({ 'forest-lamps': 0 })
      for (const [x, y] of [
        [16, 14],
        [18, 14],
        [22, 14],
        [25, 14],
        [28, 15],
        [31, 15],
        [33, 12],
      ])
        await game.walkOnto(x, y)
      expect([lit(), game.flag('forest-lamps')]).toStrictEqual([8, 8])
      await game.saveAndLoad()
      expect(lit()).toBe(8)
      game.here.dispose()
    })

    await it('keeps the lamps of a game saved before they lit by themselves, and lights the next ones', async () => {
      const record = read<GameSaveRecord>('../fixtures/old-saves/harvest-2026-12-31.json')
      const game = await playthrough(GAME, { record, mapId: 'forest', at: { x: 11, y: 15 } })
      game.here.settle()
      expect([game.here.tileOfThing('p-lamp-3'), burning(game.here.scene), game.flag('forest-lamps')]).toStrictEqual([
        [10, 12],
        '123',
        3,
      ])
      await game.walkOnto(16, 14)
      expect([burning(game.here.scene), game.flag('forest-lamps')]).toStrictEqual(['1234', 4])
      await game.saveAndLoad()
      expect(burning(game.here.scene)).toBe('1234')
      game.here.dispose()
    })

    await it('has a picture of the beetle with planks for every step he can take', async () => {
      const rolesOf = (sheet: string) =>
        read<{ characterAnimations: object[] }>(`${GAME}/spritesets/${sheet}.json`).characterAnimations
      for (const sheet of ['beetle-one-plank', 'beetle-two-planks', 'beetle-three-planks']) {
        expect(rolesOf(sheet)).toStrictEqual(rolesOf('beetle'))
      }
    })

    await it('hides the nail in the reeds, off the way, where the owl says', async () => {
      const game = await enter()
      await mendTheBridge(game)
      const { here } = game
      const [x, y] = here.tileOfThing('p-nail')
      const sprites = (plane: string) =>
        here.map.layers.filter((layer) => layer.plane === plane).flatMap((layer) => layer.sprites ?? [])
      const reeds = [220, 221]
      expect(sprites('overlay').some((tile) => tile.x === x && tile.y === y && reeds.includes(tile.spriteId))).toBe(
        true,
      )
      // Nobody walks over it on the way to the owl or to the gate.
      for (const goal of [here.tileOfThing('owl'), here.tileOfThing('p-glass-gate-1')]) {
        const way = here.way((tx, ty) => Math.abs(tx - goal[0]) + Math.abs(ty - goal[1]) === 1)
        expect(Math.min(...way.map(([wx, wy]) => Math.abs(wx - x) + Math.abs(wy - y)))).toBeGreaterThan(2)
      }
      game.talk('owl')
      expect(game.talk('owl').at(-1)).toContain('into the reeds, by the stone at the stream')
      const stone = 205
      expect(
        sprites('hero').some(
          (tile) => tile.spriteId === stone && Math.abs(tile.x - x) <= 1 && Math.abs(tile.y - y) <= 1,
        ),
      ).toBe(true)
      game.here.dispose()
    })

    await it('has the beetle come along through every door and after a load, in one place at a time', async () => {
      const game = await enter()
      // While he is lost he is not in the garden.
      await game.go('village')
      await game.go('garden')
      expect(game.here.isThere('beetle')).toBe(false)
      await game.go('village')
      await game.go('forest')
      game.talk('forest-beetle', 'yes')
      for (const map of ['village', 'inn', 'village', 'garden', 'kitchen', 'garden', 'village', 'forest']) {
        await game.go(map)
        expect([game.here.friends(), game.here.howMany('forest-beetle')]).toStrictEqual([['forest-beetle'], 1])
        await game.saveAndLoad()
        expect(game.here.howMany('forest-beetle')).toBe(1)
        expect([game.mapId, game.here.friends(), game.here.isThere('beetle')]).toStrictEqual([
          map,
          ['forest-beetle'],
          false,
        ])
      }
      expect(game.talk('p-plank-log').length).toBe(2)
      game.here.dispose()
    })

    await it('has a bridge that carries only once it is mended', async () => {
      const game = await enter()
      const gaps = () =>
        new Set(
          [1, 2, 3, 4]
            .filter((n) => game.here.isThere(`p-gap-${n}`))
            .map((n) => game.here.tileOfThing(`p-gap-${n}`).join()),
        )
      const farSide = (x: number, y: number) => x === 24 && y === 15
      expect(gaps().size).toBe(4)
      const isOpen = () => GAPS.map(([x, y]) => game.here.isOpen(x, y))
      expect(isOpen()).toStrictEqual([false, false, false, false])
      const fallsIn = () => GAPS.map(([x, y]) => game.here.waterAt(x, y) !== null)
      expect(fallsIn()).toStrictEqual([true, true, true, true])
      expect(() => game.here.way(farSide, gaps())).toThrow('the hero finds no way there')
      game.talk('forest-beetle', 'yes')
      for (const plank of PLANKS) game.talk(`p-plank-${plank}`)
      // It is whole while he still talks about it.
      game.here.goTo('p-mend-1')
      game.here.use('p-mend-1')
      let whole = 0
      game.here.settle(() => {
        if (game.here.said.at(-1)?.startsWith('As good as new')) whole = Math.max(whole, 4 - gaps().size)
      })
      expect(whole).toBe(4)
      game.here.frame(3)
      expect([gaps().size, isOpen()]).toStrictEqual([0, [true, true, true, true]])
      expect(fallsIn()).toStrictEqual([false, false, false, false])
      game.here.walkTo((x, y) => x === 20 && y === 14)
      expect([game.here.swims(), game.here.surfaceAt(20, 14) === 'water']).toStrictEqual([false, false])
      game.here.dispose()
    })

    await it('sounds louder at the stream and is quiet where the owl lives', async () => {
      const game = await enter()
      const heard = [game.here.music()?.volume]
      game.here.walkTo((x, y) => x === 18 && y === 14)
      heard.push(game.here.music()?.volume)
      await mendTheBridge(game)
      game.talk('owl')
      heard.push(game.here.music()?.volume)
      expect(heard).toStrictEqual([0.3, 0.7, 0.15])
      game.here.dispose()
    })

    await it('shuts nobody in: from every place on both sides of the stream there is a way out', async () => {
      const game = await enter()
      const { columns, rows } = game.here.map
      const door = (x: number, y: number) => y === 28 && (x === 5 || x === 6)
      const things = () =>
        new Set(
          (game.here.map.objectPlacements ?? [])
            .filter(({ id, defId }) => defId && defId !== 'forest-beetle' && game.here.isThere(id))
            .map(({ tileX, tileY }) => `${tileX},${tileY}`),
        )
      const reached = (avoid: ReadonlySet<string>) => {
        const tiles: [number, number][] = []
        // Never the goal, so the search looks at every tile the hero gets to.
        const look = (x: number, y: number) => {
          tiles.push([x, y])
          return false
        }
        expect(() => game.here.way(look, avoid)).toThrow('the hero finds no way there')
        return tiles
      }
      const before = reached(things())
      expect(before.some(([x]) => x > 22)).toBe(false)
      await mendTheBridge(game)
      const after = reached(things())
      expect([after.length > before.length + 100, after.length < columns * rows]).toStrictEqual([true, true])
      // The far corners of the far side, and back again.
      for (const goal of [
        [33, 10],
        [25, 24],
        [24, 7],
      ]) {
        expect(after.some(([x, y]) => x === goal[0] && y === goal[1])).toBe(true)
        game.here.walkTo((x, y) => x === goal[0] && y === goal[1])
        game.here.settle()
        expect(game.here.way(door, things()).length).toBeGreaterThan(0)
      }
      await game.go('village')
      game.here.dispose()
    })

    await it('has the beetle lead the way to the owl, and ends the same when it is skipped anywhere', async () => {
      const ready = await enter()
      await mendTheBridge(ready)
      ready.here.walkTo((x, y) => x === 21 && y === 14)
      const record = ready.here.saveFile()
      ready.here.dispose()
      const cross = async (skipAt?: number) => {
        const visit = await open(GAME, { mapId: 'forest', record: structuredClone(record), at: { x: 21, y: 14 } })
        visit.settle()
        const seen: string[] = []
        visit.walkTo((x) => x === 23)
        const frames = visit.settle((frame) => {
          if (frame === skipAt) visit.skip()
          const at = visit.looksAt()
          if (at && seen.at(-1) !== at) seen.push(at)
        })
        visit.frame(3)
        const end = {
          at: visit.tileOf(),
          beetle: visit.tileOfThing('forest-beetle'),
          friends: visit.friends(),
          looksAt: visit.looksAt(),
          world: visit.save()?.world,
        }
        visit.dispose()
        return { frames, seen, end, said: [...visit.said] }
      }
      const whole = await cross()
      expect(whole.seen).toStrictEqual(['29,20', 'player'])
      expect(whole.said.at(-1)).toBe('I know this place! Somebody lives here who sees everything. Come!')
      expect(whole.end.beetle[0]).toBeGreaterThan(whole.end.at.tileX)
      expect([whole.end.friends, whole.end.looksAt]).toStrictEqual([['forest-beetle'], null])
      for (let part = 0; part < 6; part++) {
        expect((await cross(Math.floor((whole.frames * part) / 6))).end).toStrictEqual(whole.end)
      }
    })

    await it('has three secrets to walk or swim to, each giving something once', async () => {
      const game = await enter()
      const coins = game.here.gold()
      game.take('p-ring')
      game.take('p-purse')
      expect([game.here.gold(), game.here.bag()?.['mushroom-hat']]).toStrictEqual([coins + 3, 1])
      expect(game.here.save()?.players.me.equipped.head).toBe('mushroom-hat')
      game.here.walkTo((x, y) => x === 12 && y === 21)
      game.talk('p-island-chest')
      expect(game.here.bag()?.honey).toBe(1)
      await game.saveAndLoad()
      expect(game.here.isThere('p-purse')).toBe(false)
      expect(game.talk('p-island-chest')).toStrictEqual(['It is empty.'])
      game.take('p-ring')
      expect(game.here.said).toStrictEqual(['It is empty.'])
      expect([game.here.gold(), game.here.bag()?.['mushroom-hat'], game.here.bag()?.honey]).toStrictEqual([
        coins + 3,
        1,
        1,
      ])
      game.here.dispose()
    })

    await it('hides the purse behind the water that falls', async () => {
      const visit = await open(GAME, structuredClone(start))
      visit.settle()
      const [x, y] = visit.tileOfThing('p-purse')
      const covers = visit.map.layers.filter(({ plane }) => plane === 'overlay').flatMap(({ sprites = [] }) => sprites)
      expect(covers.some((tile) => tile.x === x && tile.y === y)).toBe(true)
      expect(visit.way((tx, ty) => tx === x && ty === y).some(([wx, wy]) => visit.surfaceAt(wx, wy) === 'water')).toBe(
        false,
      )
      visit.dispose()
    })

    await it('has everybody in garden and village say something else once it is done, in both languages', async () => {
      const WHO: Record<string, string[]> = {
        forest: ['mushroom', 'owl', 'p-glass-gate-1'],
        village: ['mayor', 'flute-boy'],
        garden: ['plum', 'corn', 'pumpkin'],
        kitchen: ['granny'],
      }
      for (const locale of ['en', 'de']) {
        const game = await enter(locale)
        await mendTheBridge(game)
        const round = async (): Promise<Record<string, string>> => {
          const heard: Record<string, string> = {}
          for (const who of WHO.forest) {
            // Whoever has walked over the nail of the beetle is asked for it.
            const isAsked = who === 'owl' && !!game.here.bag()?.['shiny-nail']
            heard[who] = game.talk(who, ...(isAsked ? ['not-yet'] : [])).join(' ')
          }
          for (const map of ['village', 'garden', 'kitchen']) {
            await game.go(map)
            for (const who of WHO[map]) heard[who] = game.talk(who).join(' ')
          }
          for (const map of ['garden', 'village', 'forest']) await game.go(map)
          return heard
        }
        // The owl ends the task, so the others are asked before her.
        const forest = WHO.forest
        WHO.forest = ['mushroom', 'p-glass-gate-1']
        const before = await round()
        WHO.forest = forest
        before.owl = game.talk('owl').join(' ')
        const after = await round()
        const same = Object.keys(after).filter((who) => after[who] === before[who])
        expect(same).toStrictEqual(['p-glass-gate-1'])
        expect(Object.values(after).filter((words) => words.length < 10)).toStrictEqual([])
        game.here.dispose()
      }
    })
  })
}
