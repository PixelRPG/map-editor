/**
 * Two whole engines, one that leads a run and one that shows it: what a scene
 * by itself cannot tell — doors, saves, the title, a pause, the end — and what keeps somebody out.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import {
  DialogueStateComponent,
  HeroMarkComponent,
  HudStateComponent,
  LooksOnComponent,
  MenuStateComponent,
  PlayerActorComponent,
  PlayerComponent,
  PlayerNewsComponent,
  TouchInputComponent,
} from '../components/index.ts'
import { madeUpLine } from '../play-line/made-up-line.fixture.ts'
import { GAME_KIND, READY_KIND, SCENE_KIND } from '../play-line/messages.ts'
import type { Seat } from '../services/seats.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { MENU_WORDS, theyChoose, theyDecide, theyPaused } from '../services/menu-words.ts'
import { heroOf } from '../services/heroes.ts'
import { applyEntityUpsert, applyFlagUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import { PLAYER_NEWS_SLOT } from '../systems/player-news.system.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { type Cast, play, say, JOIN } from './friend-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

const FRAME_MS = 16
/** Whatever a promise still has to do. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

type Game = Awaited<ReturnType<typeof play>>

/** Two devices with the same game, `leads` with a run on it; the line takes 50 ms. */
async function twoEngines(cast: Cast = {}, change: (there: Game, isLeading: boolean) => void = () => {}) {
  const [leads, watches] = [await play(cast), await play(cast)]
  change(leads, true)
  change(watches, false)
  leads.start()
  const clock = { now: 0 }
  const line = madeUpLine(() => clock.now, { delayMs: 50 })
  const leave = leads.engine.together.lead(line.host)
  const looking = watches.engine.together.lookOn(line.guest)
  const pass = async (ms = 600) => {
    for (let passed = 0; passed < ms; passed += FRAME_MS) {
      clock.now += FRAME_MS
      leads.frame(1, FRAME_MS)
      line.deliver()
      watches.frame(1, FRAME_MS)
      // The next map is loaded in between.
      if (passed % 80 === 0) await settled()
    }
  }
  const page = () => {
    const menu = SessionState.get(watches.scene(), MenuStateComponent)
    return menu && topMenuPage(menu)
  }
  /** Who is there and on which tile, at either side. */
  const seen = (game: Game) => ({
    map: game.engine.currentMapId,
    hero: game.heroAt(),
    ann: game.where('p-ann'),
    follows: game.follows(),
  })
  await pass()
  return { leads, watches, line, leave, looking, pass, page, seen }
}

/** The words of a page, and whether there is anything to press on it. */
const words = (page: ReturnType<Awaited<ReturnType<typeof twoEngines>>['page']>) =>
  page && [
    page.id,
    ...page.rows.map(({ kind, label }) =>
      kind === 'text' ? label : `button ${typeof label === 'object' ? label.en : label}`,
    ),
  ]

export default async () => {
  await describe('a run another device leads', async () => {
    if (!DOM_AVAILABLE) return

    await it('is shown on the map it is on, and goes on through a door with whoever comes along', async () => {
      const { leads, watches, looking, pass, page, seen } = await twoEngines()
      expect([looking.problem, looking.isLooking, page()]).toStrictEqual([null, true, null])
      expect(seen(watches)).toStrictEqual(seen(leads))
      leads.talk()
      leads.steer('down', 2)
      await pass()
      expect(seen(leads).follows).toStrictEqual(['p-ann'])
      expect(seen(watches)).toStrictEqual(seen(leads))
      await leads.go('cave')
      await pass()
      expect(seen(watches)).toStrictEqual(seen(leads))
      expect(seen(watches).map).toBe('cave')
      expect([looking.problem, page()]).toStrictEqual([null, null])
      await leads.go('room')
      await pass()
      expect(seen(watches)).toStrictEqual(seen(leads))
    })

    await it('goes on from a save older than a flag of the game with the same flags at either side', async () => {
      const isNew = { type: 'flag-is', flag: 'gift-taken', equals: false }
      const { leads, watches, pass } = await twoEngines({}, ({ data }) => {
        applyFlagUpsert(data, { id: 'gift-taken', name: 'Gift taken', kind: 'yes-no', initial: false, scope: 'game' })
        const ann = data.entityLibrary?.find(({ id }) => id === 'ann')
        applyEntityUpsert(data, {
          ...ann,
          components: [...(ann?.components ?? []), { type: 'presence', when: isNew }],
        } as EntityDefinition)
      })
      const file = await leads.save()
      delete file.record.world.flags['gift-taken']
      await leads.load(file)
      await pass()
      for (const { engine, where } of [leads, watches]) {
        expect(engine.getRuntimeSnapshot()?.flags['gift-taken']).toBe(false)
        expect(where('p-ann').length).toBe(1)
      }
    })

    await it('is not steered by whoever looks on, and nothing is decided there', async () => {
      const { leads, watches, pass, seen } = await twoEngines()
      const touch = SessionState.get(watches.scene(), TouchInputComponent)
      const before = seen(leads)
      for (let i = 0; i < 10; i++) {
        if (touch) Object.assign(touch, { moveX: 1, moveY: 0, actionHeld: i % 2 === 0, attackHeld: i % 2 === 1 })
        await pass(100)
      }
      expect(seen(leads)).toStrictEqual(before)
      expect(seen(watches)).toStrictEqual(before)
      expect(watches.said).toStrictEqual([])
      expect(SessionState.get(watches.scene(), LooksOnComponent)?.plays).toBe(null)
      expect(heroOf(watches.scene(), 'local')?.isActive).toBe(true)
    })

    await it('stands still with a word for it while the leader has paused, and goes on with them', async () => {
      const { leads, page, pass, looking } = await twoEngines()
      leads.engine.pauseRun()
      // Longer than a line may be silent: a pause says that somebody is there.
      await pass(4000)
      // The button leads to their own menu.
      expect(words(page())).toStrictEqual(['looks-on-pause', theyPaused(), 'button Menu'])
      expect(looking.isLooking).toBe(true)
      leads.engine.resumeRun()
      await pass()
      expect(page()).toBe(null)
    })

    await it('says that somebody chooses a game while the leader is on the title', async () => {
      const { leads, watches, page, pass, seen } = await twoEngines()
      void leads.engine.openGame()
      await settled()
      await pass()
      expect(words(page())).toStrictEqual(['looks-on-title', theyChoose()])
      await leads.engine.newGame()
      await pass()
      expect(page()).toBe(null)
      expect(seen(watches)).toStrictEqual(seen(leads))
    })

    await it('is another one after a save was loaded or a new game begun', async () => {
      const { leads, watches, page, pass, seen } = await twoEngines()
      const file = await leads.save()
      leads.steer('down', 3)
      await leads.go('cave')
      await pass()
      await leads.load(file)
      await pass()
      expect(seen(watches)).toStrictEqual(seen(leads))
      expect(seen(watches).map).toBe('room')
      leads.steer('down', 2)
      await pass()
      const old = watches.scene()
      // The same map again: the picture alone would not tell.
      await leads.engine.restart()
      await pass()
      expect(watches.scene() === old).toBe(false)
      expect(seen(watches)).toStrictEqual(seen(leads))
      expect(page()).toBe(null)
    })

    await it('ends with the page of the leader without its buttons, once one has seen the hero fall', async () => {
      const { leads, page, pass } = await twoEngines()
      leads.engine.events.emit(EngineEvent.GAME_OVER, {})
      await pass(400)
      expect(page()).toBe(null)
      await pass(1000)
      expect(words(page())).toStrictEqual(['looks-on-over', theyDecide()])
      expect(page()?.title).toStrictEqual(MENU_WORDS.gameOver)
    })

    await it('shows the words of the end', async () => {
      const { leads, page, pass } = await twoEngines()
      leads.engine.events.emit(EngineEvent.ENDING_REACHED, { text: 'They all ate cake.' })
      await pass(1400)
      expect(words(page())).toStrictEqual(['looks-on-over', 'They all ate cake.', theyDecide()])
    })

    await it('is a moment to wait once there is no run or no line any more, and comes back with it', async () => {
      const { leads, watches, line, looking, page, pass, seen } = await twoEngines()
      leads.engine.setRuntimeMode(false)
      await pass()
      expect([page()?.id, looking.isLooking]).toStrictEqual(['looks-on-moment', false])
      leads.engine.setRuntimeMode(true)
      await pass()
      expect([page(), looking.isLooking]).toStrictEqual([null, true])
      line.cut(true)
      leads.steer('down', 2)
      await pass(5000)
      expect([page()?.id, looking.isLooking]).toStrictEqual(['looks-on-moment', false])
      line.cut(false)
      await pass()
      expect([page(), looking.isLooking]).toStrictEqual([null, true])
      expect(seen(watches)).toStrictEqual(seen(leads))
    })

    await it('has everybody in it who plays there, with their figure and number, whoever sits at this device', async () => {
      const { leads, watches, pass, seen } = await twoEngines({}, ({ data, define }) => {
        define('h2', [
          { type: 'visual', spriteSetId: 'none', spriteId: 0 },
          { type: 'movement', tilesPerSec: 9 },
        ])
        data.moreHeroes = ['h2']
      })
      const seats = (...others: string[]): Seat[] => [
        { playerId: 'local', source: { kind: 'keyboard', part: 'whole' } },
        ...others.map((playerId, place): Seat => ({ playerId, source: { kind: 'gamepad', place } })),
      ]
      // Who sits here is nobody of theirs.
      watches.engine.setSeats(seats('player-3'))
      leads.engine.setSeats(seats('player-2'))
      const party = (game: Game) =>
        game.heroes().map((hero) => ({
          who: hero.get(PlayerComponent)?.playerId,
          speed: hero.get(PlayerActorComponent)?.speedPxPerSec,
          mark: hero.get(HeroMarkComponent)?.number,
        }))
      await pass()
      expect(party(leads).map(({ who, mark }) => [who, mark])).toStrictEqual([
        ['local', 1],
        ['player-2', 2],
      ])
      expect(party(leads)[0].speed).not.toBe(party(leads)[1].speed)
      expect(party(watches)).toStrictEqual(party(leads))
      await leads.go('cave')
      await pass()
      expect(party(watches)).toStrictEqual(party(leads))
      expect(seen(watches)).toStrictEqual(seen(leads))
      leads.engine.setSeats(seats())
      await pass()
      expect(party(watches)).toStrictEqual(party(leads))
      expect(party(watches)).toHaveLength(1)
    })

    await it('says nothing about who sits at this device', async () => {
      const { watches, pass } = await twoEngines({}, ({ data }) =>
        applyGameSystemsSet(data, { ...data.gameSystems, 'game-ui': { enabled: true, config: { players: 2 } } }),
      )
      watches.engine.setSeats([
        { playerId: 'local', source: { kind: 'keyboard', part: 'whole' } },
        { playerId: 'player-2', source: { kind: 'gamepad', place: 0 } },
      ])
      // Longer than a line of news waits for a calm moment.
      await pass(3000)
      const { values } = SessionState.get(watches.scene(), HudStateComponent) ?? {}
      expect([values !== undefined, values?.get(PLAYER_NEWS_SLOT) ?? null]).toStrictEqual([true, null])
      expect(SessionState.get(watches.scene(), PlayerNewsComponent)).toBe(null)
    })

    await it('reads a text in the box of each, and closes it with the leader', async () => {
      const { leads, watches, pass } = await twoEngines({ actions: [say('Hello there'), JOIN] })
      leads.talk()
      await pass()
      expect(watches.said).toStrictEqual(['Hello there'])
      expect(watches.follows()).toStrictEqual([])
      leads.read()
      await pass()
      expect(watches.follows()).toStrictEqual(['p-ann'])
    })

    await it('has no box open for somebody who comes in after a text that said nothing', async () => {
      const { leads, watches, line, pass } = await twoEngines()
      // It closes itself while it is being opened, and nobody closes it a second time.
      leads.engine.mapEvents?.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: '' })
      leads.engine.together.lead(line.host)
      watches.engine.together.lookOn(line.guest)
      await pass()
      expect(SessionState.get(leads.scene(), DialogueStateComponent)).toBe(null)
      expect(SessionState.get(watches.scene(), DialogueStateComponent)).toBe(null)
      expect(watches.said).toStrictEqual([])
    })

    await it('cannot be seen with another game or another app', async () => {
      const other = await twoEngines({}, (there, isLeading) => {
        if (!isLeading) Object.assign(there.data, { id: 'another' })
      })
      expect(other.looking.problem).toBe('other-game')
      expect(SessionState.get(other.watches.scene(), LooksOnComponent)).toBe(null)

      const newer = await play()
      const line = madeUpLine(() => 0)
      const looking = newer.engine.together.lookOn(line.guest)
      line.host.send({ kind: GAME_KIND, payload: { version: 99, game: 'x' } })
      line.deliver()
      expect(looking.problem).toBe('other-app')
    })

    await it('is seen with an older copy of the game: what is another there is brought', async () => {
      const mapOf = (there: Awaited<ReturnType<typeof play>>) =>
        [...there.loadedMaps.values()][0] as unknown as { mapData: { objectPlacements: { tileX: number }[] } }
      const old = await twoEngines({}, (there, isLeading) => {
        if (isLeading) return
        applyEntityUpsert(there.data, { id: 'new', name: 'new', components: [] } as unknown as EntityDefinition)
        mapOf(there).mapData.objectPlacements[0].tileX++
      })
      const tiles = [old.leads, old.watches].map((there) => mapOf(there).mapData.objectPlacements[0].tileX)
      expect([old.looking.problem, tiles[0] === tiles[1]]).toStrictEqual([null, true])
      expect(SessionState.get(old.watches.scene(), LooksOnComponent)).not.toBe(null)
      // What they have open to build on is theirs.
      expect(old.watches.data.entityLibrary?.some(({ id }) => id === 'new')).toBe(true)
    })

    await it('waits for somebody who still has to open the game', async () => {
      const [leads, watches] = [await play(), await play()]
      leads.start()
      const line = madeUpLine(() => 0)
      leads.engine.together.lead(line.host)
      const step = async (times: number) => {
        for (let i = 0; i < times; i++) {
          leads.frame()
          line.deliver()
          watches.frame()
          await settled()
        }
      }
      // Whatever is said now nobody hears.
      await step(20)
      expect([line.sent.messages, line.sent.fast]).toStrictEqual([0, 0])
      const looking = watches.engine.together.lookOn(line.guest)
      await step(20)
      expect([looking.problem, looking.isLooking]).toStrictEqual([null, true])
      // The game was opened anew here, on the same line.
      const again = watches.engine.together.lookOn(line.guest)
      await step(20)
      expect([again.problem, again.isLooking]).toStrictEqual([null, true])
    })

    await it('is not changed by anything somebody who looks on says', async () => {
      const { leads, watches, line, pass, seen } = await twoEngines()
      const before = JSON.stringify([seen(leads), leads.engine.getRuntimeSnapshot()])
      const junk = [null, 7, 'x', [], {}, { scene: -1 }, { scene: 1e12 }, { scene: 'x' }]
      for (const payload of junk) {
        for (const kind of [READY_KIND, SCENE_KIND, GAME_KIND, 'play/whole', 'play/step', 'play/part', 'x']) {
          line.guest.send({ kind, payload })
          line.guest.sendFast({ kind, payload })
        }
      }
      await pass()
      expect(JSON.stringify([seen(leads), leads.engine.getRuntimeSnapshot()])).toBe(before)
      leads.steer('down', 1)
      await pass()
      expect(seen(watches)).toStrictEqual(seen(leads))
    })

    await it('does not mind whoever goes, by the door or without a word', async () => {
      const { leads, line, leave, pass } = await twoEngines()
      expect(leads.engine.together.guestCount).toBe(1)
      const second = madeUpLine(() => 0)
      leads.engine.together.lead(second.host)
      expect(leads.engine.together.guestCount).toBe(2)
      second.hangUp()
      expect(leads.engine.together.guestCount).toBe(1)
      leave()
      const { messages, fast } = line.sent
      await pass()
      leads.steer('down', 2)
      expect([line.sent.messages, line.sent.fast]).toStrictEqual([messages, fast])
      expect(leads.engine.together.guestCount).toBe(0)
      expect((leads.hero() as Actor).isActive).toBe(true)
      const timer = (leads.engine.together as unknown as { timer: unknown }).timer
      expect(timer).toBe(null)
    })
  })
}
