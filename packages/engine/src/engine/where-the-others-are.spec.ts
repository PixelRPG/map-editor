/** The players are on several maps, and those at a screen are told where the others are. */

import { describe, expect, it } from '@gjsify/unit'
import type { Scene } from 'excalibur'
import { HudStateComponent, MenuStateComponent, StatsRuntimeComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { heroOf } from '../services/heroes.ts'
import { PAUSE_PAGE, PLAYERS_ROW } from '../services/menu-build.ts'
import { openMenu, topMenuPage } from '../services/menu-state.ts'
import { playsElsewhere } from '../services/who-is-elsewhere.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import { PLAYER_NEWS_SLOT } from '../systems/player-news.system.ts'
import { resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { apart } from './apart-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { later, SECOND, THIRD } from './seated-rig.ts'
import { ME } from './two-heroes-rig.ts'

const slot = (scene: Scene, id: string) => SessionState.get(scene, HudStateComponent)?.values.get(id)

/** I and the third player are in the room, the second one is in the cave, each at a device of their own. */
async function inTheRoom() {
  const game = await apart({ here: [THIRD], isForSeveral: true })
  const { loader, frame, scene, engine } = game
  const arrived = async () => {
    for (let i = 0; i < 60 && loader.isChanging; i++) await later()
    frame(2)
  }
  const line = () => (slot(scene(), PLAYER_NEWS_SLOT) as { text?: string } | undefined)?.text ?? null
  return {
    ...game,
    map: (id: string) => loader.mapElsewhere(id),
    async takes(playerId: string, targetMapId: string, from = scene() as MapScene) {
      from.mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId, targetTileX: 8, targetTileY: 8, playerId })
      await arrived()
    },
    /** Every line of news in the next seconds. */
    lines(seconds = 8) {
      const all: string[] = []
      for (let i = 0; i < seconds * 60; i++) {
        frame(1)
        const now = line()
        if (now !== null && all.at(-1) !== now) all.push(now)
      }
      return all
    },
    hearts: () =>
      (slot(scene(), HEALTH_SLOT) as { rows: { number: number; filled: number }[] } | undefined)?.rows.map(
        ({ number, filled }) => [number, filled],
      ),
    /** Who plays, as the page says it: the words of each row. */
    page() {
      openMenu(scene(), { id: PAUSE_PAGE, rows: [], cursor: 0 })
      engine.mapEvents?.emit(EngineEvent.MENU_ROW_PICKED, { page: PAUSE_PAGE, row: PLAYERS_ROW })
      frame(1)
      const menu = SessionState.get(scene(), MenuStateComponent)
      return (menu ? topMenuPage(menu).rows : [])
        .filter(({ player }) => player)
        .map(({ details = [] }) => details.map(({ text }) => resolveText(text, 'en', 'en')))
    },
  }
}

export default async () => {
  await describe('where the others are', async () => {
    if (!DOM_AVAILABLE) return

    await it('is said once when somebody goes and we stay, and no more when they go on', async () => {
      const { takes, lines, map } = await inTheRoom()
      lines()
      await takes(THIRD, 'cellar')
      expect(lines()).toStrictEqual(['Player 3 is somewhere else now: Cellar'])
      await takes(THIRD, 'cave', map('cellar'))
      expect(lines()).toStrictEqual([])
    })

    await it('is said once of somebody who runs in and out, and again when they stay away', async () => {
      const { takes, lines, map } = await inTheRoom()
      lines()
      const news = ['Player 3 is somewhere else now: Cellar']
      await takes(THIRD, 'cellar')
      expect(lines(4)).toStrictEqual(news)
      await takes(THIRD, 'room', map('cellar'))
      expect(lines(1)).toStrictEqual([])
      await takes(THIRD, 'cellar')
      expect(lines(3)).toStrictEqual([])
      expect(lines(9)).toStrictEqual(news)
    })

    await it('is not said when they are back before anybody could read it', async () => {
      const { takes, lines, map } = await inTheRoom()
      lines()
      await takes(THIRD, 'cellar')
      await takes(THIRD, 'room', map('cellar'))
      expect(lines()).toStrictEqual([])
    })

    await it('is not said when we are the ones who go, nor when we meet', async () => {
      const { takes, lines, map } = await inTheRoom()
      lines()
      await takes(ME, 'cellar')
      expect(lines()).toStrictEqual([])
      await takes(THIRD, 'cellar', map('room'))
      expect(lines()).toStrictEqual([])
    })

    await it('is not said of somebody who stops, or is away', async () => {
      const { away, back, lines, sit } = await inTheRoom()
      lines()
      away(THIRD)
      expect(lines().some((one) => one.includes('somewhere'))).toBe(false)
      back(THIRD)
      expect(lines().some((one) => one.includes('somewhere'))).toBe(false)
      sit(SECOND)
      expect(lines().some((one) => one.includes('somewhere'))).toBe(false)
    })

    await it('changes nothing about their hearts: everybody has a line, by their numbers', async () => {
      const { hearts, hurtThere, cave, frame, takes } = await inTheRoom()
      frame(2)
      expect(hearts()?.map(([number]) => number)).toStrictEqual([1, 2, 3])
      const before = heroOf(cave, SECOND)?.get(StatsRuntimeComponent)?.hp ?? 0
      hurtThere(SECOND, 1)
      frame(2)
      expect(hearts()?.[1]).toStrictEqual([2, before - 1])
      await takes(ME, 'cave')
      expect(hearts()?.map(([number]) => number)).toStrictEqual([1, 2, 3])
    })

    await it('stands in "Who plays", for as long as not all are on one map', async () => {
      const apartNow = await inTheRoom()
      expect(apartNow.page()).toStrictEqual([
        ['Keyboard', '5/5', 'Room'],
        ['On another device', '5/5', 'Cave', 'Stop for now'],
        ['On another device', '5/5', 'Room', 'Stop for now'],
      ])
      // Whoever is away comes back to the map they were on.
      const later = await inTheRoom()
      later.away(THIRD)
      later.frame(2)
      expect(later.page()[2].slice(0, 2)).toStrictEqual(['Just gone', 'Room'])
      const { takes, page, map } = await inTheRoom()
      await takes(SECOND, 'room', map('cave'))
      expect(page().flat().includes('Room')).toBe(false)
    })

    await it('is known on every map of the run, and gone with the run', async () => {
      const { scene, cave, engine, frame, away, back } = await inTheRoom()
      frame(2)
      const who = (map: Scene) => playsElsewhere(map).map(({ playerId, mapId }) => [playerId, mapId])
      expect(who(scene())).toStrictEqual([[SECOND, 'cave']])
      expect(who(cave)).toStrictEqual([
        [ME, 'room'],
        [THIRD, 'room'],
      ])
      // A map that waits for them has nobody on it now.
      away(SECOND)
      frame(2)
      expect(who(scene())).toStrictEqual([])
      back(SECOND)
      frame(3)
      expect(who(scene())).toStrictEqual([[SECOND, 'cave']])
      engine.setRuntimeMode(false)
      frame(2)
      expect(who(scene())).toStrictEqual([])
    })
  })
}
