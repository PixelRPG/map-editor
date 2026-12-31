/**
 * The last part of "Runaway Harvest" on its real files: the golden door, the
 * three parts of the last fight, the small King, the feast and the end. The
 * whole game in one go is here, too: the test that says it can be finished.
 * What holds for every map of the game is in `harvest.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'

import { resolvePlacementDefinition } from '../entity/data-access.ts'
import type { GameSaveRecord } from '../components/index.ts'
import type { GameProjectData, MapData } from '../types/data/index.ts'
import {
  crossTheForest,
  GAME,
  type Game,
  openTheGlasshouse,
  PEAS,
  playToTheKing,
  SECRETS,
  splashTheKing,
  toTheFeast,
  wakeEverybody,
} from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, open, playthrough, read } from '../utils/shipped-game.fixture.ts'

const LAST_TASKS = ['golden-door', 'biggest-king', 'to-the-feast'] as const
const FOES = ['big-king', ...PEAS, 'wobbly-king'] as const
const COOKIES = Array.from({ length: 7 }, (_, i) => `p-cookie-${i + 1}`)
/** Everybody the hero has met on the way, by the place they have at the feast. */
const GUESTS = [
  ...['granny', 'plum', 'corn', 'pumpkin', 'mayor', 'merchant', 'innkeeper', 'flute-boy', 'beetle', 'owl', 'mushroom'],
  'baker',
  ...['carrot-tree', 'carrot-barrel', 'carrot-house', 'carrot-tub', 'chilli', 'chilli-2', 'onion', 'cabbage'],
  ...['pea-1', 'pea-2', 'pea-3', 'king'],
].map((name) => `p-feast-${name}`)
/** Who says something else to whoever has found a secret. */
const NOTICING = ['merchant', 'mushroom', 'beetle', 'king', 'owl'].map((name) => `p-feast-${name}`)

const found = (count: number) => `${count} of ${SECRETS.length} secrets found.`

const lastTasks = (game: Game) => {
  const all = game.here.tasks()
  return LAST_TASKS.map((id) => all[id])
}
const flagsOf = (game: Game) => game.here.save()?.world.flags ?? {}

interface Save {
  mapId: string
  record: GameSaveRecord
  at: { x: number; y: number }
}

const saveHere = (game: Game): Save => {
  const { tileX: x, tileY: y } = game.here.tileOf()
  return { mapId: game.mapId, record: game.here.saveFile(), at: { x, y } }
}

export default async () => {
  if (!DOM_AVAILABLE) return
  const project = read<GameProjectData>(`${GAME}/game-project.json`)
  const mapFiles = project.maps.map(({ path }) => read<MapData>(`${GAME}/${path}`))

  // One hero plays up to here; every test goes on from one of these saves.
  const first = await playthrough(GAME)
  await crossTheForest(first)
  await openTheGlasshouse(first)
  await wakeEverybody(first)
  first.talk('p-valve')
  const afterValve = saveHere(first)
  first.talk('p-king-door-2', 'small')
  await first.go('hall')
  const inHall = saveHere(first)
  await splashTheKing(first)
  const afterFight = saveHere(first)
  first.talk('small-king', 'sit')
  for (const map of ['glasshouse', 'forest']) await first.go(map)
  const beforeFeast = saveHere(first)
  first.here.dispose()

  const goOn = (save: Save, locale = 'en') => playthrough(GAME, { ...structuredClone(save), locale })

  await describe('Runaway Harvest: the golden door', async () => {
    await it('stays shut for whoever is as big as a house, and opens for somebody small', async () => {
      const game = await goOn(afterValve)
      const isShut = () =>
        game.go('hall').then(
          () => false,
          () => true,
        )
      expect(lastTasks(game)[0]).toBe('open')
      expect(game.talk('p-king-door-2', 'house').at(-1)).toBe('Ha! Then you do not fit through my door!')
      expect(game.talk('p-king-door-1', 'later').at(-1)).toBe('Do that. I am not going away. I live here.')
      expect(await isShut()).toBe(true)
      await game.saveAndLoad()
      game.talk('p-king-door-3', 'small')
      expect(lastTasks(game)).toStrictEqual(['done', 'open', undefined])
      expect(['p-king-door-2', 'p-king-door-open-2-3'].filter(game.here.isThere)).toStrictEqual([
        'p-king-door-open-2-3',
      ])
      await game.saveAndLoad()
      await game.go('hall')
      await game.go('glasshouse')
      expect(game.here.tileOf()).toStrictEqual({ tileX: 22, tileY: 3 })
      game.here.dispose()
    })
  })

  await describe('Runaway Harvest: the biggest King of all', async () => {
    await it('is splashed in three parts, each looking different, and none begins again after a save', async () => {
      const game = await goOn(inHall)
      const seen = () =>
        [...FOES, 'p-king-on-throne', 'p-glitter-1', 'p-big-crown', 'small-king'].filter(game.here.isThere)
      expect(seen()).toStrictEqual(['big-king', 'p-glitter-1'])
      game.here.beat('big-king')
      expect(seen()).toStrictEqual([...PEAS, 'p-king-on-throne'])
      expect(game.talk('p-king-on-throne').length).toBe(1)
      await game.saveAndLoad()
      expect(seen()).toStrictEqual([...PEAS, 'p-king-on-throne'])
      const [one, two, three] = PEAS
      game.here.beat(three)
      await game.saveAndLoad()
      expect(seen()).toStrictEqual([one, two, 'p-king-on-throne'])
      expect(game.here.isThere('pea-home-3')).toBe(true)
      game.here.beat(one)
      game.here.beat(two)
      expect(seen()).toStrictEqual(['wobbly-king'])
      await game.saveAndLoad()
      expect(seen()).toStrictEqual(['wobbly-king'])
      expect(lastTasks(game)).toStrictEqual(['done', 'open', undefined])
      game.here.beat('wobbly-king')
      expect(game.here.isThere('small-king')).toBe(true)
      expect(lastTasks(game)).toStrictEqual(['done', 'done', 'open'])
      // The crown comes as soon as nobody stands where it lies.
      game.here.goTo('small-king')
      game.here.frame(3)
      await game.saveAndLoad()
      expect(seen()).toStrictEqual(['p-big-crown', 'small-king'])
      game.here.dispose()
    })

    await it('comes to its next part whichever pea is the last one', async () => {
      for (const last of PEAS) {
        const game = await goOn(inHall)
        game.here.beat('big-king')
        for (const pea of [...PEAS.filter((other) => other !== last), last]) {
          expect(game.here.isThere('wobbly-king')).toBe(false)
          game.here.beat(pea)
        }
        expect(game.here.isThere('wobbly-king')).toBe(true)
        game.here.dispose()
      }
    })

    await it('is won by somebody who dawdles after every blow and eats a cookie now and then', async () => {
      for (const pauseMs of [1000, 2000, 3000]) {
        const game = await goOn(inHall)
        let hurt = 0
        let fell = 0
        for (const foe of FOES) {
          const seen = game.here.beat(foe, pauseMs)
          hurt += seen.hurt
          fell += seen.fell
          for (const cookie of COOKIES) {
            if (game.here.hearts() < 3 && game.here.isThere(cookie)) game.take(cookie)
          }
        }
        expect(game.here.isThere('small-king')).toBe(true)
        expect([hurt > 0, fell <= 2]).toStrictEqual([true, true])
        game.here.dispose()
      }
    })

    await it('takes nothing from whoever loses all hearts: they get up where they stand, in the same part', async () => {
      const game = await goOn(inHall)
      game.here.beat('big-king')
      game.here.beat('guard-pea-1')
      const before = game.here.saveFile()
      const at = game.here.tileOf()
      let isUpAgain = false
      // Whoever stands there and does nothing: at most a minute.
      for (let i = 0; i < 3600 && !isUpAgain; i++) {
        const last = game.here.hearts()
        game.here.frame()
        if (game.here.hearts() > last) isUpAgain = true
      }
      expect([isUpAgain, game.here.hearts()]).toStrictEqual([true, 3])
      expect(game.here.saveFile().world).toStrictEqual(before.world)
      expect(game.here.tileOf()).toStrictEqual(at)
      expect(FOES.filter(game.here.isThere)).toStrictEqual(['guard-pea-2', 'guard-pea-3'])
      game.here.dispose()
    })
  })

  await describe('Runaway Harvest: the lamp behind the throne', async () => {
    const SHADOW = ['p-shadow-1-1', 'p-shadow-3-3']

    await it('has a giant shadow on the wall as long as somebody stands before it', async () => {
      const game = await goOn(afterFight)
      const shadow = () => SHADOW.map((id) => (game.here.isThere(id) ? game.here.pictureOf(id) : null))
      const during: unknown[] = []
      const useLamp = () => {
        game.here.goTo('p-shadow-lamp')
        game.here.use('p-shadow-lamp')
        during.length = 0
        game.here.settle(() => void during.push(shadow()[0]))
      }
      useLamp()
      expect([during[0], during.at(-1), shadow()]).toStrictEqual([null, 202, [202, 268]])
      expect(game.flag('big-shadow')).toBe(true)
      useLamp()
      expect(shadow()).toStrictEqual([205, 271])
      const { tileX, tileY } = game.here.tileOf()
      game.here.walkTo((x, y) => Math.abs(x - tileX) + Math.abs(y - tileY) > 1)
      game.here.frame(3)
      expect(shadow()).toStrictEqual([null, null])
      await game.saveAndLoad()
      expect(shadow()).toStrictEqual([null, null])
      game.here.dispose()
    })

    await it('leaves no shadow behind when another player goes through the door', async () => {
      const game = await goOn(afterFight)
      game.talk('p-shadow-lamp')
      const record = game.here.saveFile()
      game.here.dispose()
      const back = await playthrough(GAME, { mapId: 'glasshouse', record, at: { x: 22, y: 3 } })
      await back.go('hall')
      back.here.frame(3)
      expect([back.flag('shadow-on-wall'), back.here.isThere('p-shadow-2-2')]).toStrictEqual([0, false])
      back.here.dispose()
    })
  })

  await describe('Runaway Harvest: the smallest King of all', async () => {
    await it('says who he is and comes along, whatever one offers him, through every door and a load', async () => {
      const ends: string[] = []
      for (const [offer, flag] of [
        ['sing', 'king-sings'],
        ['cake', 'king-cuts'],
        ['sit', null],
      ] as const) {
        const game = await goOn(afterFight)
        const said = game.talk('small-king', offer)
        expect(said[0]).toBe('Yes. That is me. The biggest King of all is the smallest pumpkin in the bed.')
        ends.push(said.at(-2) ?? '')
        const flags = flagsOf(game)
        expect(['king-sings', 'king-cuts'].filter((id) => flags[id])).toStrictEqual(flag ? [flag] : [])
        expect(game.here.friends()).toStrictEqual(['small-king'])
        expect(game.talk('small-king').length).toBe(1)
        for (const map of ['glasshouse', 'hall', 'glasshouse', 'forest']) {
          await game.go(map)
          await game.saveAndLoad()
          expect([game.here.friends(), game.here.howMany('small-king')]).toStrictEqual([['small-king'], 1])
        }
        game.here.dispose()
      }
      expect(new Set(ends).size).toBe(3)
    })

    await it('gets his paper crown back from whoever has found it', async () => {
      const game = await goOn(afterFight)
      await game.saveAndLoad((record) => {
        record.players.me.bag = { ...record.players.me.bag, 'tiny-crown': 1 }
      })
      const without = (await goOn(afterFight)).talk('small-king', 'sit').length
      expect(game.talk('small-king', 'sit').length).toBe(without + 2)
      expect([game.here.bag()?.['tiny-crown'] ?? 0, flagsOf(game)['crown-given']]).toStrictEqual([0, true])
      game.here.dispose()
    })
  })

  await describe('Runaway Harvest: the feast', async () => {
    await it('begins once, and ends the same when it is skipped anywhere', async () => {
      const before = await goOn(beforeFeast)
      // The way through the gate, up to the first moment on the square.
      const gate = mapFiles
        .find(({ id }) => id === 'forest')
        ?.objectPlacements?.flatMap(({ inline }) => inline?.components ?? [])
        .find(({ targetMapId }) => targetMapId === 'village')
      const record = before.here.saveFile()
      before.here.dispose()
      const at = { x: Number(gate?.targetTileX), y: Number(gate?.targetTileY) }
      const begin = async (skipAt?: number) => {
        const visit = await open(GAME, { mapId: 'village', record: structuredClone(record), at })
        const frames = visit.settle((frame) => {
          if (frame === skipAt) visit.skip()
        })
        visit.frame(3)
        const guests = GUESTS.filter(visit.isThere).length
        const end = { looksAt: visit.looksAt(), world: visit.save()?.world, guests, friends: visit.friends() }
        const said = [...visit.said]
        visit.dispose()
        return { frames, end, said }
      }
      const whole = await begin()
      expect(whole.said.at(-1)).toContain('The feast has begun. Talk to everybody!')
      expect([whole.end.guests, whole.end.friends, whole.end.looksAt]).toStrictEqual([GUESTS.length, [], null])
      for (let part = 0; part < 6; part++) {
        expect((await begin(Math.floor((whole.frames * part) / 6))).end).toStrictEqual(whole.end)
      }
      const game = await goOn(beforeFeast)
      await game.go('village')
      await game.saveAndLoad()
      expect(game.here.said).toStrictEqual([])
      expect(lastTasks(game)).toStrictEqual(['done', 'done', 'done'])
      game.here.dispose()
    })

    await it('shows what the hero asked the King to do', async () => {
      const heard: string[] = []
      for (const offer of ['sing', 'cake', 'sit']) {
        const game = await goOn(afterFight)
        game.talk('small-king', offer)
        await toTheFeast(game)
        heard.push(game.here.said.join(' '), game.talk('p-feast-king').join(' '))
        game.here.dispose()
      }
      expect(new Set(heard).size).toBe(6)
    })

    await it('has everybody there once, with a line of their own, in both languages', async () => {
      for (const locale of ['en', 'de']) {
        const heard: string[] = []
        const game = await goOn(beforeFeast, locale)
        await game.go('village')
        expect(GUESTS.filter((who) => game.here.howMany(who) !== 1)).toStrictEqual([])
        for (const who of GUESTS) {
          heard.push(game.talk(who, ...(who === 'p-feast-granny' ? ['stay'] : [])).join(' '))
        }
        game.here.dispose()
        expect(heard.filter((words) => words.length < 8)).toStrictEqual([])
        expect(new Set(heard).size).toBe(GUESTS.length)
      }
    })

    await it('leaves nobody at home who is at the feast', async () => {
      const faceOf = (map: MapData, id: string) => {
        const place = map.objectPlacements?.find((one) => one.id === id)
        const def = place && resolvePlacementDefinition(place, project.entityLibrary ?? [])
        return def?.components.find(({ type }) => type === 'visual')?.spriteSetId as string | undefined
      }
      const square = mapFiles.find(({ id }) => id === 'village')
      if (!square) throw new Error('the game has no village')
      const faces = new Set(GUESTS.filter((who) => who !== 'p-feast-king').map((who) => faceOf(square, who)))
      for (const set of ['small-king', 'pea', 'chilli', 'onion', 'cabbage']) faces.add(set)
      const game = await goOn(beforeFeast)
      const twice: string[] = []
      for (const mapId of [
        'village',
        'garden',
        'kitchen',
        'garden',
        'village',
        'inn',
        'village',
        'bakery',
        'village',
        'bakery-cellar',
        'village',
        'town-hall',
        'village',
        'forest',
        'glasshouse',
        'hall',
      ]) {
        await game.go(mapId)
        for (const { id } of game.here.map.objectPlacements ?? []) {
          const isGuest = id.startsWith('p-feast-')
          if (!isGuest && game.here.isThere(id) && faces.has(faceOf(game.here.map, id))) twice.push(`${mapId} ${id}`)
        }
      }
      expect(twice).toStrictEqual([])
      game.here.dispose()
    })
  })

  await describe('Runaway Harvest: the end', async () => {
    await it('counts the secrets rightly, also when one asks for the end a second time', async () => {
      const game = await goOn(beforeFeast)
      await game.go('village')
      for (let count = 0; count <= SECRETS.length; count++) {
        if (count > 0) game.here.remember({ [SECRETS[count - 1]]: true })
        game.talk('p-feast-granny', 'home')
        const text = game.here.endings.at(-1)
        expect(game.here.endings.length).toBe(count + 1)
        expect(text?.startsWith('The End\n')).toBe(true)
        expect(text).toContain(count === SECRETS.length ? 'All 5 secrets found!' : found(count))
      }
      game.here.dispose()
    })

    await it('comes only when one is tired, and "Continue" goes back to the feast, which one can save', async () => {
      const game = await goOn(beforeFeast)
      await game.go('village')
      // The feast is a task that is done, so the game saves by itself here.
      const kept = game.here.saveFile()
      expect(lastTasks(game).at(-1)).toBe('done')
      game.talk('p-feast-granny', 'stay')
      expect(game.here.endings).toStrictEqual([])
      const at = game.here.tileOf()
      game.talk('p-feast-granny', 'home')
      expect(game.here.endings.length).toBe(1)
      game.here.dispose()

      const after = await goOn({ mapId: 'village', record: kept, at: { x: at.tileX, y: at.tileY } })
      expect(after.here.save()?.world.mapMood?.village).toBe('evening')
      expect(GUESTS.filter((who) => !after.here.isThere(who))).toStrictEqual([])
      await after.go('garden')
      await after.saveAndLoad()
      await after.go('village')
      await after.saveAndLoad()
      after.talk('p-feast-granny', 'home')
      expect(after.here.endings[0]).toContain(found(0))
      after.here.dispose()
    })
  })

  await describe('Runaway Harvest: the whole game', async () => {
    await it('can be finished from its first word to its last, with a save and a load on every map', async () => {
      for (const isSeeker of [false, true]) {
        const game = await playthrough(GAME, { locale: isSeeker ? 'de' : 'en' })
        const maps = new Set<string>()
        const onMap = async () => {
          maps.add(game.mapId)
          await game.saveAndLoad()
        }
        await playToTheKing(game, { onMap, isSeeker })
        game.talk('small-king', isSeeker ? 'sing' : 'cake')
        await toTheFeast(game)
        await game.saveAndLoad()
        expect([...maps].sort()).toStrictEqual(project.maps.map(({ id }) => id).sort())
        expect(Object.entries(game.here.tasks()).filter(([, state]) => state !== 'done')).toStrictEqual([])
        expect(Object.keys(game.here.tasks()).length).toBe(project.tasks?.length)
        expect(GUESTS.filter((who) => game.here.howMany(who) !== 1)).toStrictEqual([])
        const flags = flagsOf(game)
        expect(SECRETS.filter((secret) => flags[secret]).length).toBe(isSeeker ? SECRETS.length : 0)
        game.talk('p-feast-granny', 'home')
        expect(game.here.endings.length).toBe(1)
        expect(game.here.endings[0]).toContain(isSeeker ? 'Alle 5 Geheimnisse sind gefunden!' : found(0))
        game.here.dispose()
      }
    })

    await it('has five guests notice the secrets', async () => {
      const lines = async (isSeeker: boolean) => {
        const game = await goOn(beforeFeast)
        await game.go('village')
        if (isSeeker) {
          await game.saveAndLoad((record) => {
            record.players.me.bag = { ...record.players.me.bag, 'tiny-crown': 1 }
          })
          game.here.remember(Object.fromEntries(SECRETS.map((secret) => [secret, true])))
        }
        const heard = NOTICING.map((who) => game.talk(who).join(' '))
        game.here.dispose()
        return heard
      }
      const [none, all] = [await lines(false), await lines(true)]
      expect(NOTICING.filter((_, i) => none[i] === all[i])).toStrictEqual([])
    })
  })
}
