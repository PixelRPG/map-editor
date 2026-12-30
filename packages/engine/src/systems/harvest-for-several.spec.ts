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

  await describe('Runaway Harvest: the big spoon for several children', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for the text box')
      return
    }

    await it('goes to Granny out of the hand of the one child when the other talks to her', async () => {
      const here = await open(GAME, { mapId: 'kitchen' })
      seatPlayers(here.scene.engine, SEATS.slice(0, 2), 'me')
      here.frame(3)
      SessionState.get(here.scene, GameSaveStateComponent)?.commit(({ players }) => {
        players.me.bag = { sugar: 1, flour: 1 }
        players['player-2'].bag['big-spoon'] = 1
        players['player-2'].equipped.hand = 'big-spoon'
      })
      here.remember({ 'cake-begun': true })
      here.use('p-granny-kitchen', 'me')
      here.skip()
      here.frame(30)
      const second = here.save()?.players['player-2']
      expect([second?.bag['big-spoon'], second?.equipped.hand]).toStrictEqual([undefined, undefined])
      expect(here.save()?.players.me.bag).toStrictEqual({ lantern: 1 })
      here.dispose()
    })
  })

  await describe('Runaway Harvest: the glasshouse for several children', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for the text box')
      return
    }
    const CHILLI_AWAKE = { 'glass-gate-open': true, 'can-found': true, 'chilli-awake': true }
    /** Behind the leaves, once the guard of the wheel is awake and the first child has the watering can. */
    const enter = async (playing: number) => {
      const here = await open(GAME, { mapId: 'glasshouse' })
      const sit = (count: number) => {
        seatPlayers(here.scene.engine, SEATS.slice(0, count), 'me')
        here.frame(3)
      }
      sit(playing)
      SessionState.get(here.scene, GameSaveStateComponent)?.commit(({ players }) => {
        players.me.bag['watering-can'] = 1
      })
      here.remember(CHILLI_AWAKE)
      const turn = () => {
        here.use('p-wheel', 'me')
        here.settle()
        return [here.save()?.world.flags['water-way'], here.isOpen(9, 15), here.isOpen(20, 16)]
      }
      return { ...here, sit, turn }
    }
    const cansOf = (here: Awaited<ReturnType<typeof enter>>) =>
      ['me', 'player-2'].map((id) => here.save()?.players[id]?.bag['watering-can'] ?? 0)

    await it('opens both wings with one turn of the wheel, whichever was open, and leaves them open for one', async () => {
      for (const turnsAlone of [0, 1, 2]) {
        const here = await enter(1)
        for (let i = 0; i < turnsAlone; i++) here.turn()
        expect(here.save()?.world.flags['water-way'] ?? 0).toBe(turnsAlone)
        here.sit(2)
        expect(here.turn()).toStrictEqual([3, true, true])
        expect(here.turn()).toStrictEqual([3, true, true])
        here.sit(1)
        // Somebody may be in a wing while the one at the wheel has stopped, and nobody shuts it again.
        expect([here.isOpen(9, 15), here.isOpen(20, 16)]).toStrictEqual([true, true])
        expect(here.turn()).toStrictEqual([3, true, true])
        expect(here.said.at(-1)).toContain('All ways are open.')
        here.dispose()
      }
    })

    await it('has a second watering can, which waits for somebody who has none', async () => {
      const here = await enter(2)
      const pick = (playerId: string) => {
        here.use('p-watering-can-2', playerId)
        here.frame(30)
        // Only the first player has a button here to read on with.
        here.skip()
        here.frame(30)
        return [cansOf(here), here.isThere('p-watering-can-2')]
      }
      expect(pick('me')).toStrictEqual([[1, 0], true])
      expect(here.said.at(-1)).toContain('Leave it for somebody else.')
      expect(pick('player-2')).toStrictEqual([[1, 1], false])
      expect(here.save()?.players['player-2']?.equipped.hand).toBe('watering-can')
      here.dispose()

      const alone = await enter(1)
      expect(alone.isThere('p-watering-can-2')).toBe(false)
      alone.dispose()
    })
  })
}
