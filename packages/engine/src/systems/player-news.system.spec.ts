/** The line about the players: when it goes, and when it comes again. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, EventEmitter, Scene } from 'excalibur'
import {
  HudStateComponent,
  LooksOnComponent,
  PausedComponent,
  PlayerComponent,
  PlayerNewsComponent,
} from '../components/index.ts'
import { closeMenu, openMenu } from '../services/menu-state.ts'
import type { PlayerNews } from '../services/play-along-menu.ts'
import { NEWS_CALM_MS, NEWS_LINE_MS } from '../services/player-busy.ts'
import { resumeRun } from '../services/run-pause.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { notePlaysElsewhere } from '../services/who-is-elsewhere.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { PLAYER_NEWS_SLOT, PlayerNewsSystem } from './player-news.system.ts'

const FRAME = 20
const ROOM: PlayerNews = { what: 'room', hand: 'keys' }
const THINGS = { way: 'over', number: 2, gold: 3, items: [] } as const
const THINGS_NEWS: PlayerNews = { what: 'things', ...THINGS }

/** A scene where only the news that is put there is told: whoever looks on has no seats of their own to look at. */
function game(news?: PlayerNews[], shownMs = 0) {
  const scene = new Scene()
  const events = new EventEmitter<EngineEventMap>()
  SessionState.set(scene, new LooksOnComponent())
  const system = new PlayerNewsSystem(events)
  system.onInitialize(scene.world, scene)
  applyRuntimeMode(scene, true)
  if (news) SessionState.set(scene, new PlayerNewsComponent(news, shownMs))
  const isUp = () => Boolean(SessionState.get(scene, HudStateComponent)?.values.get(PLAYER_NEWS_SLOT))
  /** For how long the line was up in `ms`. */
  const upFor = (ms: number) => {
    let up = 0
    for (let at = 0; at < ms; at += FRAME) {
      system.onUpdate(FRAME)
      if (isUp()) up += FRAME
    }
    return up
  }
  return { scene, events, isUp, upFor }
}

export default async () => {
  await describe('the line about the players', async () => {
    await it('says no more that there is room when somebody pauses after having seen it', async () => {
      for (const [byPlayer, comesAgain] of [
        [true, false],
        [false, true],
      ] as const) {
        const { scene, upFor } = game([ROOM])
        expect(upFor(NEWS_CALM_MS + 10 * FRAME) > 0).toBe(true)
        SessionState.set(scene, new PausedComponent(byPlayer))
        openMenu(scene, { id: 'pause', rows: [], cursor: 0 })
        upFor(2 * FRAME)
        closeMenu(scene)
        resumeRun(scene)
        expect(upFor(2 * NEWS_LINE_MS) > 0).toBe(comesAgain)
      }
    })

    await it('is not said again behind a door when it was there for long enough before it', async () => {
      expect(game([ROOM], NEWS_LINE_MS).upFor(2 * NEWS_LINE_MS)).toBe(0)
      expect(game([ROOM], NEWS_LINE_MS - 5 * FRAME).upFor(2 * NEWS_LINE_MS)).toBe(5 * FRAME)
    })

    await it('says that somebody is elsewhere only when they have just gone from here', async () => {
      const ben = { playerId: 'player-2', number: 2, mapId: 'cave' }
      for (const [goneFor, isNews] of [
        [FRAME, true],
        [2000, false],
      ] as const) {
        const { scene, upFor } = game()
        const hero = new Actor()
        hero.addComponent(new PlayerComponent('player-2'))
        scene.add(hero)
        upFor(NEWS_CALM_MS)
        scene.world.remove(hero, false)
        upFor(goneFor)
        notePlaysElsewhere(scene, [ben])
        expect(upFor(2 * NEWS_LINE_MS) > 0).toBe(isNews)
      }
    })

    await it('says for five seconds in all what changed hands, also with a door in between', async () => {
      for (const shownMs of [2000, NEWS_LINE_MS, 4000]) {
        expect(game([THINGS_NEWS], shownMs).upFor(10_000)).toBe(5000 - shownMs)
      }
      // The time of the first line, whatever waits behind it.
      expect(game([ROOM, THINGS_NEWS], NEWS_LINE_MS).upFor(10_000)).toBe(5000)
    })

    await it('waits for a moment of calm that begins with the news', async () => {
      const { events, upFor, isUp } = game([ROOM])
      expect(upFor(2 * NEWS_LINE_MS)).toBe(NEWS_LINE_MS)
      events.emit(EngineEvent.THINGS_CHANGED_HANDS, THINGS)
      expect(upFor(NEWS_CALM_MS - FRAME)).toBe(0)
      upFor(FRAME)
      expect(isUp()).toBe(true)
    })
  })
}
