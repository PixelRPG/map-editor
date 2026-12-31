/** The pages for coming and going, as plain data, and that they can be read on a small screen in both languages. */

import { describe, expect, it } from '@gjsify/unit'
import { type LocalizedText, resolveText } from '../types/data/LocalizedText.ts'
import type { MenuPage } from '../types/MenuPage.ts'
import { menuLayout } from './menu-layout.ts'
import { pixelAdvance } from './pixel-font.ts'
import { comeInPage, playerNewsWords, playersPage, stopPage, whoseBagPage, whosePadPage } from './play-along-menu.ts'

const pad = { kind: 'gamepad', place: 0 } as const
const FOUR = playersPage(
  [
    { playerId: 'local', number: 1, source: { kind: 'keyboard', part: 'left' }, hearts: { hp: 3, maxHp: 10 } },
    { playerId: 'player-2', number: 2, source: { kind: 'keyboard', part: 'right' }, hearts: { hp: 3, maxHp: 10 } },
    { playerId: 'player-3', number: 3, source: pad, hearts: { hp: 3, maxHp: 10 } },
    { playerId: 'player-4', number: 4, source: { ...pad, isMissing: true } },
  ],
  false,
)
/** Somebody with a name as long as it gets, away for as long as it takes the most letters to say. */
const away = {
  playerId: 'player-2',
  number: 2,
  source: { kind: 'line', name: 'Maximiliane Mustermann-M', awayMs: 170_000 },
} as const
const hearts = { hp: 3, maxHp: 10 }
const LOCAL = { playerId: 'local', number: 1, source: { kind: 'keyboard', part: 'whole' } } as const
const people = [
  { playerId: 'player-3', number: 3 },
  { playerId: 'local', number: 1 },
]
const HALVES = { halves: { left: 1, right: 2 }, canHit: true }
const PAGES: Readonly<Record<string, MenuPage>> = {
  halves: comeInPage(HALVES),
  keyboard: comeInPage({ keyboard: true }),
  nothing: comeInPage({ hasNothing: true }),
  four: FOUR,
  stop: stopPage({ playerId: 'player-2', number: 2, source: pad }),
  away: playersPage([{ playerId: 'local', number: 1, source: { kind: 'keyboard', part: 'whole' } }, away], true),
  waiting: stopPage(away),
  apart: playersPage(
    [
      { ...LOCAL, hearts, place: { en: 'The mayor and his singers', de: 'Beim Bürgermeister und den Sängern' } },
      { ...away, hearts, place: { en: "The King's hall", de: 'Der Saal des Königs' } },
    ],
    true,
  ),
  whose: whosePadPage({ isAlone: false, hasRoom: true, players: people }, 1),
  bag: whoseBagPage(people),
}
const ids = ({ rows }: MenuPage) => rows.map(({ id }) => id)

export default async () => {
  await describe('the pages for playing along', async () => {
    await it('offer only what is there', async () => {
      expect(ids(comeInPage(HALVES))).toStrictEqual(['back', 'halves', 'gamepad'])
      expect(ids(comeInPage({ keyboard: true, hasNothing: false }))).toStrictEqual(['back', 'keyboard', 'gamepad'])
      expect(ids(comeInPage({ hasNothing: true }))).toStrictEqual(['back', 'nothing'])
    })

    await it('name a key to hit with only where the game has something to hit', async () => {
      const keys = (canHit: boolean) =>
        comeInPage({ ...HALVES, canHit }).rows[1].details?.map(({ text }) => resolveText(text, 'en', 'en'))
      expect(keys(true)).toStrictEqual([
        'Player 1, left: walk W\u00a0A\u00a0S\u00a0D, talk F, hit R',
        'Player 2, right: walk arrow keys, talk Enter, hit L',
      ])
      expect(keys(false)?.some((text) => text.includes('hit'))).toBe(false)
    })

    await it('let everybody go but the first', async () => {
      expect(FOUR.rows.map(({ kind, player }) => [kind, player])).toStrictEqual([
        [undefined, undefined],
        ['text', 1],
        [undefined, 2],
        [undefined, 3],
        [undefined, 4],
      ])
      const { rows, cursor, cancel } = PAGES.stop
      expect([rows[cursor].id, cancel]).toStrictEqual(['stay', 'stay'])
    })

    await it('ask first whose pad is missing, and take nobody anything when a press was not meant', async () => {
      expect([ids(PAGES.whose), PAGES.whose.cursor]).toStrictEqual([
        ['player:player-3', 'new-player', 'player:local', 'same-player'],
        0,
      ])
      const full = whosePadPage({ isAlone: false, hasRoom: false, players: people }, 0)
      expect(full.rows[full.cursor].id).toBe('same-player')
      expect(ids(whosePadPage({ isAlone: true, hasRoom: true, players: [] }, 0))).toStrictEqual([
        'new-player',
        'same-player',
      ])
    })

    await it('ask whose bag it is to be, by number and colour', async () => {
      expect(PAGES.bag.rows.map(({ id, player }) => [id, player])).toStrictEqual([
        ['back', undefined],
        ['player:player-3', 3],
        ['player:local', 1],
      ])
    })

    await it('fit a small screen with every word whole, also in large letters', async () => {
      for (const [width, height] of [
        [360, 640],
        [640, 360],
      ]) {
        for (const k of [1, 2]) {
          for (const language of ['en', 'de']) {
            const said = (text: LocalizedText | undefined) => (text ? resolveText(text, language, 'en') : undefined)
            for (const [name, { title, rows }] of Object.entries(PAGES)) {
              const words = {
                title: said(title),
                hasPictures: rows.some(({ player }) => player),
                rows: rows.map(({ label, details }) => ({
                  label: said(label) ?? '',
                  details: details?.map(({ icon, text }) => ({ icon, text: said(text) ?? '' })),
                })),
              }
              const layout = menuLayout({ viewport: { width, height, k }, ratio: 1 }, words, pixelAdvance)
              const shown = layout.rows.map((row) => [...row.label, ...row.details.map(({ text }) => text)].join(' '))
              const wanted = words.rows.map((row) =>
                [row.label, ...(row.details ?? []).map(({ text }) => text)].join(' '),
              )
              expect([name, language, k, ...shown]).toStrictEqual([name, language, k, ...wanted])
              expect(shown.join(' ').includes('W A')).toBe(false)
              expect(layout.window.width <= width && layout.window.height <= height).toBe(true)
            }
          }
        }
      }
    })

    await it('say since when somebody is away, and end the waiting only when that is meant', async () => {
      const since = (awayMs: number) => {
        const { rows } = playersPage([away, { ...away, source: { kind: 'line', awayMs } }], false)
        return rows.at(-1)?.details?.map(({ text }) => resolveText(text ?? '', 'de', 'en'))[0]
      }
      expect([0, 20_000, 60_000, 170_000].map(since)).toStrictEqual([
        'Gerade weg',
        'Gerade weg, seit 20 Sekunden',
        'Gerade weg, seit einer Minute',
        'Gerade weg, seit 2 Minuten',
      ])
      const { rows, cursor, cancel } = PAGES.waiting
      expect([rows[cursor].id, cancel]).toStrictEqual(['stay', 'stay'])
      expect(rows.map(({ label }) => resolveText(label, 'de', 'en')).slice(1)).toStrictEqual([
        'Nicht länger warten',
        'Weiter warten',
      ])
    })

    await it('have a word for all that happens, in both languages', async () => {
      for (const what of ['came', 'left', 'pad-gone', 'pad-back', 'line-gone', 'line-back', 'rests'] as const) {
        const words = playerNewsWords({ what, number: 3 }) as Record<string, string>
        expect([words.en.includes('Player 3'), words.de.includes('Nummer 3')]).toStrictEqual([true, true])
      }
      const inn = { en: 'The inn', de: 'Der Gasthof' }
      expect(playerNewsWords({ what: 'went', number: 2, to: inn })).toStrictEqual({
        en: 'Player 2 is somewhere else now: The inn',
        de: 'Nummer 2 ist jetzt woanders: Der Gasthof',
      })
      expect(playerNewsWords({ what: 'went', number: 2, name: 'Mia' })).toStrictEqual({
        en: 'Mia is somewhere else now',
        de: 'Mia ist jetzt woanders',
      })
      const both = playerNewsWords({ what: 'left-keys', number: 2, keysOf: 1 }) as Record<string, string>
      expect([both.en.includes('Player 1'), both.de.includes('Nummer 1')]).toStrictEqual([true, true])
    })
  })
}
