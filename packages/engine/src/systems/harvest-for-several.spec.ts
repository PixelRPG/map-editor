/**
 * What "Runaway Harvest" says and shows when more than one child plays: German
 * has another word for several, and the second child has a look of its own.
 */

import { describe, expect, it } from '@gjsify/unit'

import { GameSaveStateComponent } from '../components/index.ts'
import { seatPlayers } from '../services/seats.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, wholeGame } from '../utils/shipped-game.fixture.ts'

interface Saying {
  readonly mapId: string
  /** Whom one talks to; absent = it begins by itself. */
  readonly who?: string
  readonly flags?: Record<string, boolean>
  readonly bag?: Record<string, number>
  /** In German, to one child and to several. */
  readonly one: string
  readonly several: string
}

const SAYINGS: Readonly<Record<string, Saying>> = {
  'the owl': { mapId: 'forest', who: 'owl', one: 'Ein Kind mit Laterne', several: 'Kinder mit Laterne' },
  'Granny, when all is there': {
    mapId: 'kitchen',
    who: 'p-granny-kitchen',
    flags: { 'cake-begun': true },
    bag: { 'big-spoon': 1, sugar: 1, flour: 1 },
    one: 'Du hast alles gefunden. Jetzt pass auf!',
    several: 'Ihr habt alles gefunden. Jetzt passt auf!',
  },
  'Granny, about the glasshouse': {
    mapId: 'kitchen',
    who: 'p-granny-kitchen',
    flags: { 'cake-begun': true, 'feast-cake-done': true, 'forest-done': true },
    one: 'Pass gut auf dich auf, mein Schatz!',
    several: 'Passt gut auf euch auf!',
  },
  'the King in his hall': { mapId: 'hall', one: 'Und du hast ihn', several: 'Und ihr habt ihn' },
}

const SEATS: readonly Seat[] = [
  { playerId: 'me', source: { kind: 'keyboard', part: 'whole' } },
  ...['player-2', 'player-3', 'player-4'].map((playerId): Seat => ({ playerId, source: { kind: 'line' } })),
]

export default async () => {
  await describe('Runaway Harvest: the second child', async () => {
    const { project } = wholeGame(GAME)
    const [first, second] = [project.playerActorId, ...(project.moreHeroes ?? [])].map((id) =>
      project.entityLibrary?.find((entry) => entry.id === id),
    )
    const visualOf = (entry: typeof first) => entry?.components.find(({ type }) => type === 'visual')
    const abilitiesOf = (entry: typeof first) => entry?.components.filter(({ type }) => type !== 'visual')

    await it('looks different and can do the same', async () => {
      expect(second === undefined).toBe(false)
      expect(visualOf(second)?.spriteSetId).not.toBe(visualOf(first)?.spriteSetId)
      expect(abilitiesOf(second)).toStrictEqual(abilitiesOf(first))
    })
  })

  await describe('Runaway Harvest: words for several children', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for the text box')
      return
    }
    for (const [name, { mapId, who, flags = {}, bag = {}, one, several }] of Object.entries(SAYINGS)) {
      await it(`has them for ${name}`, async () => {
        for (const playing of [1, 2, 4]) {
          const here = await open(GAME, { mapId, locale: 'de' })
          seatPlayers(here.scene.engine, SEATS.slice(0, playing), 'me')
          SessionState.get(here.scene, GameSaveStateComponent)?.commit(({ players, world }) => {
            Object.assign(players.me.bag, bag)
            Object.assign(world.flags, flags)
          })
          here.frame(3)
          if (who) here.use(who, 'me')
          here.settle()
          const said = here.said.join('\n')
          here.dispose()
          expect([said.includes(one), said.includes(several)]).toStrictEqual([playing === 1, playing > 1])
        }
      })
    }
  })
}
