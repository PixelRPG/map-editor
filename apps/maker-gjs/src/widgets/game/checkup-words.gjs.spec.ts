/** GJS only: the words come from gettext. */

import { describe, expect, it, on } from '@gjsify/unit'

import { ALL_WRONG } from '../../services/checkup/all-wrong.fixture.ts'
import { buildGameCheckup } from '../../services/game-checkup.model.ts'
import { checkupRowText } from './checkup-words.ts'

export default async () => {
  await on('Gjs', async () => {
    await describe('every row of the Checkup', async () => {
      await it('has a title, and nothing left to fill in', async () => {
        const wrong = buildGameCheckup(ALL_WRONG).flatMap(({ id, fact }) => {
          const { title, subtitle } = checkupRowText(fact) ?? {}
          return title && !/%(\d\$)?[sd]/.test(`${title} ${subtitle}`) ? [] : [id]
        })
        expect(wrong).toStrictEqual([])
      })

      await it('counts what is like the one it names', async () => {
        const far = checkupRowText({ kind: 'beyond-map', name: 'Lamp $&', mapName: 'Yard', others: 2 })
        expect(far.title).toBe('“Lamp $&” is beyond the edge of the map')
        expect(far.subtitle).toBe(
          'On the map “Yard”. Nobody gets there. Put it on the map, or delete it. 2 more things are like that.',
        )
        const owner = { ownerKind: 'item', ownerName: 'Spoon', mapName: null, link: null } as const
        expect(checkupRowText({ kind: 'picture-gone', owner, others: 0 }).title).toBe('Spoon: a picture in it is gone')
        const tiles = checkupRowText({ kind: 'tiles-gone', mapName: 'Yard', count: 3, others: 1 })
        expect(tiles.title).toBe('The pictures of 3 tiles on “Yard” are gone')
        expect(tiles.subtitle).toBe(
          'The game shows nothing there. Paint something else over it. 1 more map is like that.',
        )
      })
    })

    await describe('a task with something wrong in it', async () => {
      const row = (refId: string) => checkupRowText({ kind: 'task-lost-ref', title: 'Crown', ref: 'item', refId })

      await it('says of a choice nobody made that it waits, not that something is gone', async () => {
        expect(row('').title).toBe('The task “Crown” is waiting for your choice')
        expect(row('lamp').title).toBe('The task “Crown” asks for something that is gone')
      })
    })

    await describe('gates that use up more keys than there are', async () => {
      await it('says how many there are of each, and what helps', async () => {
        const { title, subtitle } = checkupRowText({ kind: 'too-few-keys', itemName: 'Key %1$s', count: 1, gates: 2 })
        expect(title).toBe('There are not enough of “Key %1$s”')
        expect(subtitle).toBe(
          '2 gates and doors each use it up, and your game has only 1. Put one more on a map, or take “Your hero gives an item away” out of a gate.',
        )
      })
    })

    await describe('a game without an end', async () => {
      await it('is no fault, and says how it gets one', async () => {
        const { title, subtitle } = checkupRowText({ kind: 'no-end-yet' })
        expect(title).toBe('Your game has no end yet')
        expect(subtitle).toBe(
          'You can play it all the same. Once somebody does “The game ends”, this page checks the way there, too.',
        )
      })

      await it('has gates that never open, with the reason', async () => {
        const asker = { ownerKind: 'thing', ownerName: 'Gate', mapName: 'Cellar', link: null } as const
        const waits = { asker, waitsFor: 'flag', name: 'Switch is on', giver: 'nobody' } as const
        const { title, subtitle } = checkupRowText({ kind: 'stays-shut', name: 'Gate', mapName: 'Cellar', waits })
        expect(title).toBe('“Gate” on Cellar never opens')
        expect(subtitle).toBe(
          '“Gate” waits until the game remembers “Switch is on”. But that never happens in the game.',
        )
        const ferry = checkupRowText({ kind: 'takes-nowhere', name: 'Ferryman', mapName: 'Beach', waits })
        expect(ferry.title).toBe('“Ferryman” on Beach never takes the hero to another place')
        expect(ferry.subtitle).toBe(subtitle)
      })
    })

    await describe('somebody who waits for what never happens', async () => {
      const owner = { ownerKind: 'thing', ownerName: 'Owl', mapName: 'Yard', link: null } as const

      await it('is told with the name of it, as it is written', async () => {
        const fact = { kind: 'waits-in-vain', owner, flagName: 'Pay $& go', isChanged: false, others: 1 } as const
        expect(checkupRowText(fact)).toStrictEqual({
          title: 'Owl: it waits for something that never happens',
          subtitle:
            'No step in the game remembers “Pay $& go”. Add one that does, or pick something else there. 1 more place is like that.',
        })
        expect(checkupRowText({ ...fact, isChanged: true, others: 0 }).subtitle).toBe(
          'Steps in the game change “Pay $& go”, but never to what is asked for there. Change a step, or ask for something else.',
        )
      })
    })

    await describe('somebody who may be gone too early', async () => {
      await it('is told with what they have, and how they go', async () => {
        const gone = { kind: 'gone-too-early', name: 'Berta', mapName: 'Meadow', itemName: 'Key', others: 0 } as const
        const { title, subtitle } = checkupRowText(gone)
        expect(title).toBe('“Berta” has “Key” and may be gone too early')
        expect(subtitle).toBe('On Meadow. They go away for good, also without giving it. Let them go only after that.')
        expect(checkupRowText({ ...gone, sender: 'Rex', others: 2 }).subtitle).toBe(
          'On Meadow. “Rex” can send them away before that, and nobody else gives it. 2 more things are like that.',
        )
      })
    })

    await describe('somebody whose words nothing starts', async () => {
      await it('is told by what one sees in the game', async () => {
        const title = (others: number) => checkupRowText({ kind: 'silent', name: 'Rex', others }).title
        expect(title(0)).toBe('“Rex” says and does nothing in the game')
        expect(title(2)).toBe('“Rex” and 2 more say and do nothing in the game')
      })
    })
  })
}
